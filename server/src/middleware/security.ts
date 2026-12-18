import type { Request, Response, NextFunction } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';
import { HttpError } from '../lib/errors.js';

/** Défense CSRF : les requêtes qui modifient des données doivent venir d'une origine autorisée. */
export function originCheck(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !config.clientOrigins.includes(origin)) {
    return next(new HttpError(403, 'Origine non autorisée.', 'BAD_ORIGIN'));
  }
  next();
}

const msg = { error: 'Trop de tentatives. Veuillez patienter quelques minutes avant de réessayer.', code: 'RATE_LIMIT' };
export const loginLimiter = (max = 10) => rateLimit({ windowMs: 15 * 60 * 1000, limit: max, standardHeaders: true, legacyHeaders: false, message: msg });
export const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: config.apiRateLimitPerMinute, standardHeaders: true, legacyHeaders: false, message: msg });
