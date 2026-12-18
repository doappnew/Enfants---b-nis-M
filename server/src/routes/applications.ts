import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, conflict, forbidden, notFound, parse, pgCode } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, canAccessSchool, requirePerm } from '../middleware/auth.js';
import { assertParentOfStudent, parentOf } from './students.js';
import { nextMatricule } from '../lib/structure.js';
import { ensureAccount, nextNumber, post } from '../lib/finance.js';
import { requirementsFor, previousSchoolRequired } from '../lib/admission.js';

export const applicationsRouter = Router();
const uuid = z.string().uuid();

type Status = typeof schema.applications.$inferSelect['status'];
export const TRANSITIONS: Record<Status, Status[]> = {
  BROUILLON: ['EN_ATTENTE'],
  EN_ATTENTE: ['EN_COURS_EXAMEN', 'DOCUMENTS_REQUIS', 'ACCEPTE', 'REFUSE'],
  EN_COURS_EXAMEN: ['DOCUMENTS_REQUIS', 'ACCEPTE', 'REFUSE'],
  DOCUMENTS_REQUIS: ['EN_ATTENTE', 'REFUSE'],
  ACCEPTE: ['FINALISEE', 'REFUSE'],
  FINALISEE: [],
  REFUSE: [],
};
const LABELS: Record<Status, string> = {
  BROUILLON: 'Brouillon', EN_ATTENTE: 'En attente', EN_COURS_EXAMEN: "En cours d'examen",
  DOCUMENTS_REQUIS: 'Documents complémentaires demandés', ACCEPTE: 'Accepté', REFUSE: 'Refusé', FINALISEE: 'Inscription finalisée',
};

async function notify(userIds: string[], type: string, title: string, body?: string, link?: string) {
  if (!userIds.length) return;
  await db.insert(schema.notifications).values(userIds.map((userId) => ({ userId, type, title, body, link })));
}

/** Vérifie que niveau, année et classe demandée appartiennent bien à l'établissement choisi. */
async function validateTarget(d: { schoolId: string; schoolYearId: string; levelId: string; requestedClassId?: string | null }) {
  const [school] = await db.select().from(schema.schools).where(and(eq(schema.schools.id, d.schoolId), eq(schema.schools.active, true)));
  if (!school) throw badRequest("Cet établissement n'accepte pas de demandes pour le moment.");
  const [yr] = await db.select().from(schema.schoolYears).where(and(eq(schema.schoolYears.id, d.schoolYearId), eq(schema.schoolYears.schoolId, d.schoolId), eq(schema.schoolYears.archived, false)));
  const [lvl] = await db.select().from(schema.levels).where(and(eq(schema.levels.id, d.levelId), eq(schema.levels.schoolId, d.schoolId), eq(schema.levels.active, true)));
  if (!yr || !lvl) throw badRequest('Année scolaire ou niveau invalide pour cet établissement.');
  if (d.requestedClassId) {
    const [c] = await db.select().from(schema.classes).where(and(eq(schema.classes.id, d.requestedClassId), eq(schema.classes.schoolId, d.schoolId), eq(schema.classes.schoolYearId, d.schoolYearId), eq(schema.classes.levelId, d.levelId)));
    if (!c) throw badRequest('Classe demandée invalide.');
  }
  return school;
}


/** État du dossier : pièces exigées pour le niveau (fournies ou non) et scolarité antérieure. */
async function dossierState(a: typeof schema.applications.$inferSelect) {
  const [lvl] = await db.select({ code: schema.levels.code }).from(schema.levels).where(eq(schema.levels.id, a.levelId));
  const [school] = await db.select({ settings: schema.schools.settings }).from(schema.schools).where(eq(schema.schools.id, a.schoolId));
  const extra = ((school.settings as { requiredDocuments?: string[] }).requiredDocuments) ?? [];
  const docs = await db.select({ id: schema.documents.id, kind: schema.documents.kind, originalName: schema.documents.originalName, sizeBytes: schema.documents.sizeBytes }).from(schema.documents).where(eq(schema.documents.applicationId, a.id));
  const requirements = requirementsFor(lvl.code, extra).map((r) => ({ ...r, files: docs.filter((d) => d.kind === r.kind) }));
  const missing = requirements.filter((r) => r.required && !r.files.length).map((r) => r.label);
  const needPrev = previousSchoolRequired(lvl.code);
  const previousOk = !needPrev || !!(a.previousSchool && a.previousLevel);
  return { requirements, missing, needPrevious: needPrev, previousOk, otherFiles: docs.filter((d) => !requirements.some((r) => r.kind === d.kind)) };
}

function assertComplete(st: Awaited<ReturnType<typeof dossierState>>) {
  if (!st.previousOk) throw badRequest("Indiquez l'établissement et la classe d'où vient l'enfant.");
  if (st.missing.length) throw badRequest(`Pièces obligatoires manquantes : ${st.missing.join(', ')}.`);
}

const target = z.object({
  schoolId: uuid, schoolYearId: uuid, levelId: uuid, requestedClassId: uuid.optional().nullable(),
  parentNote: z.string().trim().max(1000).optional().nullable(),
  previousSchool: z.string().trim().max(200).optional().nullable(),
  previousLevel: z.string().trim().max(60).optional().nullable(),
  previousYear: z.string().trim().max(20).optional().nullable(),
});

/* ─── Parent ─── */
applicationsRouter.get('/mine', ah(async (req, res) => {
  const p = await parentOf(req.user!);
  const rows = await db.select({
    id: schema.applications.id, status: schema.applications.status, staffNote: schema.applications.staffNote,
    previousSchool: schema.applications.previousSchool, previousLevel: schema.applications.previousLevel, previousYear: schema.applications.previousYear, levelId: schema.applications.levelId,
    submittedAt: schema.applications.submittedAt, createdAt: schema.applications.createdAt,
    studentId: schema.students.id, studentName: sql<string>`${schema.students.firstName} || ' ' || ${schema.students.lastName}`,
    schoolName: schema.schools.name, levelName: schema.levels.name, year: schema.schoolYears.label,
  }).from(schema.applications)
    .innerJoin(schema.students, eq(schema.students.id, schema.applications.studentId))
    .innerJoin(schema.schools, eq(schema.schools.id, schema.applications.schoolId))
    .innerJoin(schema.levels, eq(schema.levels.id, schema.applications.levelId))
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.applications.schoolYearId))
    .where(eq(schema.applications.parentId, p.id)).orderBy(desc(schema.applications.createdAt));
  res.json({ applications: rows.map((r) => ({ ...r, statusLabel: LABELS[r.status] })) });
}));

applicationsRouter.post('/mine', ah(async (req, res) => {
  const d = parse(target.extend({ studentId: uuid }), req.body);
  const { parent } = await assertParentOfStudent(req.user!, d.studentId);
  await validateTarget(d);
  const [stu] = await db.select().from(schema.students).where(eq(schema.students.id, d.studentId));
  if (stu.status === 'ACTIF') {
    const [already] = await db.select({ id: schema.enrollments.id }).from(schema.enrollments)
      .where(and(eq(schema.enrollments.studentId, stu.id), eq(schema.enrollments.schoolYearId, d.schoolYearId)));
    if (already) throw conflict('Cet enfant est déjà inscrit pour cette année scolaire.');
  }
  try {
    const [a] = await db.insert(schema.applications).values({ ...d, parentId: parent.id }).returning();
    await audit(req, 'application.create', { entity: 'application', entityId: a.id, schoolId: d.schoolId });
    res.status(201).json({ application: a });
  } catch (e) {
    if (pgCode(e) === '23505') throw conflict('Une demande existe déjà pour cet enfant et cette année scolaire.');
    throw e;
  }
}));

async function ownApplication(userId: string, appId: string, user: Express.Request['user']) {
  const p = await parentOf(user!);
  const [a] = await db.select().from(schema.applications).where(and(eq(schema.applications.id, appId), eq(schema.applications.parentId, p.id)));
  if (!a) throw notFound('Demande introuvable.');
  return a;
}

applicationsRouter.get('/mine/:id/checklist', ah(async (req, res) => {
  const a = await ownApplication(req.user!.id, req.params.id, req.user);
  res.json(await dossierState(a));
}));

applicationsRouter.patch('/mine/:id', ah(async (req, res) => {
  const a = await ownApplication(req.user!.id, req.params.id, req.user);
  if (!['BROUILLON', 'DOCUMENTS_REQUIS'].includes(a.status)) throw forbidden('Cette demande ne peut plus être modifiée.');
  const d = parse(target.partial(), req.body);
  await validateTarget({ schoolId: d.schoolId ?? a.schoolId, schoolYearId: d.schoolYearId ?? a.schoolYearId, levelId: d.levelId ?? a.levelId, requestedClassId: d.requestedClassId === undefined ? a.requestedClassId : d.requestedClassId });
  const [u] = await db.update(schema.applications).set({ ...d, updatedAt: new Date() }).where(eq(schema.applications.id, a.id)).returning();
  res.json({ application: u });
}));

/** Frais d'inscription : crée (une seule fois) la facture du dossier, payable en Pi comme toute facture. Montant = tarif « Inscription » du niveau, sinon 1 (test). */
applicationsRouter.post('/mine/:id/fee-invoice', ah(async (req, res) => {
  const a = await ownApplication(req.user!.id, req.params.id, req.user);
  if (a.status === 'REFUSE') throw forbidden('Cette demande a été refusée.');
  const { rel } = await assertParentOfStudent(req.user!, a.studentId);
  if (!rel.canPay) throw forbidden("Vous n'êtes pas autorisé à payer pour cet enfant.");
  const out = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'appfee:' + a.id}))`);
    const acc = await ensureAccount(tx, a.studentId, a.schoolId);
    const [ex] = await tx.select().from(schema.invoices).where(and(eq(schema.invoices.accountId, acc.id), eq(schema.invoices.schoolYearId, a.schoolYearId), eq(schema.invoices.source, 'DOSSIER'), ne(schema.invoices.status, 'ANNULEE')));
    if (ex) return { invoiceId: ex.id, created: false };
    const [fee] = await tx.select().from(schema.fees).where(and(eq(schema.fees.schoolId, a.schoolId), eq(schema.fees.schoolYearId, a.schoolYearId), eq(schema.fees.kind, 'INSCRIPTION'), eq(schema.fees.active, true), or(eq(schema.fees.levelId, a.levelId), isNull(schema.fees.levelId)))).orderBy(sql`${schema.fees.levelId} nulls last`).limit(1);
    const amount = fee?.amount ?? 1;
    const [school] = await tx.select().from(schema.schools).where(eq(schema.schools.id, a.schoolId));
    const [year] = await tx.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, a.schoolYearId));
    const [inv] = await tx.insert(schema.invoices).values({ accountId: acc.id, schoolId: a.schoolId, schoolYearId: a.schoolYearId, source: 'DOSSIER', createdBy: req.user!.id, notes: "Frais d'inscription (dossier)" }).returning();
    await tx.insert(schema.invoiceItems).values({ invoiceId: inv.id, label: fee?.label ?? "Frais d'inscription (test)", kind: 'INSCRIPTION', amount });
    const number = await nextNumber(tx, `invoice:${a.schoolId}:${a.schoolYearId}`, `FA-${school.code}-${year.label}`);
    await tx.update(schema.invoices).set({ number, status: 'EMISE', total: amount, issuedAt: new Date(), issuedBy: req.user!.id }).where(eq(schema.invoices.id, inv.id));
    await post(tx, { accountId: acc.id, invoiceId: inv.id, kind: 'DEBIT', amount, externalId: `invoice:${inv.id}`, userId: req.user!.id, metadata: { number, application: a.id } });
    return { invoiceId: inv.id, created: true };
  });
  if (out.created) await audit(req, 'application.fee_invoice', { entity: 'invoice', entityId: out.invoiceId, schoolId: a.schoolId });
  res.status(out.created ? 201 : 200).json(out);
}));

applicationsRouter.post('/mine/:id/submit', ah(async (req, res) => {
  const a = await ownApplication(req.user!.id, req.params.id, req.user);
  if (!['BROUILLON', 'DOCUMENTS_REQUIS'].includes(a.status)) throw forbidden('Cette demande a déjà été soumise.');
  assertComplete(await dossierState(a));
  await db.transaction(async (tx) => {
    await tx.update(schema.applications).set({ status: 'EN_ATTENTE', submittedAt: new Date(), updatedAt: new Date() }).where(eq(schema.applications.id, a.id));
    // L'élève devient visible du personnel de l'établissement choisi uniquement à la soumission.
    await tx.update(schema.students).set({ schoolId: a.schoolId }).where(and(eq(schema.students.id, a.studentId), eq(schema.students.status, 'PROSPECT')));
  });
  const staff = await db.select({ id: schema.users.id }).from(schema.users)
    .where(and(eq(schema.users.schoolId, a.schoolId), inArray(schema.users.role, ['DIRECTEUR', 'ADMINISTRATEUR', 'SECRETAIRE']), eq(schema.users.active, true)));
  await notify(staff.map((s) => s.id), 'application', 'Nouveau dossier à traiter', 'Une demande d\'inscription vient d\'être soumise.', '/admin/inscriptions');
  await audit(req, 'application.submit', { entity: 'application', entityId: a.id, schoolId: a.schoolId });
  res.json({ ok: true, status: 'EN_ATTENTE' });
}));

/* ─── Administration ─── */
applicationsRouter.get('/', requirePerm('applications.review'), ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid.optional(), status: z.string().optional() }), req.query);
  const ids = req.user!.schoolIds;
  const conds = [sql`${schema.applications.status} <> 'BROUILLON'`];
  if (q.schoolId) { assertSchool(req.user!, q.schoolId); conds.push(eq(schema.applications.schoolId, q.schoolId)); }
  else if (ids !== null) conds.push(ids.length ? inArray(schema.applications.schoolId, ids) : sql`false`);
  if (q.status) conds.push(eq(schema.applications.status, q.status as Status));
  const rows = await db.select({
    id: schema.applications.id, status: schema.applications.status, submittedAt: schema.applications.submittedAt,
    schoolId: schema.applications.schoolId, studentId: schema.students.id,
    studentName: sql<string>`${schema.students.firstName} || ' ' || ${schema.students.lastName}`, birthDate: schema.students.birthDate,
    levelName: schema.levels.name, parentName: sql<string>`${schema.users.firstName} || ' ' || ${schema.users.lastName}`,
    parentPhone: schema.users.phone, parentEmail: schema.users.email,
  }).from(schema.applications)
    .innerJoin(schema.students, eq(schema.students.id, schema.applications.studentId))
    .innerJoin(schema.levels, eq(schema.levels.id, schema.applications.levelId))
    .innerJoin(schema.parents, eq(schema.parents.id, schema.applications.parentId))
    .innerJoin(schema.users, eq(schema.users.id, schema.parents.userId))
    .where(and(...conds)).orderBy(desc(schema.applications.submittedAt)).limit(200);
  res.json({ applications: rows.map((r) => ({ ...r, statusLabel: LABELS[r.status] })) });
}));

applicationsRouter.get('/:id/dossier', requirePerm('applications.review'), ah(async (req, res) => {
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, req.params.id));
  if (!a || !canAccessSchool(req.user!, a.schoolId)) throw notFound('Demande introuvable.');
  const [stu] = await db.select({ firstName: schema.students.firstName, lastName: schema.students.lastName, birthDate: schema.students.birthDate, birthPlace: schema.students.birthPlace, gender: schema.students.gender }).from(schema.students).where(eq(schema.students.id, a.studentId));
  const st = await dossierState(a);
  res.json({ student: stu, previousSchool: a.previousSchool, previousLevel: a.previousLevel, previousYear: a.previousYear, parentNote: a.parentNote, staffNote: a.staffNote, ...st });
}));

applicationsRouter.post('/:id/status', requirePerm('applications.review'), ah(async (req, res) => {
  const d = parse(z.object({ status: z.enum(['EN_COURS_EXAMEN', 'DOCUMENTS_REQUIS', 'ACCEPTE', 'REFUSE', 'FINALISEE']), staffNote: z.string().trim().max(1000).optional(), assignedClassId: uuid.optional() }), req.body);
  const [a] = await db.select().from(schema.applications).where(eq(schema.applications.id, req.params.id));
  if (!a || !canAccessSchool(req.user!, a.schoolId)) throw notFound('Demande introuvable.');
  if (!TRANSITIONS[a.status].includes(d.status)) throw badRequest(`Passage impossible de « ${LABELS[a.status]} » vers « ${LABELS[d.status]} ».`);
  if (['REFUSE', 'DOCUMENTS_REQUIS'].includes(d.status) && !d.staffNote) throw badRequest('Un motif est obligatoire pour cette décision.');

  if (['ACCEPTE', 'FINALISEE'].includes(d.status)) assertComplete(await dossierState(a));

  const [parentUser] = await db.select({ id: schema.users.id }).from(schema.parents).innerJoin(schema.users, eq(schema.users.id, schema.parents.userId)).where(eq(schema.parents.id, a.parentId));

  if (d.status === 'FINALISEE') {
    const classId = d.assignedClassId ?? a.assignedClassId ?? a.requestedClassId;
    if (!classId) throw badRequest('Choisissez une classe pour finaliser l\'inscription.');
    const result = await db.transaction(async (tx) => {
      // Verrou sur la classe : évite de dépasser l'effectif si deux dossiers sont finalisés en même temps.
      await tx.execute(sql`select 1 from classes where id = ${classId} for update`);
      const [cls] = await tx.select().from(schema.classes).where(and(eq(schema.classes.id, classId), eq(schema.classes.schoolId, a.schoolId), eq(schema.classes.schoolYearId, a.schoolYearId), eq(schema.classes.archived, false)));
      if (!cls) throw badRequest('Classe invalide pour cet établissement et cette année.');
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(schema.enrollments).where(and(eq(schema.enrollments.classId, classId), inArray(schema.enrollments.status, ['ACTIVE', 'REDOUBLEMENT'])));
      if (n >= cls.capacity) throw conflict(`La classe ${cls.name} est complète (${cls.capacity} places).`);
      const [school] = await tx.select().from(schema.schools).where(eq(schema.schools.id, a.schoolId));
      const [year] = await tx.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, a.schoolYearId));
      const [stu] = await tx.select().from(schema.students).where(eq(schema.students.id, a.studentId));
      const matricule = stu.matricule ?? await nextMatricule(tx, school, year.label);
      await tx.update(schema.students).set({ matricule, schoolId: a.schoolId, status: 'ACTIF', updatedAt: new Date() }).where(eq(schema.students.id, a.studentId));
      await tx.insert(schema.enrollments).values({ schoolId: a.schoolId, studentId: a.studentId, schoolYearId: a.schoolYearId, classId });
      await tx.insert(schema.studentAccounts).values({ studentId: a.studentId, schoolId: a.schoolId }).onConflictDoNothing();
      await tx.update(schema.applications).set({ status: 'FINALISEE', assignedClassId: classId, staffNote: d.staffNote ?? a.staffNote, decidedAt: new Date(), decidedBy: req.user!.id, updatedAt: new Date() }).where(eq(schema.applications.id, a.id));
      return { matricule, className: cls.name };
    });
    await notify(parentUser ? [parentUser.id] : [], 'application', 'Inscription finalisée', `Matricule ${result.matricule} — classe ${result.className}.`, '/parent');
    await audit(req, 'application.finalize', { entity: 'application', entityId: a.id, schoolId: a.schoolId, details: result });
    return res.json({ ok: true, status: 'FINALISEE', ...result });
  }

  await db.update(schema.applications).set({
    status: d.status, staffNote: d.staffNote ?? a.staffNote, updatedAt: new Date(),
    ...(d.assignedClassId ? { assignedClassId: d.assignedClassId } : {}),
    ...(['ACCEPTE', 'REFUSE'].includes(d.status) ? { decidedAt: new Date(), decidedBy: req.user!.id } : {}),
  }).where(eq(schema.applications.id, a.id));
  await notify(parentUser ? [parentUser.id] : [], 'application', `Dossier : ${LABELS[d.status]}`, d.staffNote, '/parent/inscriptions');
  await audit(req, 'application.status', { entity: 'application', entityId: a.id, schoolId: a.schoolId, details: { from: a.status, to: d.status } });
  res.json({ ok: true, status: d.status });
}));
