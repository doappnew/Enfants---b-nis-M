import { Router } from 'express';
import multer from 'multer';
import { persist, readStored, removeStored } from '../lib/storage.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { config } from '../config.js';
import { ah, badRequest, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, canAccessSchool, requirePerm } from '../middleware/auth.js';

/**
 * Galerie. Règle de protection des mineurs : un média contenant des enfants n'est visible publiquement
 * que si l'établissement atteste détenir l'autorisation écrite des parents (consentVerified). Sinon il reste interne.
 */
const dir = path.resolve(config.storageDir, 'media');
fs.mkdirSync(dir, { recursive: true });
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b.subarray(1, 4).toString() === 'PNG',
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  'video/mp4': (b) => b.subarray(4, 8).toString() === 'ftyp',
};
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4' };
const upload = multer({ storage: multer.diskStorage({ destination: dir, filename: (_r, _f, cb) => cb(null, crypto.randomUUID()) }), limits: { fileSize: 30 * 1024 * 1024, files: 1 }, fileFilter: (_r, f, cb) => (f.mimetype in MAGIC ? cb(null, true) : cb(new Error('TYPE'))) });
const M = schema.media;
export const MEDIA_CATEGORIES = ['SALLES', 'INFRASTRUCTURES', 'PEDAGOGIE', 'CULTURE', 'SPORT', 'CEREMONIES', 'EVENEMENTS', 'PRESENTATION', 'PORTES_OUVERTES', 'AUTRE'] as const;
const bool = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const uuid = z.string().uuid();

/** Publiable = pas d'enfant visible, ou autorisation attestée. */
const publishable = (m: { containsMinors: boolean; consentVerified: boolean }) => !m.containsMinors || m.consentVerified;
const view = (m: typeof M.$inferSelect) => ({ id: m.id, kind: m.kind, caption: m.caption, category: m.category, publicVisible: m.publicVisible, containsMinors: m.containsMinors, consentVerified: m.consentVerified, schoolId: m.schoolId, createdAt: m.createdAt, fileUrl: `/api/content/media/${m.id}/file`, publicUrl: m.publicVisible ? `/api/public/gallery/${m.id}/file` : null });

async function sendMedia(res: import('express').Response, m: typeof M.$inferSelect) {
  if (!m.storageKey || !m.mimeType) throw notFound();
  res.set({ 'Content-Type': m.mimeType, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename="media.${EXT[m.mimeType] ?? 'bin'}"`, 'Content-Security-Policy': "default-src 'none'" });
  const buf = await readStored('media', m.storageKey);
  if (!buf) throw notFound('Fichier introuvable.');
  res.end(buf);
}

export const galleryRouter = Router();
galleryRouter.get('/', requirePerm('content.manage'), ah(async (req, res) => {
  const rows = await db.select().from(M).orderBy(desc(M.createdAt)).limit(500);
  res.json({ media: rows.filter((m) => canAccessSchool(req.user!, m.schoolId)).map(view) });
}));
galleryRouter.post('/', requirePerm('content.manage'), (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) return next(badRequest(err.message === 'TYPE' ? 'Formats acceptés : JPG, PNG, WebP, MP4.' : err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux (30 Mo maximum).' : "Envoi impossible."));
    next();
  });
}, ah(async (req, res) => {
  const file = req.file; if (!file) throw badRequest('Aucun fichier reçu.');
  const cleanup = () => fs.promises.unlink(file.path).catch(() => {});
  try {
    const d = parse(z.object({ schoolId: uuid, caption: z.string().trim().max(300).optional(), category: z.enum(MEDIA_CATEGORIES).default('AUTRE'), containsMinors: bool.default(true), consentVerified: bool.default(false), publicVisible: bool.default(false) }), req.body);
    assertSchool(req.user!, d.schoolId);
    const head = Buffer.alloc(12); const fd = await fs.promises.open(file.path, 'r'); await fd.read(head, 0, 12, 0); await fd.close();
    if (!MAGIC[file.mimetype](head)) throw badRequest('Le contenu du fichier ne correspond pas à son format.');
    if (file.mimetype.startsWith('image/') && file.size > 8 * 1024 * 1024) throw badRequest('Photo trop volumineuse (8 Mo maximum).');
    if (d.publicVisible && !publishable(d)) throw badRequest("Cette photo ou vidéo montre des enfants : confirmez d'abord détenir l'autorisation écrite des parents avant de la publier.");
    await persist('media', file.filename, file.mimetype);
    const [m] = await db.insert(M).values({ schoolId: d.schoolId, kind: file.mimetype.startsWith('video/') ? 'video' : 'photo', url: '', storageKey: file.filename, mimeType: file.mimetype, sizeBytes: file.size, uploadedBy: req.user!.id,
      caption: d.caption || null, category: d.category, publicVisible: d.publicVisible, containsMinors: d.containsMinors, consentVerified: d.consentVerified }).returning();
    await audit(req, 'media.upload', { entity: 'media', entityId: m.id, schoolId: d.schoolId, details: { kind: m.kind, public: m.publicVisible, minors: m.containsMinors } });
    res.status(201).json({ media: view(m) });
  } catch (e) { await cleanup(); throw e; }
}));
galleryRouter.patch('/:id', requirePerm('content.manage'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const [cur] = await db.select().from(M).where(eq(M.id, id)); if (!cur || !canAccessSchool(req.user!, cur.schoolId)) throw notFound();
  const d = parse(z.object({ caption: z.string().trim().max(300).nullable().optional(), publicVisible: z.boolean().optional(), consentVerified: z.boolean().optional(), containsMinors: z.boolean().optional() }), req.body);
  const next = { ...cur, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)) } as typeof cur;
  if (!publishable(next)) next.publicVisible = false; // retirer l'autorisation retire automatiquement la publication
  else if (d.publicVisible === true && !publishable(next)) throw badRequest("Autorisation des parents requise avant publication.");
  if (d.publicVisible === true && !publishable({ containsMinors: d.containsMinors ?? cur.containsMinors, consentVerified: d.consentVerified ?? cur.consentVerified })) throw badRequest("Cette photo ou vidéo montre des enfants : confirmez d'abord détenir l'autorisation écrite des parents.");
  const [m] = await db.update(M).set({ caption: next.caption, publicVisible: next.publicVisible, consentVerified: next.consentVerified, containsMinors: next.containsMinors }).where(eq(M.id, id)).returning();
  await audit(req, 'media.update', { entity: 'media', entityId: id, schoolId: m.schoolId, details: { public: m.publicVisible, consent: m.consentVerified, minors: m.containsMinors } });
  res.json({ media: view(m) });
}));
galleryRouter.delete('/:id', requirePerm('content.manage'), ah(async (req, res) => {
  const id = parse(uuid, req.params.id);
  const [cur] = await db.select().from(M).where(eq(M.id, id)); if (!cur || !canAccessSchool(req.user!, cur.schoolId)) throw notFound();
  await db.delete(M).where(eq(M.id, id));
  if (cur.storageKey) await removeStored('media', cur.storageKey);
  await audit(req, 'media.delete', { entity: 'media', entityId: id, schoolId: cur.schoolId });
  res.json({ ok: true });
}));
galleryRouter.get('/:id/file', requirePerm('content.manage'), ah(async (req, res) => {
  const [m] = await db.select().from(M).where(eq(M.id, parse(uuid, req.params.id))); if (!m || !canAccessSchool(req.user!, m.schoolId)) throw notFound();
  await sendMedia(res, m);
}));

/* ───────────── Public : uniquement les médias publiables ───────────── */
export const publicGalleryRouter = Router();
const isPublic = and(eq(M.publicVisible, true), sql`(${M.containsMinors} = false or ${M.consentVerified} = true)`);
publicGalleryRouter.get('/', ah(async (req, res) => {
  const { school } = parse(z.object({ school: z.string().max(20).optional() }), req.query);
  const rows = await db.select({ m: M, code: schema.schools.code }).from(M).leftJoin(schema.schools, eq(schema.schools.id, M.schoolId)).where(isPublic).orderBy(desc(M.createdAt)).limit(60);
  res.json({ media: rows.filter((r) => !school || r.code === school).map((r) => ({ id: r.m.id, kind: r.m.kind, caption: r.m.caption, category: r.m.category, date: r.m.createdAt, url: `/api/public/gallery/${r.m.id}/file` })) });
}));
publicGalleryRouter.get('/:id/file', ah(async (req, res) => {
  const [m] = await db.select().from(M).where(and(eq(M.id, parse(uuid, req.params.id)), isPublic)); if (!m) throw notFound();
  await sendMedia(res, m);
}));
