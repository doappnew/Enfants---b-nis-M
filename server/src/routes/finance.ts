import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, conflict, notFound, parse, pgCode } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, canAccessSchool, requirePerm } from '../middleware/auth.js';
import { ensureAccount, lockInvoice, nextNumber, notifyParents, post, refreshStatus, invoiceOutstanding, reservedByPi, type Tx } from '../lib/finance.js';
import { fmtMoney, unitName, overdueInfo, percentAmount, todayBenin, toCsv, type OverdueResult } from '../lib/money.js';
import { METHOD_LABEL, renderReceipt, type ReceiptData } from '../lib/receiptPdf.js';

export const financeRouter = Router();
const uuid = z.string().uuid();
const amount = z.number().int().positive().max(1_000_000_000);
const day = z.string().date();
const ACTIVE_ENR = ['ACTIVE', 'REDOUBLEMENT'] as const;
const KINDS = ['INSCRIPTION', 'SCOLARITE', 'CANTINE', 'TRANSPORT', 'FOURNITURES', 'UNIFORME', 'AUTRE'] as const;
const MANUAL_METHODS = ['ESPECES', 'VIREMENT', 'MOBILE_MONEY', 'AUTRE'] as const; // PI_NETWORK : exclusivement via le flux serveur (phase 4)
const OPEN = ['EMISE', 'PARTIELLE'] as const;
const I = schema.invoices, PT = schema.paymentTransactions;

/* ───────────── Aides ───────────── */
async function loadInvoice(user: NonNullable<Express.Request['user']>, id: string) {
  const [inv] = await db.select().from(I).where(eq(I.id, id));
  if (!inv || !canAccessSchool(user, inv.schoolId)) throw notFound('Facture introuvable.');
  return inv;
}
const SIGNED = sql`case ${PT.kind} when 'DEBIT' then ${PT.amount} when 'REMBOURSEMENT' then ${PT.amount} when 'CREDIT' then -${PT.amount} when 'REMISE' then -${PT.amount} else ${PT.amount} end`;

/** Solde, retard et total de chaque facture, calculés en lot depuis le journal. */
async function enrich(invs: (typeof I.$inferSelect)[], today = todayBenin()) {
  const out = new Map<string, { total: number; outstanding: number } & OverdueResult>();
  if (!invs.length) return out;
  const ids = invs.map((i) => i.id);
  const [led, drafts, plans, mors] = await Promise.all([
    db.select({ id: PT.invoiceId, v: sql<number>`coalesce(sum(${SIGNED}), 0)::int` }).from(PT).where(inArray(PT.invoiceId, ids)).groupBy(PT.invoiceId),
    db.select({ id: schema.invoiceItems.invoiceId, v: sql<number>`coalesce(sum(${schema.invoiceItems.amount}), 0)::int` }).from(schema.invoiceItems).where(inArray(schema.invoiceItems.invoiceId, ids)).groupBy(schema.invoiceItems.invoiceId),
    db.select().from(schema.paymentPlans).where(inArray(schema.paymentPlans.invoiceId, ids)),
    db.select().from(schema.moratoriums).where(inArray(schema.moratoriums.invoiceId, ids)),
  ]);
  const L = new Map(led.map((r) => [r.id!, r.v])), D = new Map(drafts.map((r) => [r.id, r.v]));
  for (const inv of invs) {
    const live = inv.status !== 'BROUILLON' && inv.status !== 'ANNULEE';
    const total = inv.status === 'BROUILLON' ? D.get(inv.id) ?? 0 : inv.total;
    const outstanding = live ? L.get(inv.id) ?? 0 : 0;
    const od = live ? overdueInfo({ total, outstanding, dueDate: inv.dueDate, today,
      installments: plans.filter((p) => p.invoiceId === inv.id).map((p) => ({ id: p.id, dueDate: p.dueDate, amount: p.amount })),
      moratoriums: mors.filter((m) => m.invoiceId === inv.id).map((m) => ({ planId: m.planId, newDueDate: m.newDueDate, status: m.status })) })
      : { overdue: 0, effectiveDueDate: inv.dueDate, installments: [] };
    out.set(inv.id, { total, outstanding, ...od });
  }
  return out;
}

const rowSelect = {
  inv: I, studentId: schema.students.id, firstName: schema.students.firstName, lastName: schema.students.lastName, matricule: schema.students.matricule,
  className: schema.classes.name, levelName: schema.levels.name, yearLabel: schema.schoolYears.label,
};
function baseQuery() {
  return db.select(rowSelect).from(I)
    .innerJoin(schema.studentAccounts, eq(schema.studentAccounts.id, I.accountId))
    .innerJoin(schema.students, eq(schema.students.id, schema.studentAccounts.studentId))
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, I.schoolYearId))
    .leftJoin(schema.enrollments, eq(schema.enrollments.id, I.enrollmentId))
    .leftJoin(schema.classes, eq(schema.classes.id, schema.enrollments.classId))
    .leftJoin(schema.levels, eq(schema.levels.id, schema.classes.levelId));
}
type Row = Awaited<ReturnType<typeof baseQuery>>[number];
const shape = (r: Row, e: { total: number; outstanding: number; overdue: number; effectiveDueDate: string | null }) => ({
  id: r.inv.id, number: r.inv.number, status: r.inv.status, source: r.inv.source, dueDate: r.inv.dueDate, effectiveDueDate: e.effectiveDueDate,
  total: e.total, outstanding: e.outstanding, paid: r.inv.status === 'BROUILLON' || r.inv.status === 'ANNULEE' ? 0 : e.total - e.outstanding, overdue: e.overdue,
  issuedAt: r.inv.issuedAt, year: r.yearLabel, student: { id: r.studentId, name: `${r.lastName} ${r.firstName}`, matricule: r.matricule }, className: r.className, levelName: r.levelName,
});

/* ───────────── Barème des frais ───────────── */
const feeBody = z.object({
  schoolId: uuid, schoolYearId: uuid, levelId: uuid.nullable().optional(), label: z.string().trim().min(2).max(120),
  kind: z.enum(KINDS).default('SCOLARITE'), amount: z.number().int().min(0).max(1_000_000_000), optional: z.boolean().default(false),
});
async function checkScope(schoolId: string, yearId: string, levelId?: string | null) {
  const [y] = await db.select().from(schema.schoolYears).where(and(eq(schema.schoolYears.id, yearId), eq(schema.schoolYears.schoolId, schoolId)));
  if (!y) throw badRequest("Cette année scolaire n'appartient pas à l'établissement.");
  if (levelId) { const [l] = await db.select().from(schema.levels).where(and(eq(schema.levels.id, levelId), eq(schema.levels.schoolId, schoolId))); if (!l) throw badRequest("Ce niveau n'appartient pas à l'établissement."); }
}
financeRouter.get('/fees', requirePerm('finance.read'), ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid, schoolYearId: uuid }), req.query); assertSchool(req.user!, q.schoolId);
  const rows = await db.select({ fee: schema.fees, levelName: schema.levels.name }).from(schema.fees).leftJoin(schema.levels, eq(schema.levels.id, schema.fees.levelId))
    .where(and(eq(schema.fees.schoolId, q.schoolId), eq(schema.fees.schoolYearId, q.schoolYearId))).orderBy(sql`${schema.levels.position} nulls first`, sql`case ${schema.fees.kind} when 'INSCRIPTION' then 1 when 'UNIFORME' then 2 when 'FOURNITURES' then 3 when 'SCOLARITE' then 4 else 5 end`, schema.fees.label);
  res.json({ fees: rows.map((r) => ({ ...r.fee, levelName: r.levelName })) });
}));
financeRouter.post('/fees', requirePerm('finance.write'), ah(async (req, res) => {
  const d = parse(feeBody, req.body); assertSchool(req.user!, d.schoolId); await checkScope(d.schoolId, d.schoolYearId, d.levelId);
  try {
    const [f] = await db.insert(schema.fees).values({ ...d, levelId: d.levelId ?? null }).returning();
    await audit(req, 'fee.create', { entity: 'fee', entityId: f.id, schoolId: d.schoolId, details: { label: d.label, amount: d.amount } });
    res.status(201).json({ fee: f });
  } catch (e) { if (pgCode(e) === '23505') throw conflict('Ce frais existe déjà pour ce niveau et cette année.'); throw e; }
}));
financeRouter.patch('/fees/:id', requirePerm('finance.write'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.fees).where(eq(schema.fees.id, req.params.id));
  if (!cur || !canAccessSchool(req.user!, cur.schoolId)) throw notFound();
  const d = parse(z.object({ label: z.string().trim().min(2).max(120), kind: z.enum(KINDS), amount: z.number().int().min(0).max(1_000_000_000), optional: z.boolean(), active: z.boolean() }).partial(), req.body);
  try {
    const [f] = await db.update(schema.fees).set(d).where(eq(schema.fees.id, cur.id)).returning();
    await audit(req, 'fee.update', { entity: 'fee', entityId: f.id, schoolId: f.schoolId, details: { before: { amount: cur.amount, active: cur.active }, after: d } });
    res.json({ fee: f });
  } catch (e) { if (pgCode(e) === '23505') throw conflict('Ce frais existe déjà pour ce niveau et cette année.'); throw e; }
}));
financeRouter.delete('/fees/:id', requirePerm('finance.write'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.fees).where(eq(schema.fees.id, req.params.id));
  if (!cur || !canAccessSchool(req.user!, cur.schoolId)) throw notFound();
  await db.delete(schema.fees).where(eq(schema.fees.id, cur.id)); // les factures déjà créées conservent leurs lignes (copie, pas de lien)
  await audit(req, 'fee.delete', { entity: 'fee', entityId: cur.id, schoolId: cur.schoolId, details: { label: cur.label } });
  res.json({ ok: true });
}));

/* ───────────── Factures ───────────── */
const itemBody = z.object({ label: z.string().trim().min(2).max(160), kind: z.enum(KINDS).default('AUTRE'), amount });

financeRouter.post('/invoices/generate', requirePerm('finance.write'), ah(async (req, res) => {
  const d = parse(z.object({ classId: uuid, dueDate: day.optional() }), req.body);
  const [cls] = await db.select().from(schema.classes).where(eq(schema.classes.id, d.classId));
  if (!cls || !canAccessSchool(req.user!, cls.schoolId)) throw notFound('Classe introuvable.');
  const fees = (await db.select().from(schema.fees).where(and(eq(schema.fees.schoolId, cls.schoolId), eq(schema.fees.schoolYearId, cls.schoolYearId), eq(schema.fees.active, true), eq(schema.fees.optional, false))))
    .filter((f) => f.levelId === null || f.levelId === cls.levelId).filter((f) => f.amount > 0);
  if (!fees.length) throw badRequest('Aucun frais obligatoire n\'est configuré pour ce niveau : définissez d\'abord le barème des frais.');
  const enrs = await db.select().from(schema.enrollments).where(and(eq(schema.enrollments.classId, cls.id), inArray(schema.enrollments.status, [...ACTIVE_ENR])));
  let created = 0, skipped = 0;
  for (const e of enrs) {
    try {
      await db.transaction(async (tx) => {
        const acc = await ensureAccount(tx, e.studentId, cls.schoolId);
        const [inv] = await tx.insert(I).values({ accountId: acc.id, schoolId: cls.schoolId, schoolYearId: cls.schoolYearId, enrollmentId: e.id, source: 'AUTO', dueDate: d.dueDate ?? null, createdBy: req.user!.id }).returning();
        await tx.insert(schema.invoiceItems).values(fees.map((f) => ({ invoiceId: inv.id, label: f.label, kind: f.kind, amount: f.amount })));
      });
      created++;
    } catch (err) { if (pgCode(err) === '23505') skipped++; else throw err; }
  }
  await audit(req, 'invoice.generate', { entity: 'class', entityId: cls.id, schoolId: cls.schoolId, details: { created, skipped } });
  res.json({ created, skipped, students: enrs.length });
}));

financeRouter.post('/invoices', requirePerm('finance.write'), ah(async (req, res) => {
  const d = parse(z.object({ enrollmentId: uuid, dueDate: day.optional(), notes: z.string().trim().max(500).optional(), items: z.array(itemBody).min(1).max(30) }), req.body);
  const [enr] = await db.select({ e: schema.enrollments, schoolId: schema.classes.schoolId }).from(schema.enrollments).innerJoin(schema.classes, eq(schema.classes.id, schema.enrollments.classId)).where(eq(schema.enrollments.id, d.enrollmentId));
  if (!enr || !canAccessSchool(req.user!, enr.schoolId)) throw notFound('Inscription introuvable.');
  const inv = await db.transaction(async (tx) => {
    const acc = await ensureAccount(tx, enr.e.studentId, enr.schoolId);
    const [i] = await tx.insert(I).values({ accountId: acc.id, schoolId: enr.schoolId, schoolYearId: enr.e.schoolYearId, enrollmentId: enr.e.id, source: 'MANUEL', dueDate: d.dueDate ?? null, notes: d.notes, createdBy: req.user!.id }).returning();
    await tx.insert(schema.invoiceItems).values(d.items.map((it) => ({ ...it, invoiceId: i.id })));
    return i;
  });
  await audit(req, 'invoice.create_manual', { entity: 'invoice', entityId: inv.id, schoolId: inv.schoolId });
  res.status(201).json({ invoice: inv });
}));

financeRouter.get('/invoices', requirePerm('finance.read'), ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid, schoolYearId: uuid.optional(), classId: uuid.optional(), order: z.enum(['MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL']).optional(), status: z.enum(['BROUILLON', 'EMISE', 'PARTIELLE', 'PAYEE', 'ANNULEE']).optional(), overdue: z.enum(['1']).optional(), q: z.string().trim().max(80).optional() }), req.query);
  assertSchool(req.user!, q.schoolId);
  const conds = [eq(I.schoolId, q.schoolId)];
  if (q.schoolYearId) conds.push(eq(I.schoolYearId, q.schoolYearId));
  if (q.classId) conds.push(eq(schema.enrollments.classId, q.classId));
  if (q.order) conds.push(eq(schema.levels.order, q.order));
  if (q.status) conds.push(eq(I.status, q.status));
  if (q.q) { const like = `%${q.q.replace(/[%_]/g, '')}%`; conds.push(or(ilike(schema.students.firstName, like), ilike(schema.students.lastName, like), ilike(schema.students.matricule, like), ilike(I.number, like))!); }
  const rows = await baseQuery().where(and(...conds)).orderBy(desc(I.createdAt)).limit(1000);
  const en = await enrich(rows.map((r) => r.inv));
  let list = rows.map((r) => shape(r, en.get(r.inv.id)!));
  if (q.overdue) list = list.filter((x) => x.overdue > 0);
  res.json({ invoices: list, truncated: rows.length === 1000 });
}));

async function detail(id: string) {
  const [row] = await baseQuery().where(eq(I.id, id));
  const [items, payments, discounts, plan, mors, ledger] = await Promise.all([
    db.select().from(schema.invoiceItems).where(eq(schema.invoiceItems.invoiceId, id)),
    db.select().from(schema.payments).where(eq(schema.payments.invoiceId, id)).orderBy(schema.payments.createdAt),
    db.select().from(schema.discounts).where(eq(schema.discounts.invoiceId, id)).orderBy(schema.discounts.createdAt),
    db.select().from(schema.paymentPlans).where(eq(schema.paymentPlans.invoiceId, id)),
    db.select().from(schema.moratoriums).where(eq(schema.moratoriums.invoiceId, id)).orderBy(schema.moratoriums.createdAt),
    db.select({ id: PT.id, kind: PT.kind, amount: PT.amount, createdAt: PT.createdAt, metadata: PT.metadata }).from(PT).where(eq(PT.invoiceId, id)).orderBy(PT.createdAt, PT.id),
  ]);
  const e = (await enrich([row.inv])).get(id)!;
  const paid = row.inv.status === 'PAYEE';
  return { invoice: shape(row, e), notes: row.inv.notes, cancelReason: row.inv.cancelReason, items, payments, discounts, installments: e.installments, ledger,
    moratoriums: mors.map((m) => ({ ...m, effectiveStatus: m.status === 'ACTIF' && paid ? 'RESPECTE' : m.status === 'ACTIF' && e.overdue > 0 && m.newDueDate < todayBenin() ? 'ECHU' : m.status })), plan };
}
financeRouter.get('/invoices/:id', requirePerm('finance.read'), ah(async (req, res) => { await loadInvoice(req.user!, req.params.id); res.json(await detail(req.params.id)); }));

financeRouter.patch('/invoices/:id', requirePerm('finance.write'), ah(async (req, res) => {
  const d = parse(z.object({ dueDate: day.nullable().optional(), notes: z.string().trim().max(500).nullable().optional(), items: z.array(itemBody).min(1).max(30).optional() }), req.body);
  await loadInvoice(req.user!, req.params.id);
  await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, req.params.id);
    if (inv.status !== 'BROUILLON') {
      // Facture émise : seule la date limite peut changer, et jamais en cachant un retard (les prolongations passent par un moratoire).
      if (d.items || d.notes !== undefined) throw conflict('Une facture émise ne peut plus être modifiée : annulez-la et créez-en une nouvelle.');
      throw conflict("Pour repousser une échéance, accordez un moratoire (il est tracé et justifié).");
    }
    const set = { ...(d.dueDate !== undefined ? { dueDate: d.dueDate } : {}), ...(d.notes !== undefined ? { notes: d.notes } : {}) };
    if (Object.keys(set).length) await tx.update(I).set(set).where(eq(I.id, inv.id));
    if (d.items) { await tx.delete(schema.invoiceItems).where(eq(schema.invoiceItems.invoiceId, inv.id)); await tx.insert(schema.invoiceItems).values(d.items.map((it) => ({ ...it, invoiceId: inv.id }))); }
  });
  await audit(req, 'invoice.update_draft', { entity: 'invoice', entityId: req.params.id });
  res.json(await detail(req.params.id));
}));
financeRouter.delete('/invoices/:id', requirePerm('finance.write'), ah(async (req, res) => {
  await loadInvoice(req.user!, req.params.id);
  await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, req.params.id);
    if (inv.status !== 'BROUILLON') throw conflict('Seul un brouillon peut être supprimé ; une facture émise doit être annulée.');
    await tx.delete(I).where(eq(I.id, inv.id));
  });
  await audit(req, 'invoice.delete_draft', { entity: 'invoice', entityId: req.params.id });
  res.json({ ok: true });
}));

/** Émission : attribue le numéro, fige le total et débite le compte de l'élève. Chaque facture dans sa propre transaction. */
financeRouter.post('/invoices/issue', requirePerm('finance.write'), ah(async (req, res) => {
  const d = parse(z.object({ invoiceIds: z.array(uuid).min(1).max(300), dueDate: day.optional() }), req.body);
  const results: { id: string; ok: boolean; number?: string; error?: string }[] = [];
  for (const id of d.invoiceIds) {
    try {
      const inv0 = await loadInvoice(req.user!, id);
      const number = await db.transaction(async (tx) => {
        const inv = await lockInvoice(tx, id);
        if (inv.status !== 'BROUILLON') throw conflict('Déjà émise.');
        const items = await tx.select().from(schema.invoiceItems).where(eq(schema.invoiceItems.invoiceId, id));
        const total = items.reduce((s, i) => s + i.amount, 0);
        if (!items.length || total <= 0) throw badRequest('Facture vide.');
        const [school] = await tx.select().from(schema.schools).where(eq(schema.schools.id, inv.schoolId));
        const [year] = await tx.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, inv.schoolYearId));
        const number = await nextNumber(tx, `invoice:${inv.schoolId}:${inv.schoolYearId}`, `FA-${school.code}-${year.label}`);
        await tx.update(I).set({ number, status: 'EMISE', total, issuedAt: new Date(), issuedBy: req.user!.id, dueDate: inv.dueDate ?? d.dueDate ?? null }).where(eq(I.id, id));
        await post(tx, { accountId: inv.accountId, invoiceId: id, kind: 'DEBIT', amount: total, externalId: `invoice:${id}`, userId: req.user!.id, metadata: { number } });
        const [acc] = await tx.select().from(schema.studentAccounts).where(eq(schema.studentAccounts.id, inv.accountId));
        await notifyParents(tx, acc.studentId, { type: 'finance.invoice', title: 'Nouvelle facture', body: `Facture ${number} : ${fmtMoney(total)}.`, link: '/parent' });
        return number;
      });
      await audit(req, 'invoice.issue', { entity: 'invoice', entityId: id, schoolId: inv0.schoolId, details: { number } });
      results.push({ id, ok: true, number });
    } catch (e) { results.push({ id, ok: false, error: e instanceof Error ? e.message : 'Erreur' }); }
  }
  res.json({ results, issued: results.filter((r) => r.ok).length });
}));

financeRouter.post('/invoices/:id/cancel', requirePerm('finance.adjust'), ah(async (req, res) => {
  const d = parse(z.object({ reason: z.string().trim().min(5).max(300) }), req.body);
  const inv0 = await loadInvoice(req.user!, req.params.id);
  await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, inv0.id);
    if (!OPEN.includes(inv.status as 'EMISE')) throw conflict('Seule une facture émise et sans paiement peut être annulée.');
    if (await reservedByPi(tx, inv.id)) throw conflict('Un paiement Pi est en cours sur cette facture : réessayez dans quelques minutes.');
    const out = await invoiceOutstanding(tx, inv.id);
    if (out !== inv.total) throw conflict('Cette facture a des paiements ou des remises : annulez-les d\'abord (écritures correctives).');
    await post(tx, { accountId: inv.accountId, invoiceId: inv.id, kind: 'CORRECTION', amount: -inv.total, externalId: `cancel:${inv.id}`, userId: req.user!.id, metadata: { reason: d.reason } });
    await tx.update(I).set({ status: 'ANNULEE', cancelledAt: new Date(), cancelReason: d.reason }).where(eq(I.id, inv.id));
  });
  await audit(req, 'invoice.cancel', { entity: 'invoice', entityId: inv0.id, schoolId: inv0.schoolId, details: { reason: d.reason, number: inv0.number } });
  res.json(await detail(inv0.id));
}));

/* ───────────── Paiements (saisie manuelle par la caisse) ───────────── */
financeRouter.post('/invoices/:id/payments', requirePerm('finance.write'), ah(async (req, res) => {
  const d = parse(z.object({ amount, method: z.enum(MANUAL_METHODS), paidAt: day.optional(), externalRef: z.string().trim().min(3).max(120).optional(), note: z.string().trim().max(300).optional() }), req.body);
  if ((d.method === 'VIREMENT' || d.method === 'MOBILE_MONEY') && !d.externalRef) throw badRequest('Indiquez la référence du virement ou de la transaction Mobile Money.');
  if (d.paidAt && d.paidAt > todayBenin()) throw badRequest('La date du paiement ne peut pas être dans le futur.');
  const inv0 = await loadInvoice(req.user!, req.params.id);
  let payment;
  try {
    payment = await db.transaction(async (tx) => {
      const inv = await lockInvoice(tx, inv0.id); // sérialise les paiements simultanés sur la même facture
      if (!OPEN.includes(inv.status as 'EMISE')) throw conflict(inv.status === 'PAYEE' ? 'Cette facture est déjà soldée.' : "Cette facture n'accepte pas de paiement.");
      const reserved = await reservedByPi(tx, inv.id);
      const out = (await invoiceOutstanding(tx, inv.id)) - reserved;
      if (d.amount > out) throw badRequest(`Le montant dépasse le reste à payer (${fmtMoney(Math.max(out, 0))})${reserved ? ` — ${fmtMoney(reserved)} sont en cours de paiement par Pi` : ''}.`);
      const [school] = await tx.select().from(schema.schools).where(eq(schema.schools.id, inv.schoolId));
      const [year] = await tx.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, inv.schoolYearId));
      const reference = await nextNumber(tx, `receipt:${inv.schoolId}:${inv.schoolYearId}`, `RC-${school.code}-${year.label}`);
      const [acc] = await tx.select().from(schema.studentAccounts).where(eq(schema.studentAccounts.id, inv.accountId));
      const [p] = await tx.insert(schema.payments).values({ invoiceId: inv.id, studentId: acc.studentId, method: d.method, status: 'CONFIRME', amount: d.amount, reference,
        externalRef: d.externalRef ?? null, paidAt: d.paidAt ?? todayBenin(), note: d.note, confirmedBy: req.user!.id }).returning();
      await post(tx, { accountId: inv.accountId, invoiceId: inv.id, kind: 'CREDIT', amount: d.amount, externalId: `payment:${p.id}`, paymentId: p.id, userId: req.user!.id, metadata: { reference, method: d.method } });
      const st = await refreshStatus(tx, inv);
      await notifyParents(tx, acc.studentId, { type: 'finance.payment', title: 'Paiement enregistré', body: `Reçu ${reference} : ${fmtMoney(d.amount)}${st === 'PAYEE' ? ' — facture soldée.' : '.'}`, link: '/parent' });
      return p;
    });
  } catch (e) { if (pgCode(e) === '23505') throw conflict('Cette référence de transaction a déjà été enregistrée.'); throw e; }
  await audit(req, 'payment.record', { entity: 'payment', entityId: payment.id, schoolId: inv0.schoolId, details: { amount: payment.amount, method: payment.method, reference: payment.reference, invoice: inv0.number } });
  res.status(201).json({ payment, outstanding: await invoiceOutstanding(db, inv0.id) });
}));

financeRouter.post('/payments/:id/reverse', requirePerm('finance.adjust'), ah(async (req, res) => {
  const d = parse(z.object({ reason: z.string().trim().min(5).max(300) }), req.body);
  const [p0] = await db.select().from(schema.payments).where(eq(schema.payments.id, req.params.id));
  if (!p0) throw notFound('Paiement introuvable.');
  const inv0 = await loadInvoice(req.user!, p0.invoiceId);
  await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, inv0.id);
    const [p] = await tx.select().from(schema.payments).where(eq(schema.payments.id, p0.id));
    if (p.status !== 'CONFIRME') throw conflict('Ce paiement est déjà annulé.');
    await tx.update(schema.payments).set({ status: 'REMBOURSE', reversedAt: new Date(), reversedBy: req.user!.id, reverseReason: d.reason }).where(eq(schema.payments.id, p.id));
    await post(tx, { accountId: inv.accountId, invoiceId: inv.id, kind: 'REMBOURSEMENT', amount: p.amount, externalId: `reversal:${p.id}`, paymentId: p.id, userId: req.user!.id, metadata: { reason: d.reason, reference: p.reference } });
    await refreshStatus(tx, inv);
    await notifyParents(tx, p.studentId, { type: 'finance.payment_reversed', title: 'Paiement annulé', body: `Le reçu ${p.reference} (${fmtMoney(p.amount)}) a été annulé par l'administration.`, link: '/parent' });
  });
  await audit(req, 'payment.reverse', { entity: 'payment', entityId: p0.id, schoolId: inv0.schoolId, details: { reason: d.reason, amount: p0.amount, reference: p0.reference } });
  res.json(await detail(inv0.id));
}));

financeRouter.get('/payments', requirePerm('finance.read'), ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid, schoolYearId: uuid.optional(), from: day.optional(), to: day.optional(), method: z.enum(['ESPECES', 'VIREMENT', 'MOBILE_MONEY', 'PI_NETWORK', 'AUTRE']).optional(), q: z.string().trim().max(80).optional() }), req.query);
  assertSchool(req.user!, q.schoolId);
  res.json({ payments: await paymentRows(q) });
}));
async function paymentRows(q: { schoolId: string; schoolYearId?: string; from?: string; to?: string; method?: string; q?: string }) {
  const conds = [eq(I.schoolId, q.schoolId)];
  if (q.schoolYearId) conds.push(eq(I.schoolYearId, q.schoolYearId));
  if (q.from) conds.push(gte(schema.payments.paidAt, q.from)); if (q.to) conds.push(lte(schema.payments.paidAt, q.to));
  if (q.method) conds.push(eq(schema.payments.method, q.method as 'ESPECES'));
  if (q.q) { const like = `%${q.q.replace(/[%_]/g, '')}%`; conds.push(or(ilike(schema.payments.reference, like), ilike(schema.students.lastName, like), ilike(schema.students.firstName, like), ilike(I.number, like), ilike(schema.payments.externalRef, like))!); }
  const rows = await db.select({ p: schema.payments, invoiceNumber: I.number, firstName: schema.students.firstName, lastName: schema.students.lastName, matricule: schema.students.matricule, cashierFirst: schema.users.firstName, cashierLast: schema.users.lastName })
    .from(schema.payments).innerJoin(I, eq(I.id, schema.payments.invoiceId)).innerJoin(schema.students, eq(schema.students.id, schema.payments.studentId))
    .leftJoin(schema.users, eq(schema.users.id, schema.payments.confirmedBy)).where(and(...conds)).orderBy(desc(schema.payments.paidAt), desc(schema.payments.createdAt)).limit(2000);
  return rows.map((r) => ({ id: r.p.id, reference: r.p.reference, paidAt: r.p.paidAt, method: r.p.method, status: r.p.status, amount: r.p.amount, externalRef: r.p.externalRef, invoiceId: r.p.invoiceId, invoiceNumber: r.invoiceNumber,
    student: `${r.lastName} ${r.firstName}`, matricule: r.matricule, cashier: r.cashierLast ? `${r.cashierFirst} ${r.cashierLast}` : null }));
}

/** Données du reçu — partagées entre le personnel (ici) et le parent (family.ts) après contrôle d'accès de chacun. */
export async function receiptData(paymentId: string): Promise<{ data: ReceiptData; schoolId: string; studentId: string }> {
  const [r] = await db.select({ p: schema.payments, inv: I, school: schema.schools, year: schema.schoolYears, student: schema.students, cashierFirst: schema.users.firstName, cashierLast: schema.users.lastName })
    .from(schema.payments).innerJoin(I, eq(I.id, schema.payments.invoiceId)).innerJoin(schema.schools, eq(schema.schools.id, I.schoolId))
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, I.schoolYearId)).innerJoin(schema.students, eq(schema.students.id, schema.payments.studentId))
    .leftJoin(schema.users, eq(schema.users.id, schema.payments.confirmedBy)).where(eq(schema.payments.id, paymentId));
  if (!r) throw notFound('Reçu introuvable.');
  const [cls] = r.inv.enrollmentId ? await db.select({ n: schema.classes.name }).from(schema.enrollments).innerJoin(schema.classes, eq(schema.classes.id, schema.enrollments.classId)).where(eq(schema.enrollments.id, r.inv.enrollmentId)) : [];
  // Reste à payer au moment de l'émission du reçu = solde courant de la facture (un reçu ultérieur ne change pas ce reçu : il reflète l'état actuel).
  const outstanding = await invoiceOutstanding(db, r.inv.id);
  const [pi] = await db.select().from(schema.piPaymentIntents).where(eq(schema.piPaymentIntents.paymentId, r.p.id));
  return { schoolId: r.inv.schoolId, studentId: r.student.id, data: {
    number: r.p.reference, paidAt: r.p.paidAt, method: r.p.method, externalRef: r.p.externalRef, amount: r.p.amount, cancelled: r.p.status !== 'CONFIRME',
    school: { name: r.school.name, address: r.school.address, phone: r.school.phone, email: r.school.email },
    student: { name: `${r.student.lastName} ${r.student.firstName}`, matricule: r.student.matricule, className: cls?.n ?? null },
    invoice: { number: r.inv.number ?? '—', total: r.inv.total, outstanding, year: r.year.label },
    pi: pi ? { amountPi: Number(pi.amountPi), rate: pi.rateFcfaPerPi, network: pi.network } : null, cashier: r.cashierLast ? `${r.cashierFirst} ${r.cashierLast}` : null } };
}
export function sendReceipt(res: import('express').Response, data: ReceiptData) {
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${data.number}.pdf"`); res.setHeader('Cache-Control', 'private, no-store');
  const doc = renderReceipt(data); doc.pipe(res); doc.end();
}
financeRouter.get('/payments/:id/receipt', requirePerm('finance.read'), ah(async (req, res) => {
  const { data, schoolId } = await receiptData(req.params.id);
  if (!canAccessSchool(req.user!, schoolId)) throw notFound('Reçu introuvable.');
  sendReceipt(res, data);
}));

/* ───────────── Remises ───────────── */
financeRouter.post('/invoices/:id/discounts', requirePerm('discounts.grant'), ah(async (req, res) => {
  const d = parse(z.object({ type: z.enum(['POURCENTAGE', 'MONTANT']), value: z.number().int().positive().max(1_000_000_000), reason: z.string().trim().min(5).max(300) }), req.body);
  if (d.type === 'POURCENTAGE' && d.value > 100) throw badRequest('Un pourcentage ne peut pas dépasser 100.');
  const inv0 = await loadInvoice(req.user!, req.params.id);
  const disc = await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, inv0.id);
    if (!OPEN.includes(inv.status as 'EMISE')) throw conflict("Une remise ne peut être accordée que sur une facture émise et non soldée.");
    const out = (await invoiceOutstanding(tx, inv.id)) - (await reservedByPi(tx, inv.id));
    const amt = d.type === 'POURCENTAGE' ? percentAmount(inv.total, d.value) : d.value;
    if (amt <= 0) throw badRequest('Cette remise représente un montant nul.');
    if (amt > out) throw badRequest(`La remise (${fmtMoney(amt)}) dépasse le reste à payer (${fmtMoney(out)}).`);
    const [x] = await tx.insert(schema.discounts).values({ accountId: inv.accountId, invoiceId: inv.id, type: d.type, value: d.value, amount: amt, reason: d.reason, grantedBy: req.user!.id }).returning();
    await post(tx, { accountId: inv.accountId, invoiceId: inv.id, kind: 'REMISE', amount: amt, externalId: `discount:${x.id}`, userId: req.user!.id, metadata: { reason: d.reason } });
    await refreshStatus(tx, inv);
    return x;
  });
  await audit(req, 'discount.grant', { entity: 'discount', entityId: disc.id, schoolId: inv0.schoolId, details: { invoice: inv0.number, type: d.type, value: d.value, amount: disc.amount, reason: d.reason } });
  res.status(201).json(await detail(inv0.id));
}));
financeRouter.post('/discounts/:id/revoke', requirePerm('discounts.grant'), ah(async (req, res) => {
  const d = parse(z.object({ reason: z.string().trim().min(5).max(300) }), req.body);
  const [x0] = await db.select().from(schema.discounts).where(eq(schema.discounts.id, req.params.id));
  if (!x0 || !x0.invoiceId) throw notFound('Remise introuvable.');
  const inv0 = await loadInvoice(req.user!, x0.invoiceId);
  await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, inv0.id);
    const [x] = await tx.select().from(schema.discounts).where(eq(schema.discounts.id, x0.id));
    if (x.revokedAt) throw conflict('Cette remise est déjà révoquée.');
    if (inv.status === 'ANNULEE') throw conflict('Facture annulée.');
    await tx.update(schema.discounts).set({ revokedAt: new Date(), revokedBy: req.user!.id, revokeReason: d.reason }).where(eq(schema.discounts.id, x.id));
    await post(tx, { accountId: inv.accountId, invoiceId: inv.id, kind: 'CORRECTION', amount: x.amount, externalId: `revoke:${x.id}`, userId: req.user!.id, metadata: { reason: d.reason, discountId: x.id } });
    await refreshStatus(tx, inv);
  });
  await audit(req, 'discount.revoke', { entity: 'discount', entityId: x0.id, schoolId: inv0.schoolId, details: { reason: d.reason, amount: x0.amount } });
  res.json(await detail(inv0.id));
}));

/* ───────────── Échéancier et moratoires ───────────── */
financeRouter.put('/invoices/:id/plan', requirePerm('finance.write'), ah(async (req, res) => {
  const d = parse(z.object({ installments: z.array(z.object({ dueDate: day, amount })).max(12) }), req.body);
  const inv0 = await loadInvoice(req.user!, req.params.id);
  await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, inv0.id);
    if (!OPEN.includes(inv.status as 'EMISE')) throw conflict("L'échéancier ne peut être défini que sur une facture émise et non soldée.");
    const used = await tx.select({ id: schema.moratoriums.id }).from(schema.moratoriums).where(and(eq(schema.moratoriums.invoiceId, inv.id), eq(schema.moratoriums.status, 'ACTIF'), sql`${schema.moratoriums.planId} is not null`));
    if (used.length) throw conflict("Des moratoires portent sur l'échéancier actuel : annulez-les avant de le modifier.");
    if (d.installments.length) {
      const sum = d.installments.reduce((s, i) => s + i.amount, 0);
      if (sum !== inv.total) throw badRequest(`La somme des échéances (${fmtMoney(sum)}) doit égaler le total de la facture (${fmtMoney(inv.total)}).`);
      const dates = d.installments.map((i) => i.dueDate); if (new Set(dates).size !== dates.length) throw badRequest('Deux échéances ont la même date.');
    }
    await tx.delete(schema.paymentPlans).where(eq(schema.paymentPlans.invoiceId, inv.id));
    if (d.installments.length) await tx.insert(schema.paymentPlans).values(d.installments.map((i) => ({ invoiceId: inv.id, dueDate: i.dueDate, amount: i.amount })));
  });
  await audit(req, 'invoice.plan', { entity: 'invoice', entityId: inv0.id, schoolId: inv0.schoolId, details: { installments: d.installments.length } });
  res.json(await detail(inv0.id));
}));

financeRouter.post('/invoices/:id/moratoriums', requirePerm('moratoriums.grant'), ah(async (req, res) => {
  const d = parse(z.object({ planId: uuid.optional(), newDueDate: day, reason: z.string().trim().min(5).max(300) }), req.body);
  const inv0 = await loadInvoice(req.user!, req.params.id);
  const m = await db.transaction(async (tx) => {
    const inv = await lockInvoice(tx, inv0.id);
    if (!OPEN.includes(inv.status as 'EMISE')) throw conflict('Un moratoire ne peut être accordé que sur une facture émise et non soldée.');
    const out = await invoiceOutstanding(tx, inv.id);
    const mors = await tx.select().from(schema.moratoriums).where(eq(schema.moratoriums.invoiceId, inv.id));
    const plans = await tx.select().from(schema.paymentPlans).where(eq(schema.paymentPlans.invoiceId, inv.id));
    const info = overdueInfo({ total: inv.total, outstanding: out, dueDate: inv.dueDate, today: todayBenin(), installments: plans.map((p) => ({ id: p.id, dueDate: p.dueDate, amount: p.amount })), moratoriums: mors.map((x) => ({ planId: x.planId, newDueDate: x.newDueDate, status: x.status })) });
    let oldDate: string | null, amt: number;
    if (d.planId) {
      const p = info.installments.find((x) => x.id === d.planId); if (!p) throw badRequest("Cette échéance n'appartient pas à la facture.");
      oldDate = p.effectiveDate; amt = p.amount;
    } else {
      if (plans.length) throw badRequest('Cette facture a un échéancier : choisissez l\'échéance concernée.');
      oldDate = info.effectiveDueDate; amt = out;
      if (!oldDate) throw badRequest("Cette facture n'a pas de date limite : définissez-en une avant d'accorder un délai.");
    }
    if (d.newDueDate <= oldDate) throw badRequest(`La nouvelle date doit être postérieure au ${oldDate}.`);
    if (new Date(d.newDueDate).getTime() - new Date(oldDate).getTime() > 366 * 86400_000) throw badRequest('Un moratoire ne peut pas dépasser un an.');
    const [row] = await tx.insert(schema.moratoriums).values({ accountId: inv.accountId, invoiceId: inv.id, planId: d.planId ?? null, amount: amt, reason: d.reason, oldDueDate: oldDate, newDueDate: d.newDueDate, grantedBy: req.user!.id }).returning();
    const [acc] = await tx.select().from(schema.studentAccounts).where(eq(schema.studentAccounts.id, inv.accountId));
    await notifyParents(tx, acc.studentId, { type: 'finance.moratorium', title: 'Délai de paiement accordé', body: `Facture ${inv.number} : nouvelle date limite le ${new Date(`${d.newDueDate}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' })}.`, link: '/parent' });
    return row;
  });
  await audit(req, 'moratorium.grant', { entity: 'moratorium', entityId: m.id, schoolId: inv0.schoolId, details: { invoice: inv0.number, from: m.oldDueDate, to: m.newDueDate, amount: m.amount, reason: d.reason } });
  res.status(201).json(await detail(inv0.id));
}));
financeRouter.post('/moratoriums/:id/cancel', requirePerm('moratoriums.grant'), ah(async (req, res) => {
  const [m] = await db.select().from(schema.moratoriums).where(eq(schema.moratoriums.id, req.params.id));
  if (!m || !m.invoiceId) throw notFound();
  const inv = await loadInvoice(req.user!, m.invoiceId);
  if (m.status !== 'ACTIF') throw conflict('Ce moratoire n\'est plus actif.');
  await db.update(schema.moratoriums).set({ status: 'ANNULE' }).where(eq(schema.moratoriums.id, m.id));
  await audit(req, 'moratorium.cancel', { entity: 'moratorium', entityId: m.id, schoolId: inv.schoolId });
  res.json(await detail(inv.id));
}));

/* ───────────── Tableau de bord, relances et exports ───────────── */
const scope = z.object({ schoolId: uuid, schoolYearId: uuid });
financeRouter.get('/summary', requirePerm('finance.read'), ah(async (req, res) => {
  const q = parse(scope, req.query); assertSchool(req.user!, q.schoolId);
  const rows = await baseQuery().where(and(eq(I.schoolId, q.schoolId), eq(I.schoolYearId, q.schoolYearId), inArray(I.status, ['EMISE', 'PARTIELLE', 'PAYEE'])));
  const en = await enrich(rows.map((r) => r.inv));
  const list = rows.map((r) => shape(r, en.get(r.inv.id)!));
  const sum = (f: (x: (typeof list)[number]) => number) => list.reduce((s, x) => s + f(x), 0);
  const byClass = new Map<string, { className: string; invoiced: number; collected: number; outstanding: number; overdue: number }>();
  for (const x of list) {
    const k = x.className ?? '—'; const c = byClass.get(k) ?? { className: k, invoiced: 0, collected: 0, outstanding: 0, overdue: 0 };
    c.invoiced += x.total; c.collected += x.paid; c.outstanding += x.outstanding; c.overdue += x.overdue; byClass.set(k, c);
  }
  const pays = await db.select({ method: schema.payments.method, v: sql<number>`sum(${schema.payments.amount})::int`, n: sql<number>`count(*)::int` }).from(schema.payments)
    .innerJoin(I, eq(I.id, schema.payments.invoiceId)).where(and(eq(I.schoolId, q.schoolId), eq(I.schoolYearId, q.schoolYearId), eq(schema.payments.status, 'CONFIRME'))).groupBy(schema.payments.method);
  const [disc] = await db.select({ v: sql<number>`coalesce(sum(${schema.discounts.amount}), 0)::int` }).from(schema.discounts).innerJoin(I, eq(I.id, schema.discounts.invoiceId))
    .where(and(eq(I.schoolId, q.schoolId), eq(I.schoolYearId, q.schoolYearId), sql`${schema.discounts.revokedAt} is null`));
  const [drafts] = await db.select({ n: sql<number>`count(*)::int` }).from(I).where(and(eq(I.schoolId, q.schoolId), eq(I.schoolYearId, q.schoolYearId), eq(I.status, 'BROUILLON')));
  res.json({
    invoiced: sum((x) => x.total), collected: sum((x) => x.paid), outstanding: sum((x) => x.outstanding), overdue: sum((x) => x.overdue), discounts: disc.v,
    counts: { issued: list.length, paid: list.filter((x) => x.status === 'PAYEE').length, partial: list.filter((x) => x.status === 'PARTIELLE').length, overdue: list.filter((x) => x.overdue > 0).length, drafts: drafts.n },
    byMethod: pays, byClass: [...byClass.values()].sort((a, b) => a.className.localeCompare(b.className)),
    topDebtors: list.filter((x) => x.outstanding > 0).sort((a, b) => b.overdue - a.overdue || b.outstanding - a.outstanding).slice(0, 10),
  });
}));

/** Encaissements sur une période choisie au calendrier (toutes années confondues). */
financeRouter.get('/collections', requirePerm('finance.read'), ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid, from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }), req.query); assertSchool(req.user!, q.schoolId);
  if (q.from > q.to) throw badRequest('La date de début doit précéder la date de fin.');
  const where = and(eq(I.schoolId, q.schoolId), eq(schema.payments.status, 'CONFIRME'), sql`${schema.payments.paidAt} >= ${q.from}::date`, sql`${schema.payments.paidAt} <= ${q.to}::date`);
  const byMethod = await db.select({ method: schema.payments.method, v: sql<number>`sum(${schema.payments.amount})::int`, n: sql<number>`count(*)::int` }).from(schema.payments).innerJoin(I, eq(I.id, schema.payments.invoiceId)).where(where).groupBy(schema.payments.method);
  const byMonth = await db.select({ month: sql<string>`to_char(${schema.payments.paidAt}, 'YYYY-MM')`, v: sql<number>`sum(${schema.payments.amount})::int` }).from(schema.payments).innerJoin(I, eq(I.id, schema.payments.invoiceId)).where(where).groupBy(sql`to_char(${schema.payments.paidAt}, 'YYYY-MM')`).orderBy(sql`to_char(${schema.payments.paidAt}, 'YYYY-MM')`);
  res.json({ from: q.from, to: q.to, total: byMethod.reduce((a, b) => a + b.v, 0), count: byMethod.reduce((a, b) => a + b.n, 0), byMethod, byMonth });
}));

financeRouter.post('/reminders', requirePerm('finance.write'), ah(async (req, res) => {
  const q = parse(scope.extend({ classId: uuid.optional() }), req.body); assertSchool(req.user!, q.schoolId);
  const conds = [eq(I.schoolId, q.schoolId), eq(I.schoolYearId, q.schoolYearId), inArray(I.status, ['EMISE', 'PARTIELLE'])];
  if (q.classId) conds.push(eq(schema.enrollments.classId, q.classId));
  const rows = await baseQuery().where(and(...conds));
  const en = await enrich(rows.map((r) => r.inv));
  const since = new Date(Date.now() - 7 * 86400_000);
  let sent = 0, skipped = 0;
  for (const r of rows) {
    const e = en.get(r.inv.id)!; if (e.overdue <= 0) continue;
    const link = `/parent?facture=${r.inv.id}`;
    const parents = (await db.select({ u: schema.parents.userId }).from(schema.parentStudents).innerJoin(schema.parents, eq(schema.parents.id, schema.parentStudents.parentId)).where(eq(schema.parentStudents.studentId, r.studentId))).map((p) => p.u);
    for (const u of parents) {
      const [dup] = await db.select({ id: schema.notifications.id }).from(schema.notifications).where(and(eq(schema.notifications.userId, u), eq(schema.notifications.link, link), gte(schema.notifications.createdAt, since)));
      if (dup) { skipped++; continue; }
      await db.insert(schema.notifications).values({ userId: u, type: 'finance.reminder', title: 'Rappel de paiement', body: `Facture ${r.inv.number} pour ${r.firstName} : ${fmtMoney(e.overdue)} en retard.`, link }); sent++;
    }
  }
  await audit(req, 'finance.reminders', { schoolId: q.schoolId, details: { sent, skipped } });
  res.json({ sent, skipped });
}));

function csvResponse(res: import('express').Response, name: string, rows: unknown[][]) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${name}"`); res.setHeader('Cache-Control', 'private, no-store');
  res.send(toCsv(rows));
}
financeRouter.get('/export/invoices.csv', requirePerm('finance.read'), ah(async (req, res) => {
  const q = parse(scope, req.query); assertSchool(req.user!, q.schoolId);
  const rows = await baseQuery().where(and(eq(I.schoolId, q.schoolId), eq(I.schoolYearId, q.schoolYearId), inArray(I.status, ['EMISE', 'PARTIELLE', 'PAYEE', 'ANNULEE']))).orderBy(I.number);
  const en = await enrich(rows.map((r) => r.inv));
  await audit(req, 'finance.export_invoices', { schoolId: q.schoolId, details: { rows: rows.length } });
  csvResponse(res, 'factures.csv', [['Facture', 'Statut', 'Élève', 'Matricule', 'Classe', `Total ${unitName()}`, `Payé ${unitName()}`, `Reste ${unitName()}`, `En retard ${unitName()}`, 'Date limite'],
    ...rows.map((r) => { const x = shape(r, en.get(r.inv.id)!); return [x.number, x.status, x.student.name, x.student.matricule, x.className, x.total, x.paid, x.outstanding, x.overdue, x.effectiveDueDate]; })]);
}));
financeRouter.get('/export/payments.csv', requirePerm('finance.read'), ah(async (req, res) => {
  const q = parse(scope.extend({ from: day.optional(), to: day.optional() }), req.query); assertSchool(req.user!, q.schoolId);
  const rows = await paymentRows(q);
  await audit(req, 'finance.export_payments', { schoolId: q.schoolId, details: { rows: rows.length } });
  csvResponse(res, 'paiements.csv', [['Reçu', 'Date', 'Élève', 'Matricule', 'Facture', 'Mode', 'Référence', `Montant ${unitName()}`, 'Statut', 'Caissier'],
    ...rows.map((r) => [r.reference, r.paidAt, r.student, r.matricule, r.invoiceNumber, METHOD_LABEL[r.method] ?? r.method, r.externalRef, r.amount, r.status, r.cashier])]);
}));

export { enrich as financeEnrich };
export type { Tx };
