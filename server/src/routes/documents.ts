import { Router } from 'express';
import multer from 'multer';
import { persist, readStored, removeStored } from '../lib/storage.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { config } from '../config.js';
import { ah, badRequest, forbidden, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { canAccessSchool } from '../middleware/auth.js';
import { parentOf } from './students.js';

export const documentsRouter = Router();
const dir = path.resolve(config.storageDir, 'documents');
fs.mkdirSync(dir, { recursive: true });

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 4).toString() === '%PDF',
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b.subarray(1, 4).toString() === 'PNG',
};
const upload = multer({
  storage: multer.diskStorage({ destination: dir, filename: (_r, _f, cb) => cb(null, crypto.randomUUID()) }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_r, f, cb) => (f.mimetype in MAGIC ? cb(null, true) : cb(new Error('TYPE'))),
});

/** Autorise le parent rattaché à l'élève, ou le personnel de l'établissement. */
async function canUse(user: NonNullable<Express.Request['user']>, app: typeof schema.applications.$inferSelect) {
  if (user.role === 'PARENT') {
    const p = await parentOf(user);
    return app.parentId === p.id;
  }
  return user.perms.has('applications.review') && canAccessSchool(user, app.schoolId);
}

documentsRouter.post('/', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err) return next(badRequest(err.message === 'TYPE' ? 'Formats acceptés : PDF, JPG, PNG.' : err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop volumineux (5 Mo maximum).' : 'Envoi du fichier impossible.'));
    next();
  });
}, ah(async (req, res) => {
  const file = req.file;
  if (!file) throw badRequest('Aucun fichier reçu.');
  const cleanup = () => fs.promises.unlink(file.path).catch(() => {});
  try {
    const d = parse(z.object({ applicationId: z.string().uuid(), kind: z.string().trim().min(2).max(40).regex(/^[a-z0-9_]+$/) }), req.body);
    const head = Buffer.alloc(8); const fd = await fs.promises.open(file.path, 'r'); await fd.read(head, 0, 8, 0); await fd.close();
    if (!MAGIC[file.mimetype](head)) throw badRequest('Le contenu du fichier ne correspond pas à son format.');
    const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, d.applicationId));
    if (!app || !(await canUse(req.user!, app))) throw notFound('Demande introuvable.');
    await persist('documents', file.filename, file.mimetype);
    const [doc] = await db.insert(schema.documents).values({
      schoolId: app.schoolId, ownerStudentId: app.studentId, applicationId: app.id, kind: d.kind,
      originalName: path.basename(file.originalname).slice(0, 200), storageKey: file.filename, mimeType: file.mimetype,
      sizeBytes: file.size, uploadedBy: req.user!.id,
    }).returning({ id: schema.documents.id, kind: schema.documents.kind, originalName: schema.documents.originalName });
    await audit(req, 'document.upload', { entity: 'document', entityId: doc.id, schoolId: app.schoolId, details: { kind: d.kind } });
    res.status(201).json({ document: doc });
  } catch (e) { await cleanup(); throw e; }
}));

documentsRouter.get('/', ah(async (req, res) => {
  const { applicationId } = parse(z.object({ applicationId: z.string().uuid() }), req.query);
  const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, applicationId));
  if (!app || !(await canUse(req.user!, app))) throw notFound('Demande introuvable.');
  const rows = await db.select({ id: schema.documents.id, kind: schema.documents.kind, originalName: schema.documents.originalName, sizeBytes: schema.documents.sizeBytes, createdAt: schema.documents.createdAt })
    .from(schema.documents).where(eq(schema.documents.applicationId, applicationId));
  res.json({ documents: rows });
}));

documentsRouter.get('/:id/download', ah(async (req, res) => {
  const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.id, req.params.id));
  if (!doc || !doc.applicationId) throw notFound('Document introuvable.');
  const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, doc.applicationId));
  if (!app || !(await canUse(req.user!, app))) throw notFound('Document introuvable.');
  await audit(req, 'document.download', { entity: 'document', entityId: doc.id, schoolId: doc.schoolId });
  res.setHeader('Content-Type', doc.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(doc.originalName)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  const buf = await readStored('documents', doc.storageKey);
  if (!buf) throw notFound('Fichier introuvable.');
  res.end(buf);
}));

documentsRouter.delete('/:id', ah(async (req, res) => {
  const [doc] = await db.select().from(schema.documents).where(eq(schema.documents.id, req.params.id));
  if (!doc || !doc.applicationId) throw notFound('Document introuvable.');
  const [app] = await db.select().from(schema.applications).where(eq(schema.applications.id, doc.applicationId));
  if (!app || !(await canUse(req.user!, app))) throw notFound('Document introuvable.');
  if (req.user!.role === 'PARENT' && !['BROUILLON', 'DOCUMENTS_REQUIS'].includes(app.status)) throw forbidden('Le dossier est en cours de traitement.');
  await db.delete(schema.documents).where(and(eq(schema.documents.id, doc.id)));
  await removeStored('documents', doc.storageKey);
  await audit(req, 'document.delete', { entity: 'document', entityId: doc.id, schoolId: doc.schoolId });
  res.json({ ok: true });
}));
