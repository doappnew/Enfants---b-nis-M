import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { config } from '../config.js';
import { ah, notFound, parse } from '../lib/errors.js';
import { financeEnrich, receiptData, sendReceipt } from './finance.js';
import { assertParentOfStudent } from './students.js';

/** Suivi d'un enfant par son parent : toujours filtré par le lien officiel parent-élève. */
export const familyRouter = Router();

async function enrollmentIds(studentId: string) {
  return (await db.select({ id: schema.enrollments.id }).from(schema.enrollments).where(eq(schema.enrollments.studentId, studentId))).map((e) => e.id);
}

familyRouter.get('/children/:id/reports', ah(async (req, res) => {
  await assertParentOfStudent(req.user!, req.params.id);
  const rows = await db.select({ id: schema.reportCards.id, period: schema.reportCards.period, average: schema.reportCards.average, rank: schema.reportCards.rank, publishedAt: schema.reportCards.publishedAt, snapshot: schema.reportCards.snapshot, councilDecision: schema.reportCards.councilDecision })
    .from(schema.reportCards).innerJoin(schema.enrollments, eq(schema.enrollments.id, schema.reportCards.enrollmentId))
    .where(and(eq(schema.enrollments.studentId, req.params.id), eq(schema.reportCards.status, 'PUBLIE'))).orderBy(desc(schema.reportCards.publishedAt));
  res.json({ reports: rows.map((r) => { const s = r.snapshot as { year?: string; periodLabel?: string; classSize?: number; scale?: number; subjects?: unknown[]; className?: string } | null; return { id: r.id, period: r.period, periodLabel: s?.periodLabel ?? r.period, year: s?.year, className: s?.className, scale: s?.scale, average: r.average === null ? null : Number(r.average), rank: r.rank, classSize: s?.classSize, subjects: s?.subjects ?? [], councilDecision: r.councilDecision, publishedAt: r.publishedAt }; }) });
}));

familyRouter.get('/children/:id/attendance', ah(async (req, res) => {
  await assertParentOfStudent(req.user!, req.params.id);
  const q = parse(z.object({ from: z.string().date().optional(), to: z.string().date().optional() }), req.query);
  const ids = await enrollmentIds(req.params.id);
  if (!ids.length) return res.json({ records: [], totals: { PRESENT: 0, ABSENT: 0, RETARD: 0, ABSENCE_JUSTIFIEE: 0 } });
  const conds = [sql`${schema.attendance.enrollmentId} = any(${sql.raw(`array[${ids.map((i) => `'${i}'::uuid`).join(',')}]`)})`];
  if (q.from) conds.push(gte(schema.attendance.date, q.from)); if (q.to) conds.push(lte(schema.attendance.date, q.to));
  const rows = await db.select({ date: schema.attendance.date, status: schema.attendance.status, note: schema.attendance.note }).from(schema.attendance).where(and(...conds)).orderBy(desc(schema.attendance.date)).limit(200);
  const totals = { PRESENT: 0, ABSENT: 0, RETARD: 0, ABSENCE_JUSTIFIEE: 0 }; for (const r of rows) totals[r.status]++;
  res.json({ records: rows.filter((r) => r.status !== 'PRESENT'), totals });
}));

familyRouter.get('/children/:id/observations', ah(async (req, res) => {
  await assertParentOfStudent(req.user!, req.params.id);
  const ids = await enrollmentIds(req.params.id);
  if (!ids.length) return res.json({ observations: [] });
  const rows = await db.select({ id: schema.observations.id, text: schema.observations.text, createdAt: schema.observations.createdAt, author: sql<string>`(select u.first_name || ' ' || u.last_name from users u where u.id = observations.author_id)` })
    .from(schema.observations).where(and(eq(schema.observations.visibleToParent, true), sql`${schema.observations.enrollmentId} = any(${sql.raw(`array[${ids.map((i) => `'${i}'::uuid`).join(',')}]`)})`))
    .orderBy(desc(schema.observations.createdAt)).limit(50);
  res.json({ observations: rows });
}));

/* ───────────── Finances : le parent ne voit que les factures émises de SES enfants ───────────── */
familyRouter.get('/children/:id/finance', ah(async (req, res) => {
  await assertParentOfStudent(req.user!, req.params.id);
  const [acc] = await db.select().from(schema.studentAccounts).where(eq(schema.studentAccounts.studentId, req.params.id));
  const [sch] = acc ? await db.select({ enabled: schema.schools.piEnabled, rate: schema.schools.piRateFcfa }).from(schema.schools).where(eq(schema.schools.id, acc.schoolId)) : [];
  const pi = { enabled: !!sch?.enabled && !!(config.accountingUnit === 'PI' || sch.rate) && config.appSurface !== 'backoffice', rateFcfa: config.accountingUnit === 'PI' ? 1 : sch?.rate ?? null, unit: config.accountingUnit, network: config.pi.network };
  if (!acc) return res.json({ balance: 0, overdue: 0, invoices: [], pi });
  const invs = await db.select().from(schema.invoices).where(and(eq(schema.invoices.accountId, acc.id), sql`${schema.invoices.status} in ('EMISE','PARTIELLE','PAYEE')`)).orderBy(desc(schema.invoices.issuedAt));
  const en = await financeEnrich(invs);
  const ids = invs.map((i) => i.id);
  const [items, pays, discs, mors, years] = ids.length ? await Promise.all([
    db.select().from(schema.invoiceItems).where(sql`${schema.invoiceItems.invoiceId} = any(${sql.raw(`array[${ids.map((i) => `'${i}'::uuid`).join(',')}]`)})`),
    db.select().from(schema.payments).where(sql`${schema.payments.invoiceId} = any(${sql.raw(`array[${ids.map((i) => `'${i}'::uuid`).join(',')}]`)})`).orderBy(desc(schema.payments.paidAt)),
    db.select().from(schema.discounts).where(sql`${schema.discounts.invoiceId} = any(${sql.raw(`array[${ids.map((i) => `'${i}'::uuid`).join(',')}]`)})`),
    db.select().from(schema.moratoriums).where(sql`${schema.moratoriums.invoiceId} = any(${sql.raw(`array[${ids.map((i) => `'${i}'::uuid`).join(',')}]`)})`),
    db.select().from(schema.schoolYears),
  ]) : [[], [], [], [], []] as const;
  const out = invs.map((i) => {
    const e = en.get(i.id)!;
    return { id: i.id, number: i.number, status: i.status, year: years.find((y) => y.id === i.schoolYearId)?.label, total: i.total, outstanding: e.outstanding, overdue: e.overdue, dueDate: e.effectiveDueDate,
      items: items.filter((x) => x.invoiceId === i.id).map((x) => ({ label: x.label, amount: x.amount })),
      installments: e.installments,
      payments: pays.filter((p) => p.invoiceId === i.id).map((p) => ({ id: p.id, reference: p.reference, paidAt: p.paidAt, method: p.method, amount: p.amount, cancelled: p.status !== 'CONFIRME' })),
      discounts: discs.filter((x) => x.invoiceId === i.id && !x.revokedAt).map((x) => ({ amount: x.amount, reason: x.reason })),
      moratoriums: mors.filter((x) => x.invoiceId === i.id && x.status === 'ACTIF').map((x) => ({ newDueDate: x.newDueDate, reason: x.reason })) };
  });
  res.json({ balance: out.reduce((s, x) => s + x.outstanding, 0), overdue: out.reduce((s, x) => s + x.overdue, 0), invoices: out, pi, surface: config.appSurface });
}));

/** Reçu d'un paiement : accessible au parent uniquement s'il s'agit d'un enfant lié à son compte (404 sinon). */
familyRouter.get('/payments/:id/receipt', ah(async (req, res) => {
  const { data, studentId } = await receiptData(req.params.id).catch(() => { throw notFound('Reçu introuvable.'); });
  await assertParentOfStudent(req.user!, studentId);
  sendReceipt(res, data);
}));
