import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}
export const badRequest = (m: string) => new HttpError(400, m, 'BAD_REQUEST');
export const unauthorized = (m = 'Connexion requise.') => new HttpError(401, m, 'UNAUTHORIZED');
export const forbidden = (m = "Vous n'avez pas l'autorisation d'effectuer cette action.") => new HttpError(403, m, 'FORBIDDEN');
export const notFound = (m = 'Ressource introuvable.') => new HttpError(404, m, 'NOT_FOUND');
export const conflict = (m: string) => new HttpError(409, m, 'CONFLICT');

export const ah = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { fn(req, res, next).catch(next); };

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.') || 'champ'} : ${i.message}`).join(' ; ');
    throw new HttpError(400, `Données invalides — ${msg}`, 'VALIDATION');
  }
  return r.data;
}

/** Le code SQLSTATE peut être porté par l'erreur ou par sa cause (Drizzle enveloppe les erreurs pg). */
export const pgCode = (e: unknown): string | undefined => (e as { code?: string })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err instanceof ZodError) return res.status(400).json({ error: 'Données invalides.', code: 'VALIDATION' });
  const e = err as { code?: string; type?: string; message?: string };
  if (e?.type === 'entity.too.large') return res.status(413).json({ error: 'Requête trop volumineuse.', code: 'TOO_LARGE' });
  if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Requête JSON invalide.' });
  if (pgCode(err) === '23505') return res.status(409).json({ error: 'Cet enregistrement existe déjà.', code: 'DUPLICATE' });
  if (pgCode(err) === '22P02') return res.status(400).json({ error: 'Identifiant invalide.', code: 'BAD_ID' });
  console.error('[erreur serveur]', err);
  res.status(500).json({ error: 'Une erreur est survenue. Veuillez réessayer dans un instant.', code: 'INTERNAL' });
}
