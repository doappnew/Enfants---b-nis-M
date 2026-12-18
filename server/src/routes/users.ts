import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, forbidden, notFound, parse, HttpError } from '../lib/errors.js';
import { config } from '../config.js';
import { audit } from '../lib/audit.js';
import { assertSchool, requirePerm } from '../middleware/auth.js';
import { PERMISSIONS, ROLE_DEFAULTS, STAFF_ROLES } from '../lib/permissions.js';

export const usersRouter = Router();
const uuid = z.string().uuid();
const pw = z.string().min(8).max(100).regex(/[A-Za-z]/).regex(/\d/);
const staffRole = z.enum(['DIRECTEUR', 'ADMINISTRATEUR', 'COMPTABLE', 'SECRETAIRE', 'CENSEUR', 'SURVEILLANT', 'DELEGUE_PARENTS', 'ENSEIGNANT']);

const safe = {
  id: schema.users.id, email: schema.users.email, firstName: schema.users.firstName, lastName: schema.users.lastName,
  piUsername: schema.users.piUsername, title: schema.users.title, phone: schema.users.phone, role: schema.users.role, schoolId: schema.users.schoolId, active: schema.users.active,
};

usersRouter.get('/', requirePerm('users.manage'), ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid.optional(), role: z.string().optional() }), req.query);
  const ids = req.user!.schoolIds;
  const conds = [inArray(schema.users.role, STAFF_ROLES)];
  if (q.schoolId) { assertSchool(req.user!, q.schoolId); conds.push(eq(schema.users.schoolId, q.schoolId)); }
  else if (ids !== null) conds.push(ids.length ? inArray(schema.users.schoolId, ids) : sql`false`);
  if (q.role) conds.push(eq(schema.users.role, q.role as never));
  res.json({ users: await db.select(safe).from(schema.users).where(and(...conds)).orderBy(schema.users.lastName).limit(1000) });
}));

/** Création d'un compte : « users.manage » pour tout le personnel ; « teachers.manage » (censeur) seulement pour les enseignants. */
const canCreate = (req: import('express').Request, _res: import('express').Response, next: import('express').NextFunction) => {
  const perms = req.user?.perms; if (!perms) return next(forbidden());
  if (perms.has('users.manage')) return next();
  if (perms.has('teachers.manage') && req.body?.role === 'ENSEIGNANT') return next();
  next(forbidden());
};
usersRouter.post('/', canCreate, ah(async (req, res) => {
  const d = parse(z.object({
    piUsername: z.string().trim().regex(/^[A-Za-z0-9_.-]{3,40}$/, "Nom d'utilisateur Pi invalide.").optional(),
    email: z.string().trim().toLowerCase().email().optional(), password: pw.optional(), firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80), phone: z.string().trim().max(30).optional(),
    role: staffRole, title: z.string().trim().max(80).optional(), schoolId: uuid, speciality: z.string().trim().max(120).optional(),
  }), req.body);
  assertSchool(req.user!, d.schoolId);
  // Un administrateur ne peut pas créer un compte plus puissant que le sien.
  if (['DIRECTEUR'].includes(d.role) && !['SUPER_ADMIN', 'DIRECTEUR'].includes(req.user!.role)) {
    throw forbidden('Seule la direction peut créer un compte de directeur.');
  }
  if (!d.piUsername && !(config.passwordLogin && d.email && d.password)) throw badRequest("Indiquez le nom d'utilisateur Pi de la personne : elle se connecte uniquement avec Pi.");
  if (d.piUsername) {
    const [dupPi] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.piUsername}) = ${d.piUsername.toLowerCase()}`);
    if (dupPi) throw new HttpError(409, "Ce nom d'utilisateur Pi est déjà utilisé par un compte.", 'PI_USERNAME_TAKEN');
  }
  if (d.email) {
    const [dup] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.email}) = ${d.email}`);
    if (dup) throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.', 'EMAIL_TAKEN');
  }
  const user = await db.transaction(async (tx) => {
    const [u] = await tx.insert(schema.users).values({
      piUsername: d.piUsername ?? null, email: config.passwordLogin ? d.email ?? null : null, passwordHash: config.passwordLogin && d.password ? await bcrypt.hash(d.password, 12) : null, firstName: d.firstName, lastName: d.lastName,
      phone: d.phone, role: d.role, title: d.title ?? null, schoolId: d.schoolId,
    }).returning();
    if (d.role === 'ENSEIGNANT') await tx.insert(schema.teachers).values({ userId: u.id, schoolId: d.schoolId, speciality: d.speciality });
    return u;
  });
  await audit(req, 'user.create', { entity: 'user', entityId: user.id, schoolId: d.schoolId, details: { role: d.role } });
  res.status(201).json({ user: { id: user.id, email: user.email, piUsername: user.piUsername, role: user.role } });
}));

usersRouter.patch('/:id', requirePerm('users.manage'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.users).where(eq(schema.users.id, req.params.id));
  if (!cur) throw notFound();
  if (!STAFF_ROLES.includes(cur.role)) throw forbidden('Ce compte ne peut pas être modifié ici.');
  assertSchool(req.user!, cur.schoolId);
  const d = parse(z.object({
    firstName: z.string().trim().min(1).max(80).optional(), lastName: z.string().trim().min(1).max(80).optional(),
    phone: z.string().trim().max(30).optional(), active: z.boolean().optional(), role: staffRole.optional(),
  }), req.body);
  if (cur.id === req.user!.id && d.active === false) throw badRequest('Vous ne pouvez pas désactiver votre propre compte.');
  const [u] = await db.update(schema.users).set({ ...d, updatedAt: new Date() }).where(eq(schema.users.id, cur.id)).returning(safe);
  if (d.active === false) await db.update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.userId, cur.id));
  await audit(req, 'user.update', { entity: 'user', entityId: cur.id, schoolId: cur.schoolId, details: d });
  res.json({ user: u });
}));

/* Permissions particulières (responsabilités spécifiques) */
usersRouter.get('/permissions/catalog', requirePerm('permissions.manage'), (_req, res) => {
  res.json({ permissions: Object.entries(PERMISSIONS).map(([code, label]) => ({ code, label })) });
});
/** Droits actuels d'un compte : ceux de sa fonction + les missions ajoutées ou retirées par la direction. */
usersRouter.get('/:id/permissions', requirePerm('permissions.manage'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.users).where(eq(schema.users.id, req.params.id));
  if (!cur) throw notFound();
  assertSchool(req.user!, cur.schoolId);
  const overrides = await db.select({ code: schema.userPermissions.permissionCode, granted: schema.userPermissions.granted }).from(schema.userPermissions).where(eq(schema.userPermissions.userId, cur.id));
  res.json({ role: cur.role, defaults: ROLE_DEFAULTS[cur.role], overrides });
}));
usersRouter.put('/:id/permissions', requirePerm('permissions.manage'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.users).where(eq(schema.users.id, req.params.id));
  if (!cur) throw notFound();
  assertSchool(req.user!, cur.schoolId);
  const d = parse(z.object({ overrides: z.array(z.object({ code: z.string(), granted: z.boolean() })).max(40) }), req.body);
  for (const o of d.overrides) {
    if (!(o.code in PERMISSIONS)) throw badRequest(`Permission inconnue : ${o.code}`);
    // On ne peut accorder que ce que l'on possède soi-même.
    if (o.granted && !req.user!.perms.has(o.code)) throw forbidden(`Vous ne pouvez pas accorder « ${o.code} » : vous ne la possédez pas.`);
  }
  await db.transaction(async (tx) => {
    await tx.delete(schema.userPermissions).where(eq(schema.userPermissions.userId, cur.id));
    if (d.overrides.length) await tx.insert(schema.userPermissions).values(d.overrides.map((o) => ({ userId: cur.id, permissionCode: o.code, granted: o.granted })));
  });
  await audit(req, 'user.permissions', { entity: 'user', entityId: cur.id, schoolId: cur.schoolId, details: { overrides: d.overrides } });
  res.json({ ok: true });
}));

/* Supervision multi-établissements (direction centrale) */
usersRouter.put('/:id/schools', requirePerm('schools.manage'), ah(async (req, res) => {
  const d = parse(z.object({ schoolIds: z.array(uuid).max(50) }), req.body);
  const [cur] = await db.select().from(schema.users).where(and(eq(schema.users.id, req.params.id), ne(schema.users.role, 'PARENT')));
  if (!cur) throw notFound();
  await db.transaction(async (tx) => {
    await tx.delete(schema.userSchools).where(eq(schema.userSchools.userId, cur.id));
    if (d.schoolIds.length) await tx.insert(schema.userSchools).values(d.schoolIds.map((schoolId) => ({ userId: cur.id, schoolId })));
  });
  await audit(req, 'user.schools', { entity: 'user', entityId: cur.id, details: { schoolIds: d.schoolIds } });
  res.json({ ok: true });
}));
