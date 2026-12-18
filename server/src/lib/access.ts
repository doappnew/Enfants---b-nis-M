import { inArray, and, eq, or } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { forbidden, notFound } from './errors.js';
import { canAccessSchool, type AuthUser } from '../middleware/auth.js';
import { mergeConfig, type GradingConfig } from './grading.js';

export type ClassRow = typeof schema.classes.$inferSelect;

export async function loadClass(id: string): Promise<ClassRow> {
  const [c] = await db.select().from(schema.classes).where(eq(schema.classes.id, id));
  if (!c) throw notFound('Classe introuvable.');
  return c;
}
export async function teacherOf(userId: string) {
  const [t] = await db.select().from(schema.teachers).where(eq(schema.teachers.userId, userId));
  return t ?? null;
}

/**
 * Droit d'intervenir sur une classe.
 * - Enseignant : seulement ses classes (professeur principal ou matière affectée), et pour une matière précise seulement la sienne.
 * - Autre personnel : accès à l'établissement + permission déjà contrôlée par la route.
 */
export async function assertClassAccess(user: AuthUser, cls: ClassRow, opts: { classSubjectId?: string; mainOnly?: boolean } = {}) {
  if (user.role !== 'ENSEIGNANT') {
    if (!canAccessSchool(user, cls.schoolId)) throw notFound('Classe introuvable.');
    return;
  }
  const t = await teacherOf(user.id);
  if (!t || t.schoolId !== cls.schoolId) throw notFound('Classe introuvable.');
  const isMain = cls.mainTeacherId === t.id;
  if (opts.mainOnly) { if (!isMain) throw forbidden('Réservé au professeur principal de la classe.'); return; }
  if (opts.classSubjectId) {
    const [cs] = await db.select().from(schema.classSubjects).where(and(eq(schema.classSubjects.id, opts.classSubjectId), eq(schema.classSubjects.classId, cls.id)));
    if (!cs || cs.teacherId !== t.id) throw forbidden("Vous n'enseignez pas cette matière dans cette classe.");
    return;
  }
  if (isMain) return;
  const [any] = await db.select({ id: schema.classSubjects.id }).from(schema.classSubjects).where(and(eq(schema.classSubjects.classId, cls.id), eq(schema.classSubjects.teacherId, t.id))).limit(1);
  if (!any) throw forbidden("Vous n'intervenez pas dans cette classe.");
}

export async function resolveRule(schoolId: string, levelId: string): Promise<GradingConfig> {
  const [lvl] = await db.select().from(schema.levels).where(eq(schema.levels.id, levelId));
  const rules = await db.select().from(schema.gradingRules).where(eq(schema.gradingRules.schoolId, schoolId));
  const byLevel = rules.find((r) => r.levelId === levelId);
  const byOrder = rules.find((r) => !r.levelId && r.order && r.order === lvl?.order);
  const dflt = rules.find((r) => !r.levelId && !r.order);
  return mergeConfig((byLevel ?? byOrder ?? dflt)?.config as Partial<GradingConfig> | undefined);
}

/** Une période dont les bulletins sont validés ou publiés est verrouillée : plus aucune note ne peut changer. */
export async function isPeriodLocked(classId: string, period: string) {
  const rows = await db.select({ s: schema.reportCards.status }).from(schema.reportCards)
    .innerJoin(schema.enrollments, eq(schema.enrollments.id, schema.reportCards.enrollmentId))
    .where(and(eq(schema.enrollments.classId, classId), eq(schema.reportCards.period, period), or(eq(schema.reportCards.status, 'VALIDE'), eq(schema.reportCards.status, 'PUBLIE'))));
  return rows.length > 0;
}

export async function parentUserIdsOfStudents(studentIds: string[]) {
  if (!studentIds.length) return new Map<string, string[]>();
  const rows = await db.select({ studentId: schema.parentStudents.studentId, userId: schema.parents.userId }).from(schema.parentStudents)
    .innerJoin(schema.parents, eq(schema.parents.id, schema.parentStudents.parentId))
    .where(inArray(schema.parentStudents.studentId, studentIds));
  const set = new Set(studentIds); const m = new Map<string, string[]>();
  for (const r of rows) if (set.has(r.studentId)) m.set(r.studentId, [...(m.get(r.studentId) ?? []), r.userId]);
  return m;
}
