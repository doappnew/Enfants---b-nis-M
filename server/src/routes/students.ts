import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, forbidden, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, canAccessSchool, requirePerm, type AuthUser } from '../middleware/auth.js';

export const studentsRouter = Router();
const uuid = z.string().uuid();

/** Retourne le profil parent de l'utilisateur ou refuse. */
export async function parentOf(user: AuthUser) {
  if (user.role !== 'PARENT') throw forbidden('Réservé aux parents.');
  const [p] = await db.select().from(schema.parents).where(eq(schema.parents.userId, user.id));
  if (!p) throw forbidden();
  return p;
}
/** Un parent n'accède qu'aux enfants auxquels il est officiellement rattaché. */
export async function assertParentOfStudent(user: AuthUser, studentId: string) {
  const p = await parentOf(user);
  const [rel] = await db.select().from(schema.parentStudents)
    .where(and(eq(schema.parentStudents.parentId, p.id), eq(schema.parentStudents.studentId, studentId)));
  if (!rel) throw notFound('Enfant introuvable.'); // 404 volontaire : ne pas révéler l'existence du dossier
  return { parent: p, rel };
}

const childBody = z.object({
  firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80),
  birthDate: z.string().date(), birthPlace: z.string().trim().max(120).optional(),
  gender: z.enum(['M', 'F']).optional(), relationship: z.string().trim().max(30).optional(),
  photoConsent: z.boolean().optional(), mediaConsent: z.boolean().optional(),
});

/* ─── Espace parent : mes enfants ─── */
studentsRouter.get('/mine', ah(async (req, res) => {
  const p = await parentOf(req.user!);
  const rows = await db.select({
    id: schema.students.id, matricule: schema.students.matricule, firstName: schema.students.firstName,
    lastName: schema.students.lastName, birthDate: schema.students.birthDate, status: schema.students.status,
    schoolId: schema.students.schoolId, photoUrl: sql<string | null>`case when ${schema.students.photoConsent} then ${schema.students.photoUrl} else null end`,
    relationship: schema.parentStudents.relationship,
    schoolName: schema.schools.name,
    className: sql<string | null>`(select c.name from enrollments e join classes c on c.id = e.class_id where e.student_id = ${schema.students.id} and e.status in ('ACTIVE','REDOUBLEMENT') order by e.created_at desc limit 1)`,
  }).from(schema.parentStudents)
    .innerJoin(schema.students, eq(schema.students.id, schema.parentStudents.studentId))
    .leftJoin(schema.schools, eq(schema.schools.id, schema.students.schoolId))
    .where(eq(schema.parentStudents.parentId, p.id)).orderBy(schema.students.firstName);
  res.json({ children: rows });
}));

studentsRouter.post('/mine', ah(async (req, res) => {
  const p = await parentOf(req.user!);
  const d = parse(childBody, req.body);
  const { relationship, ...child } = d;
  const s = await db.transaction(async (tx) => {
    const [s] = await tx.insert(schema.students).values({ ...child, createdByUserId: req.user!.id }).returning();
    await tx.insert(schema.parentStudents).values({ parentId: p.id, studentId: s.id, relationship: relationship ?? 'PARENT' });
    return s;
  });
  await audit(req, 'student.create_by_parent', { entity: 'student', entityId: s.id, schoolId: null });
  res.status(201).json({ child: s });
}));

studentsRouter.patch('/mine/:id', ah(async (req, res) => {
  await assertParentOfStudent(req.user!, req.params.id);
  const [cur] = await db.select().from(schema.students).where(eq(schema.students.id, req.params.id));
  // Les données officielles (identité) ne sont modifiables par le parent qu'avant l'admission.
  const d = parse(childBody.partial().omit({ relationship: true }), req.body);
  const consentOnly = Object.keys(d).every((k) => ['photoConsent', 'mediaConsent'].includes(k));
  if (cur.status !== 'PROSPECT' && !consentOnly) throw forbidden("L'identité d'un élève inscrit ne peut être modifiée que par l'administration.");
  const [s] = await db.update(schema.students).set({ ...d, updatedAt: new Date() }).where(eq(schema.students.id, req.params.id)).returning();
  await audit(req, 'student.update_by_parent', { entity: 'student', entityId: s.id, schoolId: s.schoolId, details: { fields: Object.keys(d) } });
  res.json({ child: s });
}));

/* ─── Administration : liste et fiche élève ─── */
studentsRouter.get('/', requirePerm('students.read'), ah(async (req, res) => {
  const q = parse(z.object({
    schoolId: uuid.optional(), classId: uuid.optional(), order: z.enum(['MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL']).optional(), status: z.string().optional(), search: z.string().trim().max(80).optional(),
    page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25),
  }), req.query);
  const ids = req.user!.schoolIds;
  const conds = [];
  if (q.schoolId) { assertSchool(req.user!, q.schoolId); conds.push(eq(schema.students.schoolId, q.schoolId)); }
  else if (ids !== null) conds.push(ids.length ? inArray(schema.students.schoolId, ids) : sql`false`);
  else conds.push(sql`${schema.students.schoolId} is not null`);
  if (q.status) conds.push(eq(schema.students.status, q.status as never));
  if (q.classId) conds.push(sql`exists (select 1 from enrollments e where e.student_id = students.id and e.class_id = ${q.classId} and e.status in ('ACTIVE','REDOUBLEMENT'))`);
  if (q.order) conds.push(sql`exists (select 1 from enrollments e join classes c on c.id = e.class_id join levels l on l.id = c.level_id where e.student_id = students.id and e.status in ('ACTIVE','REDOUBLEMENT') and l."order" = ${q.order})`);
  if (q.search) {
    const s = `%${q.search.replace(/[%_]/g, '')}%`;
    conds.push(or(ilike(schema.students.firstName, s), ilike(schema.students.lastName, s), ilike(schema.students.matricule, s))!);
  }
  const where = conds.length ? and(...conds) : undefined;
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(schema.students).where(where);
  const rows = await db.select({
    id: schema.students.id, matricule: schema.students.matricule, firstName: schema.students.firstName,
    lastName: schema.students.lastName, birthDate: schema.students.birthDate, status: schema.students.status,
    schoolId: schema.students.schoolId,
    className: sql<string | null>`(select c.name from enrollments e join classes c on c.id = e.class_id where e.student_id = students.id and e.status in ('ACTIVE','REDOUBLEMENT') order by e.created_at desc limit 1)`,
  }).from(schema.students).where(where).orderBy(schema.students.lastName, schema.students.firstName)
    .limit(q.pageSize).offset((q.page - 1) * q.pageSize);
  res.json({ students: rows, total, page: q.page, pageSize: q.pageSize });
}));

studentsRouter.get('/:id', requirePerm('students.read'), ah(async (req, res) => {
  const [s] = await db.select().from(schema.students).where(eq(schema.students.id, req.params.id));
  if (!s || !canAccessSchool(req.user!, s.schoolId)) throw notFound('Élève introuvable.');
  const parents = await db.select({
    id: schema.parents.id, firstName: schema.users.firstName, lastName: schema.users.lastName, email: schema.users.email,
    phone: schema.users.phone, relationship: schema.parentStudents.relationship,
  }).from(schema.parentStudents)
    .innerJoin(schema.parents, eq(schema.parents.id, schema.parentStudents.parentId))
    .innerJoin(schema.users, eq(schema.users.id, schema.parents.userId))
    .where(eq(schema.parentStudents.studentId, s.id));
  const enrollments = await db.select({
    id: schema.enrollments.id, status: schema.enrollments.status, className: schema.classes.name, year: schema.schoolYears.label,
  }).from(schema.enrollments)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.enrollments.classId))
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
    .where(eq(schema.enrollments.studentId, s.id)).orderBy(desc(schema.schoolYears.startDate));
  await audit(req, 'student.view', { entity: 'student', entityId: s.id, schoolId: s.schoolId });
  res.json({ student: s, parents, enrollments });
}));

/** Transfert, redoublement, archivage : on conserve l'historique, aucune suppression. */
studentsRouter.post('/:id/status', requirePerm('students.write'), ah(async (req, res) => {
  const d = parse(z.object({ status: z.enum(['ACTIF', 'TRANSFERE', 'ARCHIVE']), note: z.string().trim().max(300).optional() }), req.body);
  const [s] = await db.select().from(schema.students).where(eq(schema.students.id, req.params.id));
  if (!s || !canAccessSchool(req.user!, s.schoolId)) throw notFound('Élève introuvable.');
  await db.transaction(async (tx) => {
    await tx.update(schema.students).set({ status: d.status, updatedAt: new Date() }).where(eq(schema.students.id, s.id));
    if (d.status !== 'ACTIF') {
      await tx.update(schema.enrollments)
        .set({ status: d.status === 'TRANSFERE' ? 'TRANSFEREE' : 'ARCHIVEE', note: d.note })
        .where(and(eq(schema.enrollments.studentId, s.id), eq(schema.enrollments.status, 'ACTIVE')));
    }
  });
  await audit(req, 'student.status', { entity: 'student', entityId: s.id, schoolId: s.schoolId, details: d });
  res.json({ ok: true });
}));
