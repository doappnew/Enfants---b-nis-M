import { and, eq, inArray } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { appreciationFor, ranks, round, studentResult, type GradingConfig } from './grading.js';
import { resolveRule } from './access.js';

export interface Snapshot {
  school: { name: string; address: string | null; phone: string | null; email: string | null };
  student: { name: string; matricule: string | null; birthDate: string; gender: string | null };
  className: string; levelName: string; year: string; periodCode: string; periodLabel: string;
  scale: number; passMark: number; decimals: number;
  subjects: { name: string; coefficient: number; average: number | null; points: number | null; classAverage: number | null; appreciation: string | null }[];
  average: number | null; rank: number | null; classSize: number; classAverage: number | null; classMin: number | null; classMax: number | null;
  appreciation: string | null; passed: boolean | null; totalCoefficients: number; totalPoints: number; rankEnabled: boolean;
}
export interface Computed { enrollmentId: string; studentId: string; snapshot: Snapshot }

/** Calcule les résultats de toute la classe pour une période (aucune écriture). */
export async function computeClass(classId: string, period: string): Promise<{ cfg: GradingConfig; results: Computed[] }> {
  const [cls] = await db.select().from(schema.classes).where(eq(schema.classes.id, classId));
  const [school] = await db.select().from(schema.schools).where(eq(schema.schools.id, cls.schoolId));
  const [level] = await db.select().from(schema.levels).where(eq(schema.levels.id, cls.levelId));
  const [year] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, cls.schoolYearId));
  const [per] = await db.select().from(schema.schoolPeriods).where(and(eq(schema.schoolPeriods.schoolYearId, cls.schoolYearId), eq(schema.schoolPeriods.code, period)));
  const cfg = await resolveRule(cls.schoolId, cls.levelId);

  const enr = await db.select({ id: schema.enrollments.id, studentId: schema.students.id, firstName: schema.students.firstName, lastName: schema.students.lastName, matricule: schema.students.matricule, birthDate: schema.students.birthDate, gender: schema.students.gender })
    .from(schema.enrollments).innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId))
    .where(and(eq(schema.enrollments.classId, classId), inArray(schema.enrollments.status, ['ACTIVE', 'REDOUBLEMENT']))).orderBy(schema.students.lastName, schema.students.firstName);
  const css = await db.select({ id: schema.classSubjects.id, subjectId: schema.subjects.id, name: schema.subjects.name, coef: schema.classSubjects.coefficient })
    .from(schema.classSubjects).innerJoin(schema.subjects, eq(schema.subjects.id, schema.classSubjects.subjectId)).where(eq(schema.classSubjects.classId, classId)).orderBy(schema.subjects.name);
  const asm = css.length ? await db.select().from(schema.assessments).where(and(inArray(schema.assessments.classSubjectId, css.map((c) => c.id)), eq(schema.assessments.period, period))) : [];
  const grd = asm.length && enr.length ? await db.select().from(schema.grades).where(and(inArray(schema.grades.assessmentId, asm.map((a) => a.id)), inArray(schema.grades.enrollmentId, enr.map((e) => e.id)))) : [];
  const gmap = new Map(grd.map((g) => [`${g.assessmentId}|${g.enrollmentId}`, g.score === null ? null : Number(g.score)]));

  const per_student = enr.map((e) => studentResult(css.map((c) => ({
    subjectId: c.subjectId, name: c.name, coefficient: Number(c.coef),
    grades: asm.filter((a) => a.classSubjectId === c.id).map((a) => ({ assessmentId: a.id, kind: a.kind, weight: Number(a.weight), max: Number(a.maxScore), score: gmap.get(`${a.id}|${e.id}`) ?? null })),
  })), cfg));
  const avgs = per_student.map((r) => r.average);
  const rk = ranks(avgs);
  const valid = avgs.filter((a): a is number => a !== null);
  const classAvg = valid.length ? round(valid.reduce((a, b) => a + b, 0) / valid.length, cfg.decimals) : null;
  const subjClassAvg = css.map((_, i) => { const v = per_student.map((r) => r.subjects[i].average).filter((a): a is number => a !== null); return v.length ? round(v.reduce((a, b) => a + b, 0) / v.length, cfg.decimals) : null; });

  const results = enr.map((e, i): Computed => ({
    enrollmentId: e.id, studentId: e.studentId,
    snapshot: {
      school: { name: school.name, address: [school.address, school.city].filter(Boolean).join(', ') || null, phone: school.phone, email: school.email },
      student: { name: `${e.lastName} ${e.firstName}`, matricule: e.matricule, birthDate: e.birthDate, gender: e.gender },
      className: cls.name, levelName: level.name, year: year.label, periodCode: period, periodLabel: per?.label ?? period,
      scale: cfg.scale, passMark: cfg.passMark, decimals: cfg.decimals, rankEnabled: cfg.rankEnabled,
      subjects: per_student[i].subjects.map((s, j) => ({ name: s.name, coefficient: s.coefficient, average: s.average, points: s.points, classAverage: subjClassAvg[j], appreciation: appreciationFor(s.average, cfg) })),
      average: per_student[i].average, rank: cfg.rankEnabled ? rk[i] : null, classSize: enr.length,
      classAverage: classAvg, classMin: valid.length ? Math.min(...valid) : null, classMax: valid.length ? Math.max(...valid) : null,
      appreciation: appreciationFor(per_student[i].average, cfg), passed: per_student[i].average === null ? null : per_student[i].average >= cfg.passMark,
      totalCoefficients: per_student[i].totalCoefficients, totalPoints: per_student[i].totalPoints,
    },
  }));
  return { cfg, results };
}
