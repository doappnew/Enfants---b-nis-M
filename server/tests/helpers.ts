import request from 'supertest';
import bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { createApp } from '../src/app.js';
import { db, pool, schema } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate.js';
import { signToken } from '../src/middleware/auth.js';
import { seedDefaultLevels } from '../src/lib/structure.js';

export const app = createApp();
export const api = () => request(app);
export const PW = 'Motdepasse123';

export async function resetDb() {
  await runMigrations();
  await db.execute(sql`truncate table ${sql.raw(
    ['audit_logs', 'notifications', 'documents', 'applications', 'enrollments', 'student_accounts', 'parent_student_relationships',
      'students', 'parents', 'teachers', 'classes', 'school_years', 'levels', 'user_permissions', 'user_schools', 'sessions',
      'password_reset_tokens', 'users', 'schools', 'announcements', 'media', 'school_periods', 'grading_rules', 'calendar_events', 'observations', 'report_cards', 'grades', 'assessments', 'class_subjects', 'subjects', 'attendance', 'counters'].join(', '))} restart identity cascade`);
  await seedPermissions();
}
export async function seedPermissions() {
  const { PERMISSIONS } = await import('../src/lib/permissions.js');
  await db.insert(schema.permissions).values(Object.entries(PERMISSIONS).map(([code, label]) => ({ code, label }))).onConflictDoNothing();
}
export const closeDb = () => pool.end();

export async function makeSchool(code: string, name = `École ${code}`) {
  const [s] = await db.insert(schema.schools).values({ code, name }).returning();
  await seedDefaultLevels(s.id);
  const [y] = await db.insert(schema.schoolYears).values({ schoolId: s.id, label: '2026-2027', startDate: '2026-09-01', endDate: '2027-07-15', current: true }).returning();
  return { school: s, year: y };
}
export async function makeUser(role: typeof schema.users.$inferInsert['role'], email: string, schoolId: string | null) {
  const [u] = await db.insert(schema.users).values({ email, passwordHash: await bcrypt.hash(PW, 4), firstName: 'Test', lastName: role, role, schoolId }).returning();
  if (role === 'PARENT') await db.insert(schema.parents).values({ userId: u.id });
  return u;
}
/** Retourne un agent supertest authentifié (cookie conservé). */
export async function login(email: string) {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/login').send({ email, password: PW });
  if (r.status !== 200) throw new Error(`login ${email} → ${r.status} ${JSON.stringify(r.body)}`);
  return agent;
}
export async function makeClass(schoolId: string, yearId: string, levelCode: string, name: string, capacity = 30) {
  const [lvl] = await db.select().from(schema.levels).where(sql`${schema.levels.schoolId} = ${schoolId} and ${schema.levels.code} = ${levelCode}`);
  const [c] = await db.insert(schema.classes).values({ schoolId, schoolYearId: yearId, levelId: lvl.id, name, capacity }).returning();
  return { cls: c, level: lvl };
}

export async function makeTeacher(email: string, schoolId: string) {
  const u = await makeUser('ENSEIGNANT', email, schoolId);
  const [t] = await db.insert(schema.teachers).values({ userId: u.id, schoolId }).returning();
  return { user: u, teacher: t };
}
/** Élève déjà inscrit dans une classe, rattaché à un parent (par e-mail). */
export async function makeEnrolledStudent(opts: { schoolId: string; yearId: string; classId: string; parentEmail: string; firstName: string }) {
  const [p] = await db.select({ id: schema.parents.id }).from(schema.parents).innerJoin(schema.users, sql`${schema.users.id} = ${schema.parents.userId}`).where(sql`${schema.users.email} = ${opts.parentEmail}`);
  const [s] = await db.insert(schema.students).values({ schoolId: opts.schoolId, firstName: opts.firstName, lastName: 'Eleve', birthDate: '2015-05-05', status: 'ACTIF', matricule: `M-${opts.firstName}` }).returning();
  await db.insert(schema.parentStudents).values({ parentId: p.id, studentId: s.id });
  const [e] = await db.insert(schema.enrollments).values({ schoolId: opts.schoolId, studentId: s.id, schoolYearId: opts.yearId, classId: opts.classId }).returning();
  return { student: s, enrollment: e };
}

/** Un visiteur connecté (parent), sans passer par la route de connexion (limitée) : rien n'est lisible sans connexion. */
export async function viewer() {
  const email = `viewer-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const u = await makeUser('PARENT', email, null);
  const [sess] = await db.insert(schema.sessions).values({ userId: u.id, expiresAt: new Date(Date.now() + 3600_000) }).returning();
  const token = signToken(u.id, sess.id);
  return { get: (path: string) => request(app).get(path).set('Authorization', `Bearer ${token}`) };
}
