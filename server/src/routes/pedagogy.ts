import { Router } from 'express';
import { z } from 'zod';
import { and, asc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, conflict, forbidden, notFound, parse, pgCode } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, canAccessSchool, requirePerm } from '../middleware/auth.js';
import { DEFAULT_GRADING } from '../lib/grading.js';
import { parentOf } from './students.js';

export const pedagogyRouter = Router();
const uuid = z.string().uuid();

/* ─── Matières ─── */
pedagogyRouter.get('/subjects', requirePerm('structure.manage'), ah(async (req, res) => {
  const { schoolId } = parse(z.object({ schoolId: uuid }), req.query); assertSchool(req.user!, schoolId);
  res.json({ subjects: await db.select().from(schema.subjects).where(eq(schema.subjects.schoolId, schoolId)).orderBy(asc(schema.subjects.name)) });
}));
pedagogyRouter.post('/subjects', requirePerm('structure.manage'), ah(async (req, res) => {
  const d = parse(z.object({ schoolId: uuid, name: z.string().trim().min(1).max(100), code: z.string().trim().max(20).optional() }), req.body);
  assertSchool(req.user!, d.schoolId);
  let s;
  try { [s] = await db.insert(schema.subjects).values(d).returning(); }
  catch (e) { if (pgCode(e) === '23505') throw conflict('Une matière portant ce nom existe déjà dans cet établissement.'); throw e; }
  await audit(req, 'subject.create', { entity: 'subject', entityId: s.id, schoolId: d.schoolId });
  res.status(201).json({ subject: s });
}));

/* ─── Enseignants (liste pour les affectations) ─── */
pedagogyRouter.get('/teachers', requirePerm('structure.manage'), ah(async (req, res) => {
  const { schoolId } = parse(z.object({ schoolId: uuid }), req.query); assertSchool(req.user!, schoolId);
  const rows = await db.select({ id: schema.teachers.id, firstName: schema.users.firstName, lastName: schema.users.lastName, speciality: schema.teachers.speciality, active: schema.users.active })
    .from(schema.teachers).innerJoin(schema.users, eq(schema.users.id, schema.teachers.userId)).where(eq(schema.teachers.schoolId, schoolId)).orderBy(schema.users.lastName);
  res.json({ teachers: rows });
}));

/* ─── Matières d'une classe : coefficient et enseignant ─── */
async function classOf(classId: string, user: Express.Request['user']) {
  const [c] = await db.select().from(schema.classes).where(eq(schema.classes.id, classId));
  if (!c || !canAccessSchool(user!, c.schoolId)) throw notFound('Classe introuvable.');
  return c;
}
pedagogyRouter.get('/classes/:classId/subjects', requirePerm('structure.manage'), ah(async (req, res) => {
  await classOf(req.params.classId, req.user);
  const rows = await db.select({ id: schema.classSubjects.id, subjectId: schema.subjects.id, name: schema.subjects.name, coefficient: schema.classSubjects.coefficient, teacherId: schema.classSubjects.teacherId })
    .from(schema.classSubjects).innerJoin(schema.subjects, eq(schema.subjects.id, schema.classSubjects.subjectId)).where(eq(schema.classSubjects.classId, req.params.classId)).orderBy(asc(schema.subjects.name));
  res.json({ items: rows.map((r) => ({ ...r, coefficient: Number(r.coefficient) })) });
}));
const csBody = z.object({ subjectId: uuid, teacherId: uuid.nullable().optional(), coefficient: z.number().min(0.25).max(20) });
async function checkTeacherSchool(teacherId: string | null | undefined, schoolId: string) {
  if (!teacherId) return;
  const [t] = await db.select().from(schema.teachers).where(and(eq(schema.teachers.id, teacherId), eq(schema.teachers.schoolId, schoolId)));
  if (!t) throw badRequest('Enseignant invalide pour cet établissement.');
}
pedagogyRouter.put('/classes/:classId/subjects', requirePerm('structure.manage'), ah(async (req, res) => {
  const c = await classOf(req.params.classId, req.user);
  const d = parse(csBody, req.body);
  const [sub] = await db.select().from(schema.subjects).where(and(eq(schema.subjects.id, d.subjectId), eq(schema.subjects.schoolId, c.schoolId)));
  if (!sub) throw badRequest('Matière invalide pour cet établissement.');
  await checkTeacherSchool(d.teacherId, c.schoolId);
  const [row] = await db.insert(schema.classSubjects).values({ classId: c.id, subjectId: d.subjectId, teacherId: d.teacherId ?? null, coefficient: String(d.coefficient) })
    .onConflictDoUpdate({ target: [schema.classSubjects.classId, schema.classSubjects.subjectId], set: { teacherId: d.teacherId ?? null, coefficient: String(d.coefficient) } }).returning();
  await audit(req, 'class_subject.upsert', { entity: 'class_subject', entityId: row.id, schoolId: c.schoolId, details: d });
  res.json({ item: row });
}));
pedagogyRouter.delete('/class-subjects/:id', requirePerm('structure.manage'), ah(async (req, res) => {
  const [cs] = await db.select().from(schema.classSubjects).where(eq(schema.classSubjects.id, req.params.id));
  if (!cs) throw notFound();
  const c = await classOf(cs.classId, req.user);
  const [used] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.assessments).where(eq(schema.assessments.classSubjectId, cs.id));
  if (used.n > 0) throw conflict('Des évaluations existent déjà pour cette matière : elle ne peut plus être retirée de la classe.');
  await db.delete(schema.classSubjects).where(eq(schema.classSubjects.id, cs.id));
  await audit(req, 'class_subject.delete', { entity: 'class_subject', entityId: cs.id, schoolId: c.schoolId });
  res.json({ ok: true });
}));
pedagogyRouter.put('/classes/:classId/main-teacher', requirePerm('structure.manage'), ah(async (req, res) => {
  const c = await classOf(req.params.classId, req.user);
  const d = parse(z.object({ teacherId: uuid.nullable() }), req.body);
  await checkTeacherSchool(d.teacherId, c.schoolId);
  await db.update(schema.classes).set({ mainTeacherId: d.teacherId }).where(eq(schema.classes.id, c.id));
  await audit(req, 'class.main_teacher', { entity: 'class', entityId: c.id, schoolId: c.schoolId, details: d });
  res.json({ ok: true });
}));

/* ─── Périodes ─── */
pedagogyRouter.get('/periods', ah(async (req, res) => {
  const { schoolYearId } = parse(z.object({ schoolYearId: uuid }), req.query);
  const [y] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, schoolYearId));
  if (!y) throw notFound();
  if (!canAccessSchool(req.user!, y.schoolId)) {
    // un parent peut lire les périodes d'une école où son enfant est inscrit
    if (req.user!.role !== 'PARENT') throw notFound();
    const p = await parentOf(req.user!);
    const [rel] = await db.select({ id: schema.students.id }).from(schema.parentStudents).innerJoin(schema.students, eq(schema.students.id, schema.parentStudents.studentId)).where(and(eq(schema.parentStudents.parentId, p.id), eq(schema.students.schoolId, y.schoolId))).limit(1);
    if (!rel) throw notFound();
  }
  res.json({ periods: await db.select().from(schema.schoolPeriods).where(eq(schema.schoolPeriods.schoolYearId, schoolYearId)).orderBy(asc(schema.schoolPeriods.position)) });
}));
const periodBody = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,20}$/), label: z.string().trim().min(1).max(80), startDate: z.string().date(), endDate: z.string().date(), position: z.number().int().min(0).max(20).optional() })
  .refine((v) => v.endDate > v.startDate, { message: 'la fin doit suivre le début' });
pedagogyRouter.post('/periods', requirePerm('structure.manage'), ah(async (req, res) => {
  const d = parse(periodBody.and(z.object({ schoolYearId: uuid })), req.body);
  const [y] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, d.schoolYearId));
  if (!y) throw notFound('Année scolaire introuvable.'); assertSchool(req.user!, y.schoolId);
  try {
    const [p] = await db.insert(schema.schoolPeriods).values({ ...d, schoolId: y.schoolId }).returning();
    await audit(req, 'period.create', { entity: 'period', entityId: p.id, schoolId: y.schoolId });
    res.status(201).json({ period: p });
  } catch (e) { if (pgCode(e) === '23505') throw conflict('Ce code de période existe déjà pour cette année.'); throw e; }
}));
pedagogyRouter.delete('/periods/:id', requirePerm('structure.manage'), ah(async (req, res) => {
  const [p] = await db.select().from(schema.schoolPeriods).where(eq(schema.schoolPeriods.id, req.params.id));
  if (!p) throw notFound(); assertSchool(req.user!, p.schoolId);
  const [used] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.assessments)
    .innerJoin(schema.classSubjects, eq(schema.classSubjects.id, schema.assessments.classSubjectId)).innerJoin(schema.classes, eq(schema.classes.id, schema.classSubjects.classId))
    .where(and(eq(schema.classes.schoolYearId, p.schoolYearId), eq(schema.assessments.period, p.code)));
  if (used.n > 0) throw conflict('Des évaluations utilisent cette période.');
  await db.delete(schema.schoolPeriods).where(eq(schema.schoolPeriods.id, p.id));
  await audit(req, 'period.delete', { entity: 'period', entityId: p.id, schoolId: p.schoolId });
  res.json({ ok: true });
}));

/* ─── Règles de calcul ─── */
const configBody = z.object({
  scale: z.number().min(1).max(100), passMark: z.number().min(0).max(100), decimals: z.number().int().min(0).max(3), rankEnabled: z.boolean(),
  kindWeights: z.record(z.string().max(30), z.number().min(0).max(10)),
  appreciations: z.array(z.object({ min: z.number().min(0), label: z.string().trim().min(1).max(40) })).min(1).max(10),
}).refine((c) => c.passMark <= c.scale, { message: 'la note de passage dépasse le barème' });
pedagogyRouter.get('/grading-rules', requirePerm('structure.manage'), ah(async (req, res) => {
  const { schoolId } = parse(z.object({ schoolId: uuid }), req.query); assertSchool(req.user!, schoolId);
  res.json({ rules: await db.select().from(schema.gradingRules).where(eq(schema.gradingRules.schoolId, schoolId)), builtIn: DEFAULT_GRADING });
}));
pedagogyRouter.put('/grading-rules', requirePerm('structure.manage'), ah(async (req, res) => {
  const d = parse(z.object({ schoolId: uuid, levelId: uuid.nullable().optional(), order: z.enum(['MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL']).nullable().optional(), name: z.string().trim().min(1).max(100), config: configBody }), req.body);
  assertSchool(req.user!, d.schoolId);
  if (d.levelId && d.order) throw badRequest('Choisissez un niveau OU un ordre d\'enseignement, pas les deux.');
  if (d.levelId) { const [l] = await db.select().from(schema.levels).where(and(eq(schema.levels.id, d.levelId), eq(schema.levels.schoolId, d.schoolId))); if (!l) throw badRequest('Niveau invalide.'); }
  const scope = d.levelId ? and(eq(schema.gradingRules.levelId, d.levelId)) : d.order ? and(eq(schema.gradingRules.order, d.order), sql`${schema.gradingRules.levelId} is null`) : sql`${schema.gradingRules.order} is null and ${schema.gradingRules.levelId} is null`;
  const [cur] = await db.select().from(schema.gradingRules).where(and(eq(schema.gradingRules.schoolId, d.schoolId), scope));
  const vals = { schoolId: d.schoolId, levelId: d.levelId ?? null, order: d.order ?? null, name: d.name, config: d.config };
  const [r] = cur ? await db.update(schema.gradingRules).set(vals).where(eq(schema.gradingRules.id, cur.id)).returning() : await db.insert(schema.gradingRules).values(vals).returning();
  await audit(req, 'grading_rule.save', { entity: 'grading_rule', entityId: r.id, schoolId: d.schoolId, details: { levelId: d.levelId, order: d.order } });
  res.json({ rule: r });
}));
pedagogyRouter.delete('/grading-rules/:id', requirePerm('structure.manage'), ah(async (req, res) => {
  const [r] = await db.select().from(schema.gradingRules).where(eq(schema.gradingRules.id, req.params.id));
  if (!r) throw notFound(); assertSchool(req.user!, r.schoolId);
  await db.delete(schema.gradingRules).where(eq(schema.gradingRules.id, r.id));
  await audit(req, 'grading_rule.delete', { entity: 'grading_rule', entityId: r.id, schoolId: r.schoolId });
  res.json({ ok: true });
}));

/* ─── Calendrier scolaire ─── */
const evBody = z.object({
  title: z.string().trim().min(2).max(160), kind: z.enum(['COURS', 'EXAMEN', 'REUNION', 'VACANCES', 'FERIE', 'EVENEMENT']).default('EVENEMENT'),
  description: z.string().trim().max(1000).optional().nullable(), startsAt: z.string().datetime(), endsAt: z.string().datetime().optional().nullable(), classId: uuid.optional().nullable(),
}).refine((v) => !v.endsAt || v.endsAt >= v.startsAt, { message: 'la fin précède le début' });
pedagogyRouter.get('/calendar', ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid.optional(), from: z.string().datetime().optional(), to: z.string().datetime().optional() }), req.query);
  const u = req.user!; let schoolIds: string[];
  let classScope: string[] | null = null; // un parent ne voit que les événements généraux et ceux des classes de ses enfants
  if (u.role === 'PARENT') {
    const p = await parentOf(u);
    const kids = await db.select({ schoolId: schema.students.schoolId, classId: schema.enrollments.classId }).from(schema.parentStudents)
      .innerJoin(schema.students, eq(schema.students.id, schema.parentStudents.studentId))
      .leftJoin(schema.enrollments, and(eq(schema.enrollments.studentId, schema.students.id), inArray(schema.enrollments.status, ['ACTIVE', 'REDOUBLEMENT']))).where(eq(schema.parentStudents.parentId, p.id));
    schoolIds = [...new Set(kids.map((k) => k.schoolId).filter(Boolean) as string[])];
    classScope = kids.map((k) => k.classId).filter(Boolean) as string[];
    if (q.schoolId) schoolIds = schoolIds.filter((s) => s === q.schoolId);
  } else {
    if (q.schoolId) { assertSchool(u, q.schoolId); schoolIds = [q.schoolId]; }
    else if (u.schoolIds === null) schoolIds = (await db.select({ id: schema.schools.id }).from(schema.schools)).map((s) => s.id);
    else schoolIds = u.schoolIds;
  }
  if (!schoolIds.length) return res.json({ events: [] });
  const conds = [inArray(schema.calendarEvents.schoolId, schoolIds)];
  if (q.from) conds.push(gte(schema.calendarEvents.startsAt, new Date(q.from)));
  if (q.to) conds.push(lte(schema.calendarEvents.startsAt, new Date(q.to)));
  if (classScope) conds.push(classScope.length ? or(sql`${schema.calendarEvents.classId} is null`, inArray(schema.calendarEvents.classId, classScope))! : sql`${schema.calendarEvents.classId} is null`);
  res.json({ events: await db.select().from(schema.calendarEvents).where(and(...conds)).orderBy(asc(schema.calendarEvents.startsAt)).limit(300) });
}));
pedagogyRouter.post('/calendar', requirePerm('calendar.manage'), ah(async (req, res) => {
  const d = parse(evBody.and(z.object({ schoolId: uuid })), req.body); assertSchool(req.user!, d.schoolId);
  if (d.classId) { const [c] = await db.select().from(schema.classes).where(and(eq(schema.classes.id, d.classId), eq(schema.classes.schoolId, d.schoolId))); if (!c) throw badRequest('Classe invalide.'); }
  const [e] = await db.insert(schema.calendarEvents).values({ ...d, startsAt: new Date(d.startsAt), endsAt: d.endsAt ? new Date(d.endsAt) : null, createdBy: req.user!.id }).returning();
  await audit(req, 'calendar.create', { entity: 'calendar_event', entityId: e.id, schoolId: d.schoolId });
  res.status(201).json({ event: e });
}));
pedagogyRouter.delete('/calendar/:id', requirePerm('calendar.manage'), ah(async (req, res) => {
  const [e] = await db.select().from(schema.calendarEvents).where(eq(schema.calendarEvents.id, req.params.id));
  if (!e) throw notFound(); if (!canAccessSchool(req.user!, e.schoolId)) throw forbidden();
  await db.delete(schema.calendarEvents).where(eq(schema.calendarEvents.id, e.id));
  await audit(req, 'calendar.delete', { entity: 'calendar_event', entityId: e.id, schoolId: e.schoolId });
  res.json({ ok: true });
}));
