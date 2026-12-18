import { Router } from 'express';
import { z } from 'zod';
import { and, asc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, conflict, forbidden, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { requirePerm } from '../middleware/auth.js';
import { assertClassAccess, isPeriodLocked, loadClass, parentUserIdsOfStudents, teacherOf } from '../lib/access.js';

export const teachingRouter = Router();
const uuid = z.string().uuid();
const ACTIVE = ['ACTIVE', 'REDOUBLEMENT'] as const;

/** Classes et matières accessibles : celles de l'enseignant, ou toutes celles des établissements du personnel autorisé. */
teachingRouter.get('/my-classes', ah(async (req, res) => {
  const u = req.user!;
  const base = db.select({
    classId: schema.classes.id, yearId: schema.classes.schoolYearId, className: schema.classes.name, levelName: schema.levels.name, year: schema.schoolYears.label, current: schema.schoolYears.current,
    mainTeacherId: schema.classes.mainTeacherId, schoolId: schema.classes.schoolId,
    classSubjectId: schema.classSubjects.id, subjectName: schema.subjects.name, coefficient: schema.classSubjects.coefficient, teacherId: schema.classSubjects.teacherId,
  }).from(schema.classes)
    .innerJoin(schema.levels, eq(schema.levels.id, schema.classes.levelId))
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.classes.schoolYearId))
    .leftJoin(schema.classSubjects, eq(schema.classSubjects.classId, schema.classes.id))
    .leftJoin(schema.subjects, eq(schema.subjects.id, schema.classSubjects.subjectId));
  let rows; let teacherId: string | null = null;
  if (u.role === 'ENSEIGNANT') {
    const t = await teacherOf(u.id); if (!t) return res.json({ classes: [] });
    teacherId = t.id;
    rows = await base.where(and(eq(schema.classes.archived, false), eq(schema.schoolYears.archived, false), or(eq(schema.classes.mainTeacherId, t.id), eq(schema.classSubjects.teacherId, t.id))));
  } else {
    if (!u.perms.has('grades.write') && !u.perms.has('attendance.write') && !u.perms.has('grades.validate')) throw forbidden();
    const ids = u.schoolIds;
    rows = await base.where(and(eq(schema.classes.archived, false), eq(schema.schoolYears.current, true), ids === null ? sql`true` : ids.length ? inArray(schema.classes.schoolId, ids) : sql`false`));
  }
  const map = new Map<string, { classId: string; yearId: string; schoolId: string; className: string; levelName: string; year: string; isMain: boolean; subjects: { classSubjectId: string; name: string; coefficient: number; mine: boolean }[] }>();
  for (const r of rows) {
    const c = map.get(r.classId) ?? { classId: r.classId, yearId: r.yearId, schoolId: r.schoolId, className: r.className, levelName: r.levelName, year: r.year, isMain: !!teacherId && r.mainTeacherId === teacherId, subjects: [] };
    if (r.classSubjectId && (!teacherId || r.teacherId === teacherId)) c.subjects.push({ classSubjectId: r.classSubjectId, name: r.subjectName!, coefficient: Number(r.coefficient), mine: r.teacherId === teacherId });
    map.set(r.classId, c);
  }
  res.json({ classes: [...map.values()].sort((a, b) => a.className.localeCompare(b.className)) });
}));

teachingRouter.get('/classes/:classId/roster', ah(async (req, res) => {
  const cls = await loadClass(req.params.classId); await assertClassAccess(req.user!, cls);
  const rows = await db.select({ enrollmentId: schema.enrollments.id, studentId: schema.students.id, matricule: schema.students.matricule, firstName: schema.students.firstName, lastName: schema.students.lastName, status: schema.enrollments.status })
    .from(schema.enrollments).innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .where(and(eq(schema.enrollments.classId, cls.id), inArray(schema.enrollments.status, [...ACTIVE]))).orderBy(asc(schema.students.lastName), asc(schema.students.firstName));
  res.json({ students: rows });
}));

/* ─── Évaluations ─── */
const kinds = ['INTERROGATION', 'DEVOIR', 'COMPOSITION', 'EXAMEN'] as const;
async function loadClassSubject(id: string) {
  const [cs] = await db.select().from(schema.classSubjects).where(eq(schema.classSubjects.id, id));
  if (!cs) throw notFound('Matière de classe introuvable.');
  return { cs, cls: await loadClass(cs.classId) };
}
async function assertPeriodExists(cls: Awaited<ReturnType<typeof loadClass>>, period: string) {
  const [p] = await db.select().from(schema.schoolPeriods).where(and(eq(schema.schoolPeriods.schoolYearId, cls.schoolYearId), eq(schema.schoolPeriods.code, period)));
  if (!p) throw badRequest("Cette période n'existe pas pour l'année scolaire de la classe.");
}
teachingRouter.get('/assessments', requirePerm('grades.write'), ah(async (req, res) => {
  const q = parse(z.object({ classSubjectId: uuid, period: z.string().max(20).optional() }), req.query);
  const { cls } = await loadClassSubject(q.classSubjectId); await assertClassAccess(req.user!, cls, { classSubjectId: q.classSubjectId });
  const conds = [eq(schema.assessments.classSubjectId, q.classSubjectId)]; if (q.period) conds.push(eq(schema.assessments.period, q.period));
  const rows = await db.select().from(schema.assessments).where(and(...conds)).orderBy(asc(schema.assessments.date), asc(schema.assessments.title));
  res.json({ assessments: rows.map((a) => ({ ...a, maxScore: Number(a.maxScore), weight: Number(a.weight) })) });
}));
teachingRouter.post('/assessments', requirePerm('grades.write'), ah(async (req, res) => {
  const d = parse(z.object({ classSubjectId: uuid, period: z.string().trim().toUpperCase().max(20), title: z.string().trim().min(1).max(120), kind: z.enum(kinds), maxScore: z.number().min(1).max(1000).default(20), weight: z.number().min(0.1).max(10).default(1), date: z.string().date().optional() }), req.body);
  const { cls } = await loadClassSubject(d.classSubjectId); await assertClassAccess(req.user!, cls, { classSubjectId: d.classSubjectId });
  await assertPeriodExists(cls, d.period);
  if (await isPeriodLocked(cls.id, d.period)) throw conflict('Les bulletins de cette période sont validés : les notes sont verrouillées.');
  const [a] = await db.insert(schema.assessments).values({ ...d, maxScore: String(d.maxScore), weight: String(d.weight) }).returning();
  await audit(req, 'assessment.create', { entity: 'assessment', entityId: a.id, schoolId: cls.schoolId });
  res.status(201).json({ assessment: a });
}));
async function loadAssessment(id: string, user: Express.Request['user']) {
  const [a] = await db.select().from(schema.assessments).where(eq(schema.assessments.id, id));
  if (!a) throw notFound('Évaluation introuvable.');
  const { cls } = await loadClassSubject(a.classSubjectId); await assertClassAccess(user!, cls, { classSubjectId: a.classSubjectId });
  return { a, cls };
}
teachingRouter.delete('/assessments/:id', requirePerm('grades.write'), ah(async (req, res) => {
  const { a, cls } = await loadAssessment(req.params.id, req.user);
  if (await isPeriodLocked(cls.id, a.period)) throw conflict('Période verrouillée.');
  await db.delete(schema.assessments).where(eq(schema.assessments.id, a.id));
  await audit(req, 'assessment.delete', { entity: 'assessment', entityId: a.id, schoolId: cls.schoolId });
  res.json({ ok: true });
}));

/* ─── Notes ─── */
teachingRouter.get('/assessments/:id/grades', requirePerm('grades.write'), ah(async (req, res) => {
  const { a, cls } = await loadAssessment(req.params.id, req.user);
  const rows = await db.select({ enrollmentId: schema.enrollments.id, firstName: schema.students.firstName, lastName: schema.students.lastName, matricule: schema.students.matricule, score: schema.grades.score, comment: schema.grades.comment })
    .from(schema.enrollments).innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .leftJoin(schema.grades, and(eq(schema.grades.enrollmentId, schema.enrollments.id), eq(schema.grades.assessmentId, a.id)))
    .where(and(eq(schema.enrollments.classId, cls.id), inArray(schema.enrollments.status, [...ACTIVE]))).orderBy(asc(schema.students.lastName), asc(schema.students.firstName));
  res.json({ assessment: { ...a, maxScore: Number(a.maxScore), weight: Number(a.weight) }, locked: await isPeriodLocked(cls.id, a.period), grades: rows.map((r) => ({ ...r, score: r.score === null ? null : Number(r.score) })) });
}));
teachingRouter.put('/assessments/:id/grades', requirePerm('grades.write'), ah(async (req, res) => {
  const { a, cls } = await loadAssessment(req.params.id, req.user);
  if (await isPeriodLocked(cls.id, a.period)) throw conflict('Les bulletins de cette période sont validés : les notes sont verrouillées. Demandez la réouverture à la direction.');
  const d = parse(z.object({ grades: z.array(z.object({ enrollmentId: uuid, score: z.number().min(0).nullable(), comment: z.string().trim().max(200).optional().nullable() })).min(1).max(300) }), req.body);
  const max = Number(a.maxScore);
  const bad = d.grades.find((g) => g.score !== null && g.score > max);
  if (bad) throw badRequest(`Une note dépasse le maximum de ${max}.`);
  const ids = d.grades.map((g) => g.enrollmentId);
  const valid = await db.select({ id: schema.enrollments.id }).from(schema.enrollments).where(and(inArray(schema.enrollments.id, ids), eq(schema.enrollments.classId, cls.id), inArray(schema.enrollments.status, [...ACTIVE])));
  if (valid.length !== new Set(ids).size) throw badRequest("Un élève ne fait pas partie de cette classe.");
  await db.transaction(async (tx) => {
    for (const g of d.grades) {
      await tx.insert(schema.grades).values({ assessmentId: a.id, enrollmentId: g.enrollmentId, score: g.score === null ? null : String(g.score), comment: g.comment ?? null })
        .onConflictDoUpdate({ target: [schema.grades.assessmentId, schema.grades.enrollmentId], set: { score: g.score === null ? null : String(g.score), comment: g.comment ?? null } });
    }
  });
  await audit(req, 'grades.save', { entity: 'assessment', entityId: a.id, schoolId: cls.schoolId, details: { count: d.grades.length } });
  res.json({ ok: true, saved: d.grades.length });
}));

/* ─── Présences ─── */
const statuses = ['PRESENT', 'ABSENT', 'RETARD', 'ABSENCE_JUSTIFIEE'] as const;
teachingRouter.get('/attendance', requirePerm('attendance.write'), ah(async (req, res) => {
  const q = parse(z.object({ classId: uuid, date: z.string().date() }), req.query);
  const cls = await loadClass(q.classId); await assertClassAccess(req.user!, cls);
  const rows = await db.select({ enrollmentId: schema.enrollments.id, firstName: schema.students.firstName, lastName: schema.students.lastName, status: schema.attendance.status, note: schema.attendance.note })
    .from(schema.enrollments).innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .leftJoin(schema.attendance, and(eq(schema.attendance.enrollmentId, schema.enrollments.id), eq(schema.attendance.date, q.date)))
    .where(and(eq(schema.enrollments.classId, cls.id), inArray(schema.enrollments.status, [...ACTIVE]))).orderBy(asc(schema.students.lastName), asc(schema.students.firstName));
  res.json({ records: rows });
}));
teachingRouter.put('/attendance', requirePerm('attendance.write'), ah(async (req, res) => {
  const d = parse(z.object({ classId: uuid, date: z.string().date(), records: z.array(z.object({ enrollmentId: uuid, status: z.enum(statuses), note: z.string().trim().max(200).optional().nullable() })).min(1).max(300) }), req.body);
  const today = new Date().toISOString().slice(0, 10);
  if (d.date > today) throw badRequest('Impossible de saisir des présences à une date future.');
  const cls = await loadClass(d.classId); await assertClassAccess(req.user!, cls);
  const ids = d.records.map((r) => r.enrollmentId);
  const enr = await db.select({ id: schema.enrollments.id, studentId: schema.enrollments.studentId }).from(schema.enrollments).where(and(inArray(schema.enrollments.id, ids), eq(schema.enrollments.classId, cls.id), inArray(schema.enrollments.status, [...ACTIVE])));
  if (enr.length !== new Set(ids).size) throw badRequest("Un élève ne fait pas partie de cette classe.");
  const before = new Map((await db.select().from(schema.attendance).where(and(eq(schema.attendance.date, d.date), inArray(schema.attendance.enrollmentId, ids)))).map((r) => [r.enrollmentId, r.status]));
  await db.transaction(async (tx) => {
    for (const r of d.records) {
      await tx.insert(schema.attendance).values({ schoolId: cls.schoolId, enrollmentId: r.enrollmentId, date: d.date, status: r.status, note: r.note ?? null, recordedBy: req.user!.id })
        .onConflictDoUpdate({ target: [schema.attendance.enrollmentId, schema.attendance.date], set: { status: r.status, note: r.note ?? null, recordedBy: req.user!.id } });
    }
  });
  // Notification aux parents uniquement pour une absence ou un retard nouvellement signalé.
  const changed = d.records.filter((r) => ['ABSENT', 'RETARD'].includes(r.status) && before.get(r.enrollmentId) !== r.status);
  const stuByEnr = new Map(enr.map((e) => [e.id, e.studentId]));
  const parents = await parentUserIdsOfStudents(changed.map((c) => stuByEnr.get(c.enrollmentId)!));
  const names = new Map((await db.select({ id: schema.students.id, n: schema.students.firstName }).from(schema.students).where(inArray(schema.students.id, [...stuByEnr.values()]))).map((s) => [s.id, s.n]));
  const notifs = changed.flatMap((c) => (parents.get(stuByEnr.get(c.enrollmentId)!) ?? []).map((userId) => ({
    userId, type: 'attendance', title: c.status === 'ABSENT' ? 'Absence signalée' : 'Retard signalé',
    body: `${names.get(stuByEnr.get(c.enrollmentId)!)} — ${new Date(d.date).toLocaleDateString('fr-FR')}`, link: '/parent',
  })));
  if (notifs.length) await db.insert(schema.notifications).values(notifs);
  await audit(req, 'attendance.save', { entity: 'class', entityId: cls.id, schoolId: cls.schoolId, details: { date: d.date, count: d.records.length } });
  res.json({ ok: true, saved: d.records.length, notified: notifs.length });
}));
/** Statistiques de présence par classe et par période. */
teachingRouter.get('/attendance/stats', requirePerm('attendance.write'), ah(async (req, res) => {
  const q = parse(z.object({ classId: uuid, from: z.string().date(), to: z.string().date() }), req.query);
  const cls = await loadClass(q.classId); await assertClassAccess(req.user!, cls);
  const rows = await db.select({ enrollmentId: schema.enrollments.id, firstName: schema.students.firstName, lastName: schema.students.lastName, status: schema.attendance.status, n: sql<number>`count(${schema.attendance.id})::int` })
    .from(schema.enrollments).innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .leftJoin(schema.attendance, and(eq(schema.attendance.enrollmentId, schema.enrollments.id), gte(schema.attendance.date, q.from), lte(schema.attendance.date, q.to)))
    .where(and(eq(schema.enrollments.classId, cls.id), inArray(schema.enrollments.status, [...ACTIVE]))).groupBy(schema.enrollments.id, schema.students.id, schema.attendance.status);
  const per = new Map<string, { enrollmentId: string; name: string; PRESENT: number; ABSENT: number; RETARD: number; ABSENCE_JUSTIFIEE: number }>();
  const totals = { PRESENT: 0, ABSENT: 0, RETARD: 0, ABSENCE_JUSTIFIEE: 0 };
  for (const r of rows) {
    const e = per.get(r.enrollmentId) ?? { enrollmentId: r.enrollmentId, name: `${r.lastName} ${r.firstName}`, PRESENT: 0, ABSENT: 0, RETARD: 0, ABSENCE_JUSTIFIEE: 0 };
    if (r.status) { e[r.status] += r.n; totals[r.status] += r.n; }
    per.set(r.enrollmentId, e);
  }
  const all = Object.values(totals).reduce((a, b) => a + b, 0);
  res.json({ students: [...per.values()], totals, attendanceRate: all ? Math.round((totals.PRESENT / all) * 1000) / 10 : null });
}));

/* ─── Observations ─── */
teachingRouter.post('/observations', requirePerm('observations.write'), ah(async (req, res) => {
  const d = parse(z.object({ enrollmentId: uuid, text: z.string().trim().min(2).max(1000), visibleToParent: z.boolean().default(true) }), req.body);
  const [en] = await db.select().from(schema.enrollments).where(eq(schema.enrollments.id, d.enrollmentId));
  if (!en) throw notFound('Élève introuvable.');
  const cls = await loadClass(en.classId); await assertClassAccess(req.user!, cls);
  const [o] = await db.insert(schema.observations).values({ ...d, authorId: req.user!.id }).returning();
  if (d.visibleToParent) {
    const parents = await parentUserIdsOfStudents([en.studentId]);
    const n = (parents.get(en.studentId) ?? []).map((userId) => ({ userId, type: 'observation', title: 'Nouvelle observation', body: 'Un enseignant a ajouté une observation.', link: '/parent' }));
    if (n.length) await db.insert(schema.notifications).values(n);
  }
  await audit(req, 'observation.create', { entity: 'observation', entityId: o.id, schoolId: cls.schoolId });
  res.status(201).json({ observation: o });
}));
teachingRouter.get('/observations', requirePerm('observations.write'), ah(async (req, res) => {
  const { enrollmentId } = parse(z.object({ enrollmentId: uuid }), req.query);
  const [en] = await db.select().from(schema.enrollments).where(eq(schema.enrollments.id, enrollmentId));
  if (!en) throw notFound(); const cls = await loadClass(en.classId); await assertClassAccess(req.user!, cls);
  res.json({ observations: await db.select({ id: schema.observations.id, text: schema.observations.text, visibleToParent: schema.observations.visibleToParent, createdAt: schema.observations.createdAt, author: sql<string>`(select u.first_name || ' ' || u.last_name from users u where u.id = observations.author_id)` }).from(schema.observations).where(eq(schema.observations.enrollmentId, enrollmentId)).orderBy(sql`${schema.observations.createdAt} desc`) });
}));
