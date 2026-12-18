import { requirementsFor, previousSchoolRequired } from '../lib/admission.js';
import { Router } from 'express';
import { z } from 'zod';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, notFound, parse } from '../lib/errors.js';
import { config } from '../config.js';

/** Routes publiques : aucune donnée personnelle d'élève ou de parent n'est exposée ici. */
export const publicRouter = Router();

/** Configuration publique du client : surface déployée et réseau Pi. Aucun secret ici. */
publicRouter.get('/config', (_req, res) => res.json({
  surface: config.appSurface, unit: config.accountingUnit,
  pi: { enabled: config.appSurface !== 'backoffice', network: config.pi.network },
}));

publicRouter.get('/schools', ah(async (_req, res) => {
  const rows = await db.select({
    id: schema.schools.id, code: schema.schools.code, name: schema.schools.name, address: schema.schools.address, city: schema.schools.city,
    phone: schema.schools.phone, email: schema.schools.email, latitude: schema.schools.latitude, longitude: schema.schools.longitude, logoUrl: schema.schools.logoUrl, settings: schema.schools.settings,
  }).from(schema.schools).where(eq(schema.schools.active, true)).orderBy(asc(schema.schools.name));
  res.json({ schools: rows.map(({ settings, ...r }) => ({ ...r, vitrine: (settings as { vitrine?: object }).vitrine ?? {} })) });
}));

/** Prochaines ouvertures : uniquement le nom des établissements non encore actifs. */
publicRouter.get('/upcoming', ah(async (_req, res) => {
  const rows = await db.select({ name: schema.schools.name }).from(schema.schools).where(eq(schema.schools.active, false)).orderBy(asc(schema.schools.name));
  res.json({ upcoming: rows.map((r) => r.name) });
}));

publicRouter.get('/schools/:id/enrollment-options', ah(async (req, res) => {
  const id = z.string().uuid().safeParse(req.params.id);
  if (!id.success) throw notFound();
  const [school] = await db.select({ id: schema.schools.id, name: schema.schools.name, settings: schema.schools.settings }).from(schema.schools).where(and(eq(schema.schools.id, id.data), eq(schema.schools.active, true)));
  if (!school) throw notFound('Établissement introuvable.');
  const levels = await db.select({ id: schema.levels.id, order: schema.levels.order, code: schema.levels.code, name: schema.levels.name }).from(schema.levels).where(and(eq(schema.levels.schoolId, id.data), eq(schema.levels.active, true))).orderBy(asc(schema.levels.position));
  const years = await db.select({ id: schema.schoolYears.id, label: schema.schoolYears.label, current: schema.schoolYears.current }).from(schema.schoolYears).where(and(eq(schema.schoolYears.schoolId, id.data), eq(schema.schoolYears.archived, false))).orderBy(desc(schema.schoolYears.startDate));
  const classes = await db.select({ id: schema.classes.id, name: schema.classes.name, levelId: schema.classes.levelId, schoolYearId: schema.classes.schoolYearId }).from(schema.classes).where(and(eq(schema.classes.schoolId, id.data), eq(schema.classes.archived, false))).orderBy(asc(schema.classes.name));
  res.json({ school: { id: school.id, name: school.name }, requiredDocuments: (school.settings as { requiredDocuments?: string[] }).requiredDocuments ?? [], requirements: Object.fromEntries(levels.map((l) => [l.id, { documents: requirementsFor(l.code, (school.settings as { requiredDocuments?: string[] }).requiredDocuments ?? []), previousSchool: previousSchoolRequired(l.code) }])), levels, years, classes });
}));

/** Barème public des frais de l'année en cours (publié tel que saisi par l'administration ; aucune donnée personnelle). */
publicRouter.get('/fees', ah(async (req, res) => {
  const q = parse(z.object({ schoolId: z.string().uuid().optional() }), req.query);
  const [school] = q.schoolId
    ? await db.select({ id: schema.schools.id, name: schema.schools.name }).from(schema.schools).where(and(eq(schema.schools.id, q.schoolId), eq(schema.schools.active, true)))
    : await db.select({ id: schema.schools.id, name: schema.schools.name }).from(schema.schools).where(eq(schema.schools.active, true)).orderBy(asc(schema.schools.name)).limit(1);
  if (!school) return res.json({ school: null, year: null, fees: [] });
  const [year] = await db.select({ id: schema.schoolYears.id, label: schema.schoolYears.label }).from(schema.schoolYears).where(and(eq(schema.schoolYears.schoolId, school.id), eq(schema.schoolYears.current, true)));
  if (!year) return res.json({ school, year: null, fees: [] });
  const rows = await db.select({
    order: schema.levels.order, level: schema.levels.name, position: schema.levels.position, label: schema.fees.label, kind: schema.fees.kind, amount: schema.fees.amount, optional: schema.fees.optional,
  }).from(schema.fees).innerJoin(schema.levels, eq(schema.levels.id, schema.fees.levelId))
    .where(and(eq(schema.fees.schoolId, school.id), eq(schema.fees.schoolYearId, year.id), eq(schema.fees.active, true), eq(schema.levels.active, true)))
    .orderBy(asc(schema.levels.position), asc(schema.fees.kind));
  res.json({ school, year, fees: rows });
}));

publicRouter.get('/announcements', ah(async (req, res) => {
  const { kind } = parse(z.object({ kind: z.enum(['ACTUALITE', 'EVENEMENT', 'RESULTAT', 'TEMOIGNAGE']).optional() }), req.query);
  const conds = [eq(schema.announcements.published, true)];
  if (kind) conds.push(eq(schema.announcements.kind, kind));
  const rows = await db.select({ id: schema.announcements.id, title: schema.announcements.title, body: schema.announcements.body, kind: schema.announcements.kind, imageUrl: schema.announcements.imageUrl, eventDate: schema.announcements.eventDate, createdAt: schema.announcements.createdAt })
    .from(schema.announcements).where(and(...conds)).orderBy(desc(schema.announcements.createdAt)).limit(30);
  res.json({ announcements: rows });
}));

/** Galerie : uniquement les médias dont la publication est autorisée et le consentement vérifié. */

