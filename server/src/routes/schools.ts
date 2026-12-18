import { Router } from 'express';
import { z } from 'zod';
import { eq, inArray } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, requirePerm } from '../middleware/auth.js';
import { seedDefaultLevels } from '../lib/structure.js';

export const schoolsRouter = Router();

const body = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, '2 à 10 lettres ou chiffres'),
  name: z.string().trim().min(2).max(160),
  address: z.string().trim().max(250).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  active: z.boolean().optional(),
  // Contenu de la vitrine et paramètres d'inscription, modifiables sans toucher au code.
  vitrine: z.object({
    history: z.string().trim().max(5000).optional(), vision: z.string().trim().max(3000).optional(),
    values: z.string().trim().max(3000).optional(), infrastructure: z.string().trim().max(5000).optional(), hours: z.string().trim().max(1500).optional(),
  }).optional(),
  requiredDocuments: z.array(z.string().regex(/^[a-z0-9_]+$/).max(40)).max(10).optional(),
});
const split = (d: z.infer<typeof body>) => { const { vitrine, requiredDocuments, ...rest } = d; return { rest, vitrine, requiredDocuments }; };

schoolsRouter.get('/', ah(async (req, res) => {
  const ids = req.user!.schoolIds;
  const rows = ids === null ? await db.select().from(schema.schools)
    : ids.length ? await db.select().from(schema.schools).where(inArray(schema.schools.id, ids)) : [];
  res.json({ schools: rows });
}));

schoolsRouter.post('/', requirePerm('schools.manage'), ah(async (req, res) => {
  const { rest, vitrine, requiredDocuments } = split(parse(body, req.body));
  const school = await db.transaction(async (tx) => {
    const [s] = await tx.insert(schema.schools).values({ ...rest, settings: { ...(vitrine ? { vitrine } : {}), ...(requiredDocuments ? { requiredDocuments } : {}) } }).returning();
    await seedDefaultLevels(s.id, tx);
    return s;
  });
  await audit(req, 'school.create', { entity: 'school', entityId: school.id, schoolId: school.id, details: { code: school.code } });
  res.status(201).json({ school });
}));

schoolsRouter.patch('/:id', requirePerm('schools.manage'), ah(async (req, res) => {
  assertSchool(req.user!, req.params.id);
  const d = parse(body.partial(), req.body);
  const { rest, vitrine, requiredDocuments } = split(d as z.infer<typeof body>);
  const [cur] = await db.select().from(schema.schools).where(eq(schema.schools.id, req.params.id));
  if (!cur) throw notFound();
  const settings = { ...(cur.settings as object), ...(vitrine ? { vitrine } : {}), ...(requiredDocuments ? { requiredDocuments } : {}) };
  const [s] = await db.update(schema.schools).set({ ...rest, settings, updatedAt: new Date() }).where(eq(schema.schools.id, req.params.id)).returning();
  await audit(req, 'school.update', { entity: 'school', entityId: s.id, schoolId: s.id, details: d });
  res.json({ school: s });
}));
