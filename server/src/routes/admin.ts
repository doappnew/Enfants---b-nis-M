import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, notFound, parse } from '../lib/errors.js';
import { assertSchool, requirePerm } from '../middleware/auth.js';
import { audit } from '../lib/audit.js';

export const adminRouter = Router();
const uuid = z.string().uuid();

function scope(req: Express.Request, col: unknown, schoolId?: string) {
  const ids = req.user!.schoolIds;
  if (schoolId) { assertSchool(req.user!, schoolId); return sql`${col} = ${schoolId}`; }
  if (ids === null) return sql`true`;
  return ids.length ? sql`${col} in ${ids}` : sql`false`;
}

/** Tableau de bord : uniquement des chiffres réels calculés sur la base. */
adminRouter.get('/stats', requirePerm('students.read'), ah(async (req, res) => {
  const { schoolId } = parse(z.object({ schoolId: uuid.optional() }), req.query);
  const sStu = scope(req, schema.students.schoolId, schoolId);
  const [tot] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.students).where(and(sStu, eq(schema.students.status, 'ACTIF')));
  const byOrder = await db.select({ order: schema.levels.order, n: sql<number>`count(*)::int` }).from(schema.enrollments)
    .innerJoin(schema.classes, eq(schema.classes.id, schema.enrollments.classId))
    .innerJoin(schema.levels, eq(schema.levels.id, schema.classes.levelId))
    .where(and(scope(req, schema.enrollments.schoolId, schoolId), inArray(schema.enrollments.status, ['ACTIVE', 'REDOUBLEMENT'])))
    .groupBy(schema.levels.order);
  const byClass = await db.select({ classId: schema.classes.id, name: schema.classes.name, capacity: schema.classes.capacity, n: sql<number>`count(${schema.enrollments.id})::int` })
    .from(schema.classes)
    .leftJoin(schema.enrollments, and(eq(schema.enrollments.classId, schema.classes.id), inArray(schema.enrollments.status, ['ACTIVE', 'REDOUBLEMENT'])))
    .where(and(scope(req, schema.classes.schoolId, schoolId), eq(schema.classes.archived, false)))
    .groupBy(schema.classes.id).orderBy(schema.classes.name);
  const [parents] = await db.select({ n: sql<number>`count(distinct ${schema.parentStudents.parentId})::int` }).from(schema.parentStudents)
    .innerJoin(schema.students, eq(schema.students.id, schema.parentStudents.studentId)).where(sStu);
  const [teachers] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.teachers).where(scope(req, schema.teachers.schoolId, schoolId));
  const apps = await db.select({ status: schema.applications.status, n: sql<number>`count(*)::int` }).from(schema.applications)
    .where(and(scope(req, schema.applications.schoolId, schoolId), sql`${schema.applications.status} <> 'BROUILLON'`)).groupBy(schema.applications.status);
  const [recent] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.applications)
    .where(and(scope(req, schema.applications.schoolId, schoolId), sql`${schema.applications.submittedAt} > now() - interval '30 days'`));
  const appCount = Object.fromEntries(apps.map((a) => [a.status, a.n]));
  res.json({
    students: tot.n, byOrder, byClass, parents: parents.n, teachers: teachers.n,
    applications: appCount, pendingApplications: (appCount.EN_ATTENTE ?? 0) + (appCount.EN_COURS_EXAMEN ?? 0),
    newApplications30d: recent.n,
    // Les indicateurs financiers et pédagogiques seront ajoutés avec les phases 2 et 3 (aucune donnée fictive affichée).
    finance: null, pedagogy: null,
  });
}));

/**
 * Vue d'ensemble du réseau d'écoles : un tableau par établissement accessible (jamais les autres).
 * Les chiffres financiers (année en cours, factures émises non annulées) ne sont fournis qu'avec la permission finance.read.
 */
adminRouter.get('/network', requirePerm('students.read'), ah(async (req, res) => {
  const ids = req.user!.schoolIds;
  const schools = await db.select({ id: schema.schools.id, code: schema.schools.code, name: schema.schools.name, city: schema.schools.city, active: schema.schools.active }).from(schema.schools)
    .where(scope(req, schema.schools.id, undefined)).orderBy(schema.schools.name);
  if (!schools.length) return res.json({ schools: [], totals: null, finance: false });
  const list = schools.map((s) => s.id);
  const rows = async <T,>(q: ReturnType<typeof sql>) => (await db.execute(q)).rows as T[];
  const [stu, cls, tea, app] = await Promise.all([
    rows<{ k: string; n: number }>(sql`select school_id k, count(*)::int n from enrollments where status in ('ACTIVE','REDOUBLEMENT') and school_id in ${list} group by 1`),
    rows<{ k: string; n: number }>(sql`select school_id k, count(*)::int n from classes where archived = false and school_id in ${list} group by 1`),
    rows<{ k: string; n: number }>(sql`select school_id k, count(*)::int n from teachers where school_id in ${list} group by 1`),
    rows<{ k: string; n: number }>(sql`select school_id k, count(*)::int n from applications where status in ('EN_ATTENTE','EN_COURS_EXAMEN') and school_id in ${list} group by 1`),
  ]);
  const withFinance = req.user!.perms.has('finance.read');
  let billed: { k: string; n: number }[] = [], outstanding: { k: string; n: number }[] = [], overdue: { k: string; n: number }[] = [];
  if (withFinance) {
    const base = sql`from invoices i join school_years y on y.id = i.school_year_id and y.current = true where i.status in ('EMISE','PARTIELLE','PAYEE') and i.school_id in ${list}`;
    [billed, outstanding, overdue] = await Promise.all([
      rows<{ k: string; n: number }>(sql`select i.school_id k, coalesce(sum(i.total),0)::int n ${base} group by 1`),
      rows<{ k: string; n: number }>(sql`select i.school_id k, coalesce(sum(case when t.kind in ('DEBIT','REMBOURSEMENT','CORRECTION') then t.amount else -t.amount end),0)::int n from payment_transactions t join invoices i on i.id = t.invoice_id join school_years y on y.id = i.school_year_id and y.current = true where i.status in ('EMISE','PARTIELLE','PAYEE') and i.school_id in ${list} group by 1`),
      rows<{ k: string; n: number }>(sql`select i.school_id k, count(*)::int n ${base} and i.status in ('EMISE','PARTIELLE') and i.due_date < current_date group by 1`),
    ]);
  }
  const m = (a: { k: string; n: number }[], id: string) => a.find((x) => x.k === id)?.n ?? 0;
  const out = schools.map((s) => { const b = m(billed, s.id), o = m(outstanding, s.id); return { ...s, students: m(stu, s.id), classes: m(cls, s.id), teachers: m(tea, s.id), pendingApplications: m(app, s.id),
    finance: withFinance ? { billed: b, outstanding: o, collected: b - o, overdueInvoices: m(overdue, s.id) } : null }; });
  const sum = (f: (s: (typeof out)[number]) => number) => out.reduce((t, s) => t + f(s), 0);
  res.json({ schools: out, finance: withFinance, scope: ids === null ? 'all' : 'some',
    totals: { students: sum((s) => s.students), classes: sum((s) => s.classes), teachers: sum((s) => s.teachers), pendingApplications: sum((s) => s.pendingApplications),
      finance: withFinance ? { billed: sum((s) => s.finance!.billed), outstanding: sum((s) => s.finance!.outstanding), collected: sum((s) => s.finance!.collected), overdueInvoices: sum((s) => s.finance!.overdueInvoices) } : null } });
}));

adminRouter.get('/audit', requirePerm('audit.read'), ah(async (req, res) => {
  const q = parse(z.object({ schoolId: uuid.optional(), page: z.coerce.number().int().min(1).default(1), action: z.string().max(60).optional() }), req.query);
  const conds = [scope(req, schema.auditLogs.schoolId, q.schoolId)];
  if (q.action) conds.push(sql`${schema.auditLogs.action} like ${q.action.replace(/[%_]/g, '') + '%'}`);
  const rows = await db.select({
    id: schema.auditLogs.id, action: schema.auditLogs.action, entity: schema.auditLogs.entity, entityId: schema.auditLogs.entityId,
    details: schema.auditLogs.details, createdAt: schema.auditLogs.createdAt,
    user: sql<string | null>`(select u.first_name || ' ' || u.last_name from users u where u.id = audit_logs.user_id)`,
  }).from(schema.auditLogs).where(and(...conds)).orderBy(desc(schema.auditLogs.createdAt)).limit(50).offset((q.page - 1) * 50);
  res.json({ logs: rows, page: q.page });
}));

/* ─── Notifications de l'utilisateur connecté ─── */
export const notificationsRouter = Router();
notificationsRouter.get('/', ah(async (req, res) => {
  const rows = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, req.user!.id)).orderBy(desc(schema.notifications.createdAt)).limit(50);
  res.json({ notifications: rows, unread: rows.filter((r) => !r.readAt).length });
}));
notificationsRouter.post('/:id/read', ah(async (req, res) => {
  const r = await db.update(schema.notifications).set({ readAt: new Date() })
    .where(and(eq(schema.notifications.id, req.params.id), eq(schema.notifications.userId, req.user!.id))).returning({ id: schema.notifications.id });
  if (!r.length) throw notFound();
  res.json({ ok: true });
}));
notificationsRouter.post('/read-all', ah(async (req, res) => {
  await db.update(schema.notifications).set({ readAt: new Date() }).where(and(eq(schema.notifications.userId, req.user!.id), sql`${schema.notifications.readAt} is null`));
  res.json({ ok: true });
}));

/* ─── Contenu de la vitrine (actualités, événements, témoignages) ─── */
export const contentRouter = Router();
const ann = z.object({
  title: z.string().trim().min(2).max(200), body: z.string().trim().min(2).max(5000),
  kind: z.enum(['ACTUALITE', 'EVENEMENT', 'RESULTAT', 'TEMOIGNAGE']).default('ACTUALITE'),
  schoolId: uuid.optional().nullable(), imageUrl: z.string().url().max(500).optional().nullable(),
  published: z.boolean().default(false), eventDate: z.string().datetime().optional().nullable(),
});
contentRouter.get('/announcements', requirePerm('content.manage'), ah(async (req, res) => {
  const ids = req.user!.schoolIds;
  const where = ids === null ? undefined : ids.length ? sql`${schema.announcements.schoolId} in ${ids} or ${schema.announcements.schoolId} is null` : sql`${schema.announcements.schoolId} is null`;
  res.json({ announcements: await db.select().from(schema.announcements).where(where).orderBy(desc(schema.announcements.createdAt)).limit(100) });
}));
contentRouter.post('/announcements', requirePerm('content.manage'), ah(async (req, res) => {
  const d = parse(ann, req.body);
  if (d.schoolId) assertSchool(req.user!, d.schoolId); else if (req.user!.schoolIds !== null) assertSchool(req.user!, null);
  const [a] = await db.insert(schema.announcements).values({ ...d, eventDate: d.eventDate ? new Date(d.eventDate) : null, createdBy: req.user!.id }).returning();
  await audit(req, 'announcement.create', { entity: 'announcement', entityId: a.id, schoolId: d.schoolId });
  res.status(201).json({ announcement: a });
}));
contentRouter.patch('/announcements/:id', requirePerm('content.manage'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.announcements).where(eq(schema.announcements.id, req.params.id));
  if (!cur) throw notFound();
  if (cur.schoolId) assertSchool(req.user!, cur.schoolId); else if (req.user!.schoolIds !== null) assertSchool(req.user!, null);
  const d = parse(ann.partial(), req.body);
  const [a] = await db.update(schema.announcements).set({ ...d, eventDate: d.eventDate === undefined ? undefined : d.eventDate ? new Date(d.eventDate) : null }).where(eq(schema.announcements.id, cur.id)).returning();
  await audit(req, 'announcement.update', { entity: 'announcement', entityId: a.id, schoolId: a.schoolId });
  res.json({ announcement: a });
}));
contentRouter.delete('/announcements/:id', requirePerm('content.manage'), ah(async (req, res) => {
  const [cur] = await db.select().from(schema.announcements).where(eq(schema.announcements.id, req.params.id));
  if (!cur) throw notFound();
  if (cur.schoolId) assertSchool(req.user!, cur.schoolId); else if (req.user!.schoolIds !== null) assertSchool(req.user!, null);
  await db.delete(schema.announcements).where(eq(schema.announcements.id, cur.id));
  await audit(req, 'announcement.delete', { entity: 'announcement', entityId: cur.id, schoolId: cur.schoolId });
  res.json({ ok: true });
}));
