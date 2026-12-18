import { Router } from 'express';
import { z } from 'zod';
import { and, asc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, notFound, parse, forbidden } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, canAccessSchool, requirePerm } from '../middleware/auth.js';

export const structureRouter = Router();
const uuid = z.string().uuid();
const schoolQuery = z.object({ schoolId: uuid });

/* ─── Années scolaires ─── */
structureRouter.get('/school-years', ah(async (req, res) => {
  const { schoolId } = parse(schoolQuery, req.query);
  assertSchool(req.user!, schoolId);
  const rows = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.schoolId, schoolId)).orderBy(asc(schema.schoolYears.startDate));
  res.json({ schoolYears: rows });
}));

structureRouter.post('/school-years', requirePerm('structure.manage'), ah(async (req, res) => {
  const d = parse(z.object({
    schoolId: uuid, label: z.string().trim().regex(/^\d{4}-\d{4}$/, 'format attendu : 2026-2027'),
    startDate: z.string().date(), endDate: z.string().date(), current: z.boolean().optional(),
  }).refine((v) => v.endDate > v.startDate, { message: 'la fin doit suivre le début' }), req.body);
  assertSchool(req.user!, d.schoolId);
  const year = await db.transaction(async (tx) => {
    if (d.current) await tx.update(schema.schoolYears).set({ current: false }).where(eq(schema.schoolYears.schoolId, d.schoolId));
    const [y] = await tx.insert(schema.schoolYears).values(d).returning();
    return y;
  });
  await audit(req, 'school_year.create', { entity: 'school_year', entityId: year.id, schoolId: d.schoolId });
  res.status(201).json({ schoolYear: year });
}));

structureRouter.post('/school-years/:id/set-current', requirePerm('structure.manage'), ah(async (req, res) => {
  const [y] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, req.params.id));
  if (!y) throw notFound();
  assertSchool(req.user!, y.schoolId);
  await db.transaction(async (tx) => {
    await tx.update(schema.schoolYears).set({ current: false }).where(eq(schema.schoolYears.schoolId, y.schoolId));
    await tx.update(schema.schoolYears).set({ current: true, archived: false }).where(eq(schema.schoolYears.id, y.id));
  });
  await audit(req, 'school_year.set_current', { entity: 'school_year', entityId: y.id, schoolId: y.schoolId });
  res.json({ ok: true });
}));

structureRouter.post('/school-years/:id/archive', requirePerm('structure.manage'), ah(async (req, res) => {
  const [y] = await db.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, req.params.id));
  if (!y) throw notFound();
  assertSchool(req.user!, y.schoolId);
  if (y.current) throw badRequest("Impossible d'archiver l'année en cours.");
  await db.update(schema.schoolYears).set({ archived: true }).where(eq(schema.schoolYears.id, y.id));
  await audit(req, 'school_year.archive', { entity: 'school_year', entityId: y.id, schoolId: y.schoolId });
  res.json({ ok: true });
}));

/* ─── Niveaux ─── */
const levelBody = z.object({
  order: z.enum(['MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL']),
  code: z.string().trim().toUpperCase().min(1).max(20), name: z.string().trim().min(1).max(100),
  position: z.number().int().min(0).max(999).optional(), active: z.boolean().optional(),
});
structureRouter.get('/levels', ah(async (req, res) => {
  const { schoolId } = parse(schoolQuery, req.query);
  // Lecture ouverte aux comptes connectés pour l'établissement ciblé : un parent doit pouvoir choisir un niveau.
  const rows = await db.select().from(schema.levels).where(eq(schema.levels.schoolId, schoolId)).orderBy(asc(schema.levels.position));
  res.json({ levels: rows });
}));
structureRouter.post('/levels', requirePerm('structure.manage'), ah(async (req, res) => {
  const d = parse(levelBody.extend({ schoolId: uuid }), req.body);
  assertSchool(req.user!, d.schoolId);
  const [l] = await db.insert(schema.levels).values(d).returning();
  await audit(req, 'level.create', { entity: 'level', entityId: l.id, schoolId: d.schoolId });
  res.status(201).json({ level: l });
}));
structureRouter.patch('/levels/:id', requirePerm('structure.manage'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.levels).where(eq(schema.levels.id, req.params.id));
  if (!cur) throw notFound();
  assertSchool(req.user!, cur.schoolId);
  const d = parse(levelBody.partial(), req.body);
  const [l] = await db.update(schema.levels).set(d).where(eq(schema.levels.id, cur.id)).returning();
  await audit(req, 'level.update', { entity: 'level', entityId: l.id, schoolId: l.schoolId, details: d });
  res.json({ level: l });
}));

/* ─── Classes ─── */
const classBody = z.object({
  levelId: uuid, name: z.string().trim().min(1).max(100), series: z.string().trim().max(100).optional().nullable(),
  capacity: z.number().int().min(1).max(200).optional(), mainTeacherId: uuid.optional().nullable(),
});
structureRouter.get('/classes', ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid, schoolYearId: uuid.optional(), includeArchived: z.string().optional(), order: z.enum(['MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL']).optional() }), req.query);
  const u = req.user!;
  // Le personnel voit ses établissements ; les parents voient seulement la liste publique (nom, niveau, effectifs masqués).
  const staff = canAccessSchool(u, q.schoolId);
  if (!staff && u.role !== 'PARENT') throw forbidden();
  const conds = [eq(schema.classes.schoolId, q.schoolId)];
  if (q.schoolYearId) conds.push(eq(schema.classes.schoolYearId, q.schoolYearId));
  if (q.includeArchived !== 'true') conds.push(eq(schema.classes.archived, false));
  if (q.order) conds.push(sql`exists (select 1 from levels l where l.id = classes.level_id and l."order" = ${q.order})`);
  const rows = await db.select({
    id: schema.classes.id, name: schema.classes.name, series: schema.classes.series, capacity: schema.classes.capacity,
    levelId: schema.classes.levelId, schoolYearId: schema.classes.schoolYearId, archived: schema.classes.archived,
    mainTeacherId: schema.classes.mainTeacherId,
    order: sql<string>`(select l."order" from levels l where l.id = classes.level_id)`,
    headcount: sql<number>`(select count(*)::int from enrollments e where e.class_id = classes.id and e.status in ('ACTIVE','REDOUBLEMENT'))`,
  }).from(schema.classes).where(and(...conds))
    .orderBy(sql`(select l.position from levels l where l.id = classes.level_id)`, asc(schema.classes.name)); // ordre pédagogique : maternelle, primaire, secondaire, technique…
  res.json({ classes: staff ? rows : rows.map(({ headcount, mainTeacherId, ...r }) => r) });
}));
structureRouter.post('/classes', requirePerm('structure.manage'), ah(async (req, res) => {
  const d = parse(classBody.extend({ schoolId: uuid, schoolYearId: uuid }), req.body);
  assertSchool(req.user!, d.schoolId);
  const [lvl] = await db.select().from(schema.levels).where(and(eq(schema.levels.id, d.levelId), eq(schema.levels.schoolId, d.schoolId)));
  const [yr] = await db.select().from(schema.schoolYears).where(and(eq(schema.schoolYears.id, d.schoolYearId), eq(schema.schoolYears.schoolId, d.schoolId)));
  if (!lvl || !yr) throw badRequest('Niveau ou année scolaire invalide pour cet établissement.');
  const [c] = await db.insert(schema.classes).values(d).returning();
  await audit(req, 'class.create', { entity: 'class', entityId: c.id, schoolId: d.schoolId });
  res.status(201).json({ class: c });
}));
structureRouter.patch('/classes/:id', requirePerm('structure.manage'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.classes).where(eq(schema.classes.id, req.params.id));
  if (!cur) throw notFound();
  assertSchool(req.user!, cur.schoolId);
  const d = parse(classBody.partial().extend({ archived: z.boolean().optional() }), req.body);
  const [c] = await db.update(schema.classes).set(d).where(eq(schema.classes.id, cur.id)).returning();
  await audit(req, 'class.update', { entity: 'class', entityId: c.id, schoolId: c.schoolId, details: d });
  res.json({ class: c });
}));
