import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { and, eq, isNull, gt } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { config } from '../config.js';
import { forbidden, unauthorized, ah } from '../lib/errors.js';
import { ROLE_DEFAULTS, type Role } from '../lib/permissions.js';

export interface AuthUser {
  id: string; role: Role; schoolId: string | null; email: string | null;
  firstName: string; lastName: string; sessionId: string;
  /** null = accès à tous les établissements (super admin). */
  schoolIds: string[] | null;
  perms: Set<string>;
}
declare global { namespace Express { interface Request { user?: AuthUser } } }

export const COOKIE = 'eb_token';

export function signToken(userId: string, sessionId: string) {
  return jwt.sign({ sub: userId, sid: sessionId }, config.jwtSecret, { expiresIn: `${config.sessionTtlHours}h` });
}

export const authenticate = ah(async (req, _res, next) => {
  const header = req.headers.authorization;
  const token = req.cookies?.[COOKIE] ?? (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
  if (!token) throw unauthorized();
  let payload: jwt.JwtPayload;
  try { payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload; }
  catch { throw unauthorized('Session expirée. Veuillez vous reconnecter.'); }

  const [row] = await db.select({ s: schema.sessions, u: schema.users }).from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, String(payload.sid)), isNull(schema.sessions.revokedAt), gt(schema.sessions.expiresAt, new Date())));
  if (!row || !row.u.active) throw unauthorized('Session expirée. Veuillez vous reconnecter.');
  const u = row.u;
  if (config.appSurface === 'pi' && u.role !== 'PARENT') throw forbidden('Cette application est réservée aux parents.');

  const perms = new Set<string>(ROLE_DEFAULTS[u.role]);
  const overrides = await db.select().from(schema.userPermissions).where(eq(schema.userPermissions.userId, u.id));
  for (const o of overrides) (o.granted ? perms.add(o.permissionCode) : perms.delete(o.permissionCode));

  let schoolIds: string[] | null;
  if (u.role === 'SUPER_ADMIN') schoolIds = null;
  else {
    const extra = await db.select({ id: schema.userSchools.schoolId }).from(schema.userSchools).where(eq(schema.userSchools.userId, u.id));
    schoolIds = [...new Set([...(u.schoolId ? [u.schoolId] : []), ...extra.map((e) => e.id)])];
  }
  req.user = {
    id: u.id, role: u.role, schoolId: u.schoolId, email: u.email, firstName: u.firstName,
    lastName: u.lastName, sessionId: row.s.id, schoolIds, perms,
  };
  next();
});

export const requirePerm = (...codes: string[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) return next(unauthorized());
  if (!codes.every((c) => req.user!.perms.has(c))) return next(forbidden());
  next();
};
export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) return next(unauthorized());
  if (!roles.includes(req.user.role)) return next(forbidden());
  next();
};

/** Vérifie que l'utilisateur a le droit d'agir sur cet établissement (isolation des données). */
export function canAccessSchool(user: AuthUser, schoolId: string | null | undefined): boolean {
  if (!schoolId) return false;
  return user.schoolIds === null || user.schoolIds.includes(schoolId);
}
export function assertSchool(user: AuthUser, schoolId: string | null | undefined) {
  if (!canAccessSchool(user, schoolId)) throw forbidden("Cet établissement n'est pas accessible avec votre compte.");
}
