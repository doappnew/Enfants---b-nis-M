import { Router } from 'express';
import multer from 'multer';
import { persist, readStored, removeStored } from '../lib/storage.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { config } from '../config.js';
import { ah, badRequest, conflict, forbidden, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { assertSchool, canAccessSchool, requirePerm } from '../middleware/auth.js';
import { ensureAccount, nextNumber, notifyParents, post } from '../lib/finance.js';
import { assertParentOfStudent, parentOf } from './students.js';
import { DEFAULT_LEVELS } from '../lib/structure.js';
import { fmtMoney } from '../lib/money.js';
import { samplePdf } from '../lib/samplePdf.js';

/**
 * Boutique pédagogique : cours et guides d'accompagnement (PDF) par niveau, ajoutés par l'administration.
 * Un achat crée une facture ordinaire (source BOUTIQUE) : même circuit de paiement Pi, même grand livre, mêmes reçus.
 * Le fichier n'est téléchargeable que lorsque la facture est PAYEE ; un remboursement retire donc l'accès.
 */
const dir = path.resolve(config.storageDir, 'shop');
fs.mkdirSync(dir, { recursive: true });
const upload = multer({ storage: multer.diskStorage({ destination: dir, filename: (_r, _f, cb) => cb(null, crypto.randomUUID()) }), limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (_r, f, cb) => (f.mimetype === 'application/pdf' ? cb(null, true) : cb(badRequest('Seuls les fichiers PDF sont acceptés (25 Mo maximum).'))) });
const isPdf = (file: string) => { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(5); fs.readSync(fd, b, 0, 5, 0); return b.toString() === '%PDF-'; } finally { fs.closeSync(fd); } };
const rm = (key: string) => removeStored('shop', key);

const P = schema.shopProducts, PU = schema.shopPurchases, I = schema.invoices;
const KINDS = ['COURS', 'GUIDE', 'EXERCICES', 'ANNALES', 'AUTRE'] as const;
const CODES = DEFAULT_LEVELS.map((l) => l.code);
const levelName = (code: string | null) => (code ? DEFAULT_LEVELS.find((l) => l.code === code)?.name ?? code : null);
const levelOrder = (code: string | null) => (code ? DEFAULT_LEVELS.find((l) => l.code === code)?.order ?? null : null);
const uuid = z.string().uuid();
const bool = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const pub = (p: typeof P.$inferSelect) => ({ id: p.id, kind: p.kind, title: p.title, description: p.description, price: p.price, levelCode: p.levelCode, levelName: levelName(p.levelCode), order: levelOrder(p.levelCode), sizeBytes: p.sizeBytes, schoolId: p.schoolId });

/* ───────── Public : catalogue sans fichier ───────── */
export const publicShopRouter = Router();
publicShopRouter.get('/', ah(async (_req, res) => {
  const rows = await db.select().from(P).where(eq(P.active, true)).orderBy(desc(P.createdAt)).limit(300);
  res.json({ products: rows.map(pub) });
}));

/* ───────── Parent ───────── */
export const shopRouter = Router();
const ACTIVE_ENR = ['ACTIVE', 'REDOUBLEMENT'] as const;

async function childContext(studentId: string) {
  const [e] = await db.select({ enrollmentId: schema.enrollments.id, schoolId: schema.enrollments.schoolId, yearId: schema.enrollments.schoolYearId, levelCode: schema.levels.code })
    .from(schema.enrollments).innerJoin(schema.classes, eq(schema.classes.id, schema.enrollments.classId)).innerJoin(schema.levels, eq(schema.levels.id, schema.classes.levelId))
    .innerJoin(schema.schoolYears, eq(schema.schoolYears.id, schema.enrollments.schoolYearId))
    .where(and(eq(schema.enrollments.studentId, studentId), inArray(schema.enrollments.status, [...ACTIVE_ENR]), eq(schema.schoolYears.current, true)));
  if (e) return e;
  // Enfant en cours d'inscription : le niveau demandé suffit pour accéder à la bibliothèque (et tester le paiement).
  const [a] = await db.select({ schoolId: schema.applications.schoolId, yearId: schema.applications.schoolYearId, levelCode: schema.levels.code })
    .from(schema.applications).innerJoin(schema.levels, eq(schema.levels.id, schema.applications.levelId))
    .where(and(eq(schema.applications.studentId, studentId), ne(schema.applications.status, 'REFUSE'))).orderBy(desc(schema.applications.createdAt)).limit(1);
  return a ? { enrollmentId: null as string | null, ...a } : null;
}
const matches = (p: typeof P.$inferSelect, c: { schoolId: string; levelCode: string }) => p.active && (!p.schoolId || p.schoolId === c.schoolId) && (!p.levelCode || p.levelCode === c.levelCode);

shopRouter.get('/catalog', ah(async (req, res) => {
  const { studentId } = parse(z.object({ studentId: uuid }), req.query);
  await assertParentOfStudent(req.user!, studentId);
  const ctx = await childContext(studentId);
  if (!ctx) return res.json({ eligible: false, level: null, products: [] });
  const all = await db.select().from(P).where(eq(P.active, true)).orderBy(P.title);
  const buys = await db.select({ productId: PU.productId, invoiceId: PU.invoiceId, status: I.status }).from(PU).innerJoin(I, eq(I.id, PU.invoiceId)).where(and(eq(PU.studentId, studentId), ne(I.status, 'ANNULEE')));
  const state = (id: string) => { const b = buys.find((x) => x.productId === id); return !b ? 'AVAILABLE' : b.status === 'PAYEE' ? 'OWNED' : 'PENDING'; };
  res.json({ eligible: true, level: { code: ctx.levelCode, name: levelName(ctx.levelCode) },
    products: all.filter((p) => matches(p, ctx)).map((p) => ({ ...pub(p), state: state(p.id), invoiceId: buys.find((x) => x.productId === p.id)?.invoiceId ?? null })) });
}));

shopRouter.post('/orders', ah(async (req, res) => {
  const d = parse(z.object({ productId: uuid, studentId: uuid }), req.body);
  const { rel } = await assertParentOfStudent(req.user!, d.studentId);
  if (!rel.canPay) throw forbidden("Vous n'êtes pas autorisé à effectuer des achats pour cet enfant.");
  const [p] = await db.select().from(P).where(eq(P.id, d.productId));
  const ctx = await childContext(d.studentId);
  if (!p || !ctx || !matches(p, ctx)) throw notFound("Ce document n'est pas disponible pour cet enfant.");
  const result = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'shop:' + d.studentId + ':' + d.productId}))`);
    const [ex] = await tx.select({ invoiceId: PU.invoiceId, status: I.status }).from(PU).innerJoin(I, eq(I.id, PU.invoiceId)).where(and(eq(PU.studentId, d.studentId), eq(PU.productId, d.productId), ne(I.status, 'ANNULEE')));
    if (ex) { if (ex.status === 'PAYEE') throw conflict('Vous possédez déjà ce document.'); return { invoiceId: ex.invoiceId, created: false }; }
    const acc = await ensureAccount(tx, d.studentId, ctx.schoolId);
    const [school] = await tx.select().from(schema.schools).where(eq(schema.schools.id, ctx.schoolId));
    const [year] = await tx.select().from(schema.schoolYears).where(eq(schema.schoolYears.id, ctx.yearId));
    const [inv] = await tx.insert(I).values({ accountId: acc.id, schoolId: ctx.schoolId, schoolYearId: ctx.yearId, enrollmentId: ctx.enrollmentId, source: 'BOUTIQUE', createdBy: req.user!.id, notes: `Boutique : ${p.title}` }).returning();
    await tx.insert(schema.invoiceItems).values({ invoiceId: inv.id, label: p.title, kind: 'BOUTIQUE', amount: p.price });
    const number = await nextNumber(tx, `invoice:${ctx.schoolId}:${ctx.yearId}`, `FA-${school.code}-${year.label}`);
    await tx.update(I).set({ number, status: 'EMISE', total: p.price, issuedAt: new Date(), issuedBy: req.user!.id }).where(eq(I.id, inv.id));
    await post(tx, { accountId: acc.id, invoiceId: inv.id, kind: 'DEBIT', amount: p.price, externalId: `invoice:${inv.id}`, userId: req.user!.id, metadata: { number, shop: p.id } });
    await tx.insert(PU).values({ productId: p.id, studentId: d.studentId, invoiceId: inv.id, buyerUserId: req.user!.id });
    await notifyParents(tx, d.studentId, { type: 'finance.invoice', title: 'Commande en attente de paiement', body: `${p.title} : ${fmtMoney(p.price)}. Réglez-la dans « Mes enfants ».`, link: '/parent/enfants' });
    return { invoiceId: inv.id, created: true };
  });
  if (result.created) await audit(req, 'shop.order', { entity: 'invoice', entityId: result.invoiceId, schoolId: ctx.schoolId, details: { product: p.id } });
  res.status(result.created ? 201 : 200).json(result);
}));

/** Documents déjà payés, pour tous les enfants du parent. */
shopRouter.get('/library', ah(async (req, res) => {
  const parent = await parentOf(req.user!);
  const kids = await db.select({ id: schema.students.id, firstName: schema.students.firstName }).from(schema.parentStudents).innerJoin(schema.students, eq(schema.students.id, schema.parentStudents.studentId)).where(eq(schema.parentStudents.parentId, parent.id));
  if (!kids.length) return res.json({ items: [] });
  const rows = await db.select({ studentId: PU.studentId, p: P, at: PU.createdAt }).from(PU).innerJoin(I, eq(I.id, PU.invoiceId)).innerJoin(P, eq(P.id, PU.productId))
    .where(and(inArray(PU.studentId, kids.map((k) => k.id)), eq(I.status, 'PAYEE'))).orderBy(desc(PU.createdAt));
  res.json({ items: rows.map((r) => ({ ...pub(r.p), studentId: r.studentId, childName: kids.find((k) => k.id === r.studentId)?.firstName ?? '', fileName: r.p.fileName, boughtAt: r.at })) });
}));

async function sendFile(res: import('express').Response, p: typeof P.$inferSelect) {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, no-store'); res.type('application/pdf');
  const name = p.fileName.replace(/[^\w.\- ()]/g, '_');
  if (p.storageKey.startsWith('sample-')) { // guide d'exemple : généré à la demande
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`); return void res.send(await samplePdf(p.title, levelName(p.levelCode)));
  }
  const buf = await readStored('shop', p.storageKey);
  if (!buf) throw notFound('Fichier introuvable : il doit être réimporté par l\'administration.');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`); res.end(buf);
}
shopRouter.get('/files/:id', ah(async (req, res) => {
  const { id } = parse(z.object({ id: uuid }), req.params);
  const { studentId } = parse(z.object({ studentId: uuid }), req.query);
  await assertParentOfStudent(req.user!, studentId);
  const [row] = await db.select({ p: P }).from(PU).innerJoin(I, eq(I.id, PU.invoiceId)).innerJoin(P, eq(P.id, PU.productId)).where(and(eq(PU.studentId, studentId), eq(PU.productId, id), eq(I.status, 'PAYEE')));
  if (!row) throw forbidden("Ce document n'est pas encore payé.");
  await audit(req, 'shop.download', { entity: 'shop_product', entityId: id, details: { studentId } });
  await sendFile(res, row.p);
}));

/* ───────── Administration ───────── */
const adminOnly = requirePerm('content.manage');
const scope = (user: NonNullable<Express.Request['user']>, p: { schoolId: string | null }) => { if (p.schoolId) { if (!canAccessSchool(user, p.schoolId)) throw notFound('Document introuvable.'); } else if (user.schoolIds !== null) throw notFound('Document introuvable.'); };
const body = z.object({
  title: z.string().trim().min(2).max(160), description: z.string().trim().max(2000).optional(), kind: z.enum(KINDS).default('COURS'),
  levelCode: z.string().refine((c) => CODES.includes(c)).nullable().optional(), schoolId: uuid.nullable().optional(),
  price: z.coerce.number().int().min(1).max(1_000_000_000), active: bool.default(true),
});
const nullish = (v: unknown) => (v === '' || v === 'null' || v === undefined ? null : v);

shopRouter.get('/admin/products', adminOnly, ah(async (req, res) => {
  const ids = req.user!.schoolIds;
  const where = ids === null ? undefined : or(isNull(P.schoolId), ids.length ? inArray(P.schoolId, ids) : sql`false`);
  const rows = await db.select().from(P).where(where).orderBy(desc(P.createdAt));
  const stats = await db.select({ productId: PU.productId, paid: sql<number>`count(*) filter (where ${I.status} = 'PAYEE')::int`, pending: sql<number>`count(*) filter (where ${I.status} in ('EMISE','PARTIELLE'))::int` })
    .from(PU).innerJoin(I, eq(I.id, PU.invoiceId)).groupBy(PU.productId);
  res.json({ products: rows.map((p) => ({ ...pub(p), active: p.active, fileName: p.fileName, createdAt: p.createdAt, paid: stats.find((s) => s.productId === p.id)?.paid ?? 0, pending: stats.find((s) => s.productId === p.id)?.pending ?? 0 })),
    levels: DEFAULT_LEVELS.map((l) => ({ code: l.code, name: l.name, order: l.order })), networkWide: ids === null });
}));

shopRouter.post('/admin/products', adminOnly, upload.single('file'), ah(async (req, res) => {
  const file = req.file; if (!file) throw badRequest('Ajoutez le fichier PDF.');
  try {
    if (!isPdf(file.path)) throw badRequest("Ce fichier n'est pas un PDF valide.");
    const d = parse(body, { ...req.body, levelCode: nullish(req.body.levelCode), schoolId: nullish(req.body.schoolId) });
    if (d.schoolId) assertSchool(req.user!, d.schoolId); else if (req.user!.schoolIds !== null) throw forbidden("Choisissez l'établissement concerné.");
    await persist('shop', file.filename, 'application/pdf');
    const [p] = await db.insert(P).values({ schoolId: d.schoolId ?? null, levelCode: d.levelCode ?? null, kind: d.kind, title: d.title, description: d.description || null, price: d.price, active: d.active,
      storageKey: file.filename, fileName: file.originalname.slice(0, 200), sizeBytes: file.size, createdBy: req.user!.id }).returning();
    await audit(req, 'shop.product.create', { entity: 'shop_product', entityId: p.id, schoolId: p.schoolId, details: { title: p.title, price: p.price, level: p.levelCode } });
    res.status(201).json({ product: pub(p) });
  } catch (e) { await rm(file.filename); throw e; }
}));

shopRouter.patch('/admin/products/:id', adminOnly, ah(async (req, res) => {
  const { id } = parse(z.object({ id: uuid }), req.params);
  const [cur] = await db.select().from(P).where(eq(P.id, id)); if (!cur) throw notFound('Document introuvable.'); scope(req.user!, cur);
  const d = parse(body.partial().omit({ schoolId: true }), req.body);
  if (!Object.keys(d).length) throw badRequest('Aucune modification.');
  const [p] = await db.update(P).set({ ...d, levelCode: d.levelCode === undefined ? cur.levelCode : d.levelCode, description: d.description === undefined ? cur.description : d.description || null, updatedAt: new Date() }).where(eq(P.id, id)).returning();
  await audit(req, 'shop.product.update', { entity: 'shop_product', entityId: id, schoolId: p.schoolId, details: { fields: Object.keys(d), price: d.price } });
  res.json({ product: pub(p) });
}));

shopRouter.post('/admin/products/:id/file', adminOnly, upload.single('file'), ah(async (req, res) => {
  const file = req.file; if (!file) throw badRequest('Ajoutez le fichier PDF.');
  try {
    const { id } = parse(z.object({ id: uuid }), req.params);
    const [cur] = await db.select().from(P).where(eq(P.id, id)); if (!cur) throw notFound('Document introuvable.'); scope(req.user!, cur);
    if (!isPdf(file.path)) throw badRequest("Ce fichier n'est pas un PDF valide.");
    await persist('shop', file.filename, 'application/pdf');
    await db.update(P).set({ storageKey: file.filename, fileName: file.originalname.slice(0, 200), sizeBytes: file.size, updatedAt: new Date() }).where(eq(P.id, id));
    if (!cur.storageKey.startsWith('sample-')) await rm(cur.storageKey);
    await audit(req, 'shop.product.file', { entity: 'shop_product', entityId: id, schoolId: cur.schoolId });
    res.json({ ok: true });
  } catch (e) { await rm(file.filename); throw e; }
}));

shopRouter.get('/admin/products/:id/file', adminOnly, ah(async (req, res) => {
  const { id } = parse(z.object({ id: uuid }), req.params);
  const [p] = await db.select().from(P).where(eq(P.id, id)); if (!p) throw notFound('Document introuvable.'); scope(req.user!, p);
  await sendFile(res, p);
}));

shopRouter.delete('/admin/products/:id', adminOnly, ah(async (req, res) => {
  const { id } = parse(z.object({ id: uuid }), req.params);
  const [p] = await db.select().from(P).where(eq(P.id, id)); if (!p) throw notFound('Document introuvable.'); scope(req.user!, p);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(PU).where(eq(PU.productId, id));
  if (n > 0) { await db.update(P).set({ active: false, updatedAt: new Date() }).where(eq(P.id, id)); await audit(req, 'shop.product.hide', { entity: 'shop_product', entityId: id, schoolId: p.schoolId }); return res.json({ deleted: false, hidden: true }); }
  await db.delete(P).where(eq(P.id, id)); if (!p.storageKey.startsWith('sample-')) await rm(p.storageKey);
  await audit(req, 'shop.product.delete', { entity: 'shop_product', entityId: id, schoolId: p.schoolId, details: { title: p.title } });
  res.json({ deleted: true });
}));
