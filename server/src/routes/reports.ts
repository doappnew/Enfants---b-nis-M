import { Router } from 'express';
import { z } from 'zod';
import { and, eq, inArray } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, conflict, forbidden, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { canAccessSchool, requirePerm } from '../middleware/auth.js';
import { assertClassAccess, loadClass, parentUserIdsOfStudents } from '../lib/access.js';
import { computeClass, type Snapshot } from '../lib/reportData.js';
import { renderReportCard } from '../lib/reportPdf.js';
import { assertParentOfStudent } from './students.js';

export const reportsRouter = Router();
const uuid = z.string().uuid();
const target = z.object({ classId: uuid, period: z.string().trim().toUpperCase().max(20) });
const ACTIVE = ['ACTIVE', 'REDOUBLEMENT'] as const;

/** Génération / saisie de la décision : professeur principal ou personnel habilité à valider. */
async function assertCanPrepare(user: NonNullable<Express.Request['user']>, classId: string) {
  const cls = await loadClass(classId);
  if (user.role === 'ENSEIGNANT') await assertClassAccess(user, cls, { mainOnly: true });
  else { if (!user.perms.has('grades.validate')) throw forbidden(); await assertClassAccess(user, cls); }
  return cls;
}
async function cardsOf(classId: string, period: string) {
  return db.select({ card: schema.reportCards, enr: schema.enrollments }).from(schema.reportCards)
    .innerJoin(schema.enrollments, eq(schema.enrollments.id, schema.reportCards.enrollmentId))
    .where(and(eq(schema.enrollments.classId, classId), eq(schema.reportCards.period, period), inArray(schema.enrollments.status, [...ACTIVE])));
}

/** Liste des bulletins d'une classe pour une période. */
reportsRouter.get('/', ah(async (req, res) => {
  const q = parse(target, req.query);
  const cls = await assertCanPrepare(req.user!, q.classId);
  const rows = await db.select({
    id: schema.reportCards.id, enrollmentId: schema.enrollments.id, firstName: schema.students.firstName, lastName: schema.students.lastName, matricule: schema.students.matricule,
    status: schema.reportCards.status, average: schema.reportCards.average, rank: schema.reportCards.rank, councilDecision: schema.reportCards.councilDecision, appreciation: schema.reportCards.appreciation,
  }).from(schema.enrollments).innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .leftJoin(schema.reportCards, and(eq(schema.reportCards.enrollmentId, schema.enrollments.id), eq(schema.reportCards.period, q.period)))
    .where(and(eq(schema.enrollments.classId, cls.id), inArray(schema.enrollments.status, [...ACTIVE]))).orderBy(schema.students.lastName, schema.students.firstName);
  res.json({ cards: rows.map((r) => ({ ...r, status: r.status ?? 'NON_GENERE', average: r.average === null ? null : Number(r.average) })) });
}));

/** (Re)calcule les moyennes et rangs ; ne touche jamais un bulletin déjà validé ou publié. */
reportsRouter.post('/generate', ah(async (req, res) => {
  const d = parse(target, req.body);
  const cls = await assertCanPrepare(req.user!, d.classId);
  const [per] = await db.select().from(schema.schoolPeriods).where(and(eq(schema.schoolPeriods.schoolYearId, cls.schoolYearId), eq(schema.schoolPeriods.code, d.period)));
  if (!per) throw badRequest("Cette période n'existe pas pour l'année de la classe.");
  const { results } = await computeClass(d.classId, d.period);
  const existing = new Map((await cardsOf(d.classId, d.period)).map((c) => [c.enr.id, c.card]));
  let created = 0, updated = 0, skipped = 0;
  await db.transaction(async (tx) => {
    for (const r of results) {
      const cur = existing.get(r.enrollmentId);
      if (cur && cur.status !== 'BROUILLON') { skipped++; continue; }
      const vals = { average: r.snapshot.average === null ? null : String(r.snapshot.average), rank: r.snapshot.rank, generatedAt: new Date() };
      if (cur) { await tx.update(schema.reportCards).set({ ...vals, appreciation: cur.appreciation ?? r.snapshot.appreciation }).where(eq(schema.reportCards.id, cur.id)); updated++; }
      else { await tx.insert(schema.reportCards).values({ enrollmentId: r.enrollmentId, period: d.period, ...vals, appreciation: r.snapshot.appreciation }); created++; }
    }
  });
  await audit(req, 'report.generate', { entity: 'class', entityId: cls.id, schoolId: cls.schoolId, details: { ...d, created, updated, skipped } });
  res.json({ ok: true, created, updated, skipped });
}));

reportsRouter.patch('/:id', ah(async (req, res) => {
  const d = parse(z.object({ councilDecision: z.string().trim().max(500).optional(), appreciation: z.string().trim().max(500).optional() }), req.body);
  const [row] = await db.select({ card: schema.reportCards, classId: schema.enrollments.classId }).from(schema.reportCards).innerJoin(schema.enrollments, eq(schema.enrollments.id, schema.reportCards.enrollmentId)).where(eq(schema.reportCards.id, req.params.id));
  if (!row) throw notFound('Bulletin introuvable.');
  const cls = await assertCanPrepare(req.user!, row.classId);
  if (row.card.status !== 'BROUILLON') throw conflict('Ce bulletin est validé : il ne peut plus être modifié (demandez la réouverture).');
  await db.update(schema.reportCards).set(d).where(eq(schema.reportCards.id, row.card.id));
  await audit(req, 'report.edit', { entity: 'report_card', entityId: row.card.id, schoolId: cls.schoolId });
  res.json({ ok: true });
}));

/** Validation par un responsable habilité : fige les résultats (snapshot). */
reportsRouter.post('/validate', requirePerm('grades.validate'), ah(async (req, res) => {
  const d = parse(target, req.body);
  const cls = await loadClass(d.classId); await assertClassAccess(req.user!, cls);
  const cards = await cardsOf(d.classId, d.period);
  const { results } = await computeClass(d.classId, d.period);
  if (!results.length) throw badRequest('Aucun élève dans cette classe.');
  const byEnr = new Map(cards.map((c) => [c.enr.id, c.card]));
  const missing = results.filter((r) => !byEnr.has(r.enrollmentId)).map((r) => r.snapshot.student.name);
  if (missing.length) throw badRequest(`Générez d'abord les bulletins (manquants : ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}).`);
  if ([...byEnr.values()].some((c) => c.status !== 'BROUILLON')) throw conflict('Certains bulletins sont déjà validés ou publiés.');
  const noDecision = results.filter((r) => !byEnr.get(r.enrollmentId)!.councilDecision?.trim()).map((r) => r.snapshot.student.name);
  if (noDecision.length) throw badRequest(`Décision du conseil de classe manquante : ${noDecision.slice(0, 5).join(', ')}${noDecision.length > 5 ? '…' : ''}.`);
  await db.transaction(async (tx) => {
    for (const r of results) {
      const c = byEnr.get(r.enrollmentId)!;
      const snap: Snapshot = { ...r.snapshot, appreciation: c.appreciation ?? r.snapshot.appreciation };
      await tx.update(schema.reportCards).set({ status: 'VALIDE', validatedBy: req.user!.id, snapshot: snap, average: snap.average === null ? null : String(snap.average), rank: snap.rank }).where(eq(schema.reportCards.id, c.id));
    }
  });
  await audit(req, 'report.validate', { entity: 'class', entityId: cls.id, schoolId: cls.schoolId, details: { ...d, count: results.length } });
  res.json({ ok: true, validated: results.length });
}));

reportsRouter.post('/publish', requirePerm('grades.validate'), ah(async (req, res) => {
  const d = parse(target, req.body);
  const cls = await loadClass(d.classId); await assertClassAccess(req.user!, cls);
  const cards = await cardsOf(d.classId, d.period);
  if (!cards.length || cards.some((c) => c.card.status !== 'VALIDE')) throw badRequest('Tous les bulletins doivent être validés avant la publication.');
  await db.update(schema.reportCards).set({ status: 'PUBLIE', publishedAt: new Date() }).where(inArray(schema.reportCards.id, cards.map((c) => c.card.id)));
  const parents = await parentUserIdsOfStudents(cards.map((c) => c.enr.studentId));
  const n = cards.flatMap((c) => (parents.get(c.enr.studentId) ?? []).map((userId) => ({ userId, type: 'report_card', title: 'Nouveau bulletin disponible', body: `Bulletin — ${d.period}`, link: '/parent' })));
  if (n.length) await db.insert(schema.notifications).values(n);
  await audit(req, 'report.publish', { entity: 'class', entityId: cls.id, schoolId: cls.schoolId, details: { ...d, count: cards.length } });
  res.json({ ok: true, published: cards.length, notified: n.length });
}));

/** Réouverture exceptionnelle (direction) : le bulletin repasse en brouillon, les notes redeviennent modifiables. Tracé. */
reportsRouter.post('/reopen', requirePerm('grades.validate'), ah(async (req, res) => {
  const d = parse(target.extend({ reason: z.string().trim().min(5).max(300) }), req.body);
  const cls = await loadClass(d.classId); await assertClassAccess(req.user!, cls);
  const cards = await cardsOf(d.classId, d.period);
  if (!cards.length) throw notFound('Aucun bulletin.');
  await db.update(schema.reportCards).set({ status: 'BROUILLON', snapshot: null, publishedAt: null, validatedBy: null }).where(inArray(schema.reportCards.id, cards.map((c) => c.card.id)));
  await audit(req, 'report.reopen', { entity: 'class', entityId: cls.id, schoolId: cls.schoolId, details: d });
  res.json({ ok: true });
}));

/** PDF : parent rattaché (bulletin publié uniquement) ou personnel de l'établissement (aperçu provisoire possible). */
reportsRouter.get('/:id/pdf', ah(async (req, res) => {
  const [row] = await db.select({ card: schema.reportCards, enr: schema.enrollments }).from(schema.reportCards).innerJoin(schema.enrollments, eq(schema.enrollments.id, schema.reportCards.enrollmentId)).where(eq(schema.reportCards.id, req.params.id));
  if (!row) throw notFound('Bulletin introuvable.');
  const u = req.user!; let snap: Snapshot | null = null; let provisional = false;
  if (u.role === 'PARENT') {
    await assertParentOfStudent(u, row.enr.studentId);
    if (row.card.status !== 'PUBLIE') throw notFound('Bulletin introuvable.');
  } else {
    if (u.role === 'ENSEIGNANT') { const cls = await loadClass(row.enr.classId); await assertClassAccess(u, cls, { mainOnly: true }); }
    else { if (!u.perms.has('students.read') || !canAccessSchool(u, row.enr.schoolId)) throw notFound('Bulletin introuvable.'); }
  }
  snap = (row.card.snapshot as Snapshot | null);
  if (!snap) {
    const { results } = await computeClass(row.enr.classId, row.card.period);
    snap = results.find((r) => r.enrollmentId === row.enr.id)?.snapshot ?? null; provisional = true;
  }
  if (!snap) throw notFound();
  const doc = renderReportCard(snap, { councilDecision: row.card.councilDecision, appreciation: row.card.appreciation, provisional });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="bulletin-${row.card.period}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  await audit(req, 'report.pdf', { entity: 'report_card', entityId: row.card.id, schoolId: row.enr.schoolId });
  doc.pipe(res); doc.end();
}));
