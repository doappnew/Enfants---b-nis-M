import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { z } from 'zod';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, parse, pgCode, HttpError } from '../lib/errors.js';
import { PiApiError, verifyAccessToken } from '../lib/piApi.js';
import { audit } from '../lib/audit.js';
import { authenticate, COOKIE, signToken } from '../middleware/auth.js';
import { loginLimiter } from '../middleware/security.js';
import { config, piEnabledOnThisSurface } from '../config.js';

export const authRouter = Router();

const password = z.string().min(8, 'au moins 8 caractères').max(100)
  .regex(/[A-Za-z]/, 'doit contenir une lettre').regex(/\d/, 'doit contenir un chiffre');
const email = z.string().trim().toLowerCase().email('adresse e-mail invalide').max(255);
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

const cookieOpts = {
  // En production : SameSite=None (+ Secure) car le Pi Browser peut afficher l'application dans un cadre d'un autre domaine (pinet.com), où un cookie « Lax » est ignoré.
  // Les écritures restent protégées par originCheck ; en plus, le client Pi garde un jeton de session (en-tête Authorization).
  httpOnly: true, secure: config.isProd, sameSite: (config.isProd ? 'none' : 'lax') as 'none' | 'lax',
  maxAge: config.sessionTtlHours * 3600 * 1000, path: '/',
};

async function startSession(req: import('express').Request, res: import('express').Response, userId: string) {
  const [s] = await db.insert(schema.sessions).values({
    userId, userAgent: req.headers['user-agent']?.slice(0, 250), ip: req.ip,
    expiresAt: new Date(Date.now() + config.sessionTtlHours * 3600 * 1000),
  }).returning();
  const token = signToken(userId, s.id);
  res.cookie(COOKIE, token, cookieOpts);
  return token;
}

/** Connexion e-mail interdite sur l'application exposée à Pi (exigence Pi : authentification Pi uniquement). */
const emailAuthAllowed = (_req: import('express').Request, _res: import('express').Response, next: import('express').NextFunction) =>
  config.appSurface === 'pi' || !config.passwordLogin ? next(new HttpError(404, "La connexion par e-mail a été supprimée : utilisez la connexion Pi.", 'EMAIL_AUTH_DISABLED')) : next();

export function publicUser(u: typeof schema.users.$inferSelect) {
  return { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, phone: u.phone, role: u.role, schoolId: u.schoolId, locale: u.locale };
}

authRouter.post('/register', emailAuthAllowed, (_q, _r, n) => (config.appSurface === 'backoffice' ? n(new HttpError(404, "L'inscription des parents se fait dans l'application Pi.", 'NOT_HERE')) : n()), loginLimiter(20), ah(async (req, res) => {
  const d = parse(z.object({
    email, password, firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80),
    phone: z.string().trim().max(30).optional(), address: z.string().trim().max(250).optional(),
    profession: z.string().trim().max(120).optional(),
  }), req.body);
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.email}) = ${d.email}`);
  if (exists) throw new HttpError(409, 'Un compte existe déjà avec cette adresse e-mail.', 'EMAIL_TAKEN');
  const user = await db.transaction(async (tx) => {
    const [u] = await tx.insert(schema.users).values({
      email: d.email, passwordHash: await bcrypt.hash(d.password, 12), firstName: d.firstName, lastName: d.lastName,
      phone: d.phone, role: 'PARENT',
    }).returning();
    await tx.insert(schema.parents).values({ userId: u.id, address: d.address, profession: d.profession });
    return u;
  });
  await audit(req, 'auth.register', { entity: 'user', entityId: user.id, userId: user.id });
  await startSession(req, res, user.id);
  res.status(201).json({ user: publicUser(user) });
}));

authRouter.post('/login', emailAuthAllowed, loginLimiter(15), ah(async (req, res) => {
  const d = parse(z.object({ email, password: z.string().min(1).max(100) }), req.body);
  const [u] = await db.select().from(schema.users).where(sql`lower(${schema.users.email}) = ${d.email}`);
  const bad = new HttpError(401, 'Adresse e-mail ou mot de passe incorrect.', 'BAD_CREDENTIALS');
  if (!u) { await bcrypt.compare(d.password, DUMMY_HASH); throw bad; }
  if (u.lockedUntil && u.lockedUntil > new Date()) {
    throw new HttpError(423, 'Compte temporairement verrouillé après plusieurs échecs. Réessayez dans 15 minutes.', 'LOCKED');
  }
  const ok = u.passwordHash ? await bcrypt.compare(d.password, u.passwordHash) : (await bcrypt.compare(d.password, DUMMY_HASH), false);
  if (!ok) {
    const fails = u.failedLogins + 1;
    await db.update(schema.users).set({
      failedLogins: fails >= 5 ? 0 : fails,
      lockedUntil: fails >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
    }).where(eq(schema.users.id, u.id));
    await audit(req, 'auth.login_failed', { userId: u.id, entity: 'user', entityId: u.id, schoolId: u.schoolId });
    throw bad;
  }
  if (!u.active) throw new HttpError(403, "Ce compte est désactivé. Contactez l'établissement.", 'DISABLED');
  if (config.appSurface === 'backoffice' && u.role === 'PARENT') throw new HttpError(403, "Les parents utilisent l'application Pi.", 'PARENTS_USE_PI');
  await db.update(schema.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, u.id));
  await startSession(req, res, u.id);
  await audit(req, 'auth.login', { userId: u.id, entity: 'user', entityId: u.id, schoolId: u.schoolId });
  res.json({ user: publicUser(u) }); // le jeton n'est jamais renvoyé dans le corps : cookie HttpOnly uniquement
}));

authRouter.post('/logout', authenticate, ah(async (req, res) => {
  await db.update(schema.sessions).set({ revokedAt: new Date() }).where(eq(schema.sessions.id, req.user!.sessionId));
  res.clearCookie(COOKIE, { path: '/' });
  res.json({ ok: true });
}));

authRouter.get('/me', authenticate, ah(async (req, res) => {
  const u = req.user!;
  const [piRow] = await db.select({ piUid: schema.users.piUid, piUsername: schema.users.piUsername }).from(schema.users).where(eq(schema.users.id, u.id));
  const schools = u.schoolIds === null
    ? await db.select({ id: schema.schools.id, name: schema.schools.name, code: schema.schools.code }).from(schema.schools)
    : u.schoolIds.length
      ? await db.select({ id: schema.schools.id, name: schema.schools.name, code: schema.schools.code }).from(schema.schools).where(sql`${schema.schools.id} in ${u.schoolIds}`)
      : [];
  res.json({
    user: { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, role: u.role, schoolId: u.schoolId, needsProfile: u.role === 'PARENT' && !u.firstName, piUsername: piRow?.piUid ? (piRow.piUsername ?? '') : null },
    permissions: [...u.perms], schools,
  });
}));

authRouter.post('/forgot-password', emailAuthAllowed, loginLimiter(10), ah(async (req, res) => {
  const d = parse(z.object({ email }), req.body);
  const [u] = await db.select().from(schema.users).where(sql`lower(${schema.users.email}) = ${d.email}`);
  let devToken: string | undefined;
  if (u && u.active) {
    const raw = crypto.randomBytes(32).toString('hex');
    await db.insert(schema.passwordResetTokens).values({
      userId: u.id, tokenHash: crypto.createHash('sha256').update(raw).digest('hex'),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });
    // TODO(production) : brancher un service d'e-mail/SMS ; le lien contient `raw`.
    if (!config.isProd) { devToken = raw; console.log(`[reset-password] ${u.email} → /reinitialiser?token=${raw}`); }
    await audit(req, 'auth.forgot_password', { userId: u.id, entity: 'user', entityId: u.id });
  }
  // Réponse identique que le compte existe ou non (pas d'énumération de comptes).
  res.json({ ok: true, message: 'Si un compte correspond, un lien de réinitialisation a été envoyé.', ...(devToken ? { devToken } : {}) });
}));

authRouter.post('/reset-password', emailAuthAllowed, loginLimiter(10), ah(async (req, res) => {
  const d = parse(z.object({ token: z.string().min(10).max(200), password }), req.body);
  const hash = crypto.createHash('sha256').update(d.token).digest('hex');
  const [t] = await db.select().from(schema.passwordResetTokens)
    .where(and(eq(schema.passwordResetTokens.tokenHash, hash), isNull(schema.passwordResetTokens.usedAt)));
  if (!t || t.expiresAt < new Date()) throw badRequest('Lien invalide ou expiré. Refaites une demande.');
  await db.transaction(async (tx) => {
    await tx.update(schema.users).set({ passwordHash: await bcrypt.hash(d.password, 12), failedLogins: 0, lockedUntil: null }).where(eq(schema.users.id, t.userId));
    await tx.update(schema.passwordResetTokens).set({ usedAt: new Date() }).where(eq(schema.passwordResetTokens.id, t.id));
    await tx.update(schema.sessions).set({ revokedAt: new Date() }).where(and(eq(schema.sessions.userId, t.userId), isNull(schema.sessions.revokedAt)));
  });
  await audit(req, 'auth.reset_password', { userId: t.userId, entity: 'user', entityId: t.userId });
  res.json({ ok: true });
}));


/* ───────────── Connexion Pi (seule méthode sur la surface « pi ») ───────────── */
const piToken = z.object({ accessToken: z.string().min(10).max(4000) });
const piAllowed = (_req: import('express').Request, _res: import('express').Response, next: import('express').NextFunction) =>
  piEnabledOnThisSurface() ? next() : next(new HttpError(404, "La connexion Pi n'existe pas sur cette application.", 'PI_NOT_HERE'));

async function verifiedPiUser(accessToken: string) {
  try { return await verifyAccessToken(accessToken); }
  catch (e) {
    if (e instanceof PiApiError && e.status === 401) throw new HttpError(401, 'Connexion Pi refusée : jeton invalide ou expiré.', 'PI_TOKEN');
    throw new HttpError(502, 'Impossible de vérifier votre connexion auprès de Pi. Réessayez dans un instant.', 'PI_UNAVAILABLE');
  }
}

/** Le serveur ne croit que Pi : l'identité vient de GET /me, jamais de ce que le navigateur affirme. */
authRouter.post('/pi', piAllowed, loginLimiter(30), ah(async (req, res) => {
  const { accessToken } = parse(piToken, req.body);
  console.log(`auth: /auth/pi reçu (origin=${req.headers.origin ?? '-'})`);
  const pi = await verifiedPiUser(accessToken).catch((e) => { console.log(`auth: vérification Pi échouée (${(e as { status?: number }).status ?? '?'} ${(e as { code?: string }).code ?? ''})`); throw e; });
  if (!pi.uid) throw new HttpError(502, 'Réponse inattendue de Pi.', 'PI_UNAVAILABLE');
  let [u] = await db.select().from(schema.users).where(eq(schema.users.piUid, pi.uid));
  let created = false;
  if (!u && pi.username) {
    // Compte du personnel créé à l'avance par l'administration : il est lié au nom d'utilisateur Pi, vérifié par Pi (GET /me), à la première connexion.
    const [pre] = await db.select().from(schema.users).where(sql`lower(${schema.users.piUsername}) = ${pi.username.toLowerCase()} and ${schema.users.piUid} is null`);
    if (pre) {
      [u] = await db.update(schema.users).set({ piUid: pi.uid, piUsername: pi.username, updatedAt: new Date() }).where(eq(schema.users.id, pre.id)).returning();
      await audit(req, 'auth.pi_bind', { userId: u.id, entity: 'user', entityId: u.id, schoolId: u.schoolId });
    }
  }
  if (!u) {
    // Premier passage : compte parent minimal (aucun e-mail, aucun téléphone, aucun mot de passe). Le nom d'état civil est demandé ensuite.
    try {
      u = await db.transaction(async (tx) => {
        const [n] = await tx.insert(schema.users).values({ piUid: pi.uid, piUsername: pi.username ?? null, firstName: '', lastName: '', role: 'PARENT' }).returning();
        await tx.insert(schema.parents).values({ userId: n.id });
        return n;
      });
      created = true;
    } catch (e) {
      if (pgCode(e) !== '23505') throw e;
      [u] = await db.select().from(schema.users).where(eq(schema.users.piUid, pi.uid)); // connexion simultanée : on reprend le compte créé
    }
  } else if (pi.username && pi.username !== u.piUsername) {
    await db.update(schema.users).set({ piUsername: pi.username }).where(eq(schema.users.id, u.id));
  }
  if (!u.active) throw new HttpError(403, "Ce compte est désactivé. Contactez l'établissement.", 'DISABLED');
  if (u.role !== 'PARENT' && config.appSurface === 'pi') throw new HttpError(403, "Cette application est réservée aux parents.", 'PARENTS_ONLY');
  const sessionToken = await startSession(req, res, u.id);
  await audit(req, created ? 'auth.pi_register' : 'auth.pi_login', { userId: u.id, entity: 'user', entityId: u.id, schoolId: u.schoolId });
  res.status(created ? 201 : 200).json({ user: { ...publicUser(u), piUsername: u.piUsername, needsProfile: u.role === 'PARENT' && !u.firstName }, sessionToken });
}));

/** Rattache un compte Pi à un compte existant (parent déjà inscrit par e-mail avant la mise en place de Pi). */
authRouter.post('/pi/link', authenticate, piAllowed, loginLimiter(10), ah(async (req, res) => {
  const { accessToken } = parse(piToken, req.body);
  if (req.user!.role !== 'PARENT') throw new HttpError(403, 'Réservé aux comptes parents.', 'FORBIDDEN');
  const pi = await verifiedPiUser(accessToken);
  const [other] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.piUid, pi.uid));
  if (other && other.id !== req.user!.id) throw new HttpError(409, 'Ce compte Pi est déjà rattaché à un autre parent.', 'PI_TAKEN');
  await db.update(schema.users).set({ piUid: pi.uid, piUsername: pi.username ?? null }).where(eq(schema.users.id, req.user!.id));
  await audit(req, 'auth.pi_link', { entity: 'user', entityId: req.user!.id });
  res.json({ ok: true });
}));

/** Nom d'état civil du parent (nécessaire au dossier scolaire ; seule donnée demandée en plus de l'identité Pi). */
authRouter.patch('/profile', authenticate, ah(async (req, res) => {
  if (req.user!.role !== 'PARENT') throw new HttpError(403, 'Réservé aux parents.', 'FORBIDDEN');
  const d = parse(z.object({ firstName: z.string().trim().min(1).max(80), lastName: z.string().trim().min(1).max(80) }), req.body);
  const [u] = await db.update(schema.users).set(d).where(eq(schema.users.id, req.user!.id)).returning();
  res.json({ user: publicUser(u) });
}));
