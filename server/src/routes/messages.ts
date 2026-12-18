import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db, schema } from '../db/index.js';
import { ah, badRequest, forbidden, notFound, parse } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { canAccessSchool, type AuthUser } from '../middleware/auth.js';
import { assertClassAccess, loadClass, parentUserIdsOfStudents, teacherOf } from '../lib/access.js';

/**
 * Messagerie parents ↔ école. Règles :
 * - un parent n'écrit qu'au personnel de l'école de ses enfants (direction, secrétariat, comptabilité) et aux enseignants de leurs classes ;
 * - le personnel n'écrit qu'aux parents des élèves dont il a la charge (un enseignant : ses classes) ;
 * - jamais de parent à parent ; l'e-mail et le téléphone ne sont jamais exposés ; une conversation n'est lisible que par ses deux participants.
 */
export const messagesRouter = Router();
const U = schema.users;
const uuid = z.string().uuid();

type Contact = { id: string; name: string; label: string };
const fullName = (u: { firstName: string; lastName: string }) => `${u.firstName} ${u.lastName}`.trim() || 'Parent';
const homeOf = (role: string) => (role === 'PARENT' ? '/parent/messages' : role === 'ENSEIGNANT' ? '/enseignant/messages' : '/admin/messages');

/** Classes (année en cours) des enfants d'un parent. */
async function childrenClasses(userId: string) {
  return db.select({ studentId: schema.students.id, studentName: sql<string>`${schema.students.firstName}`, classId: schema.classes.id, className: schema.classes.name, schoolId: schema.classes.schoolId, mainTeacherId: schema.classes.mainTeacherId })
    .from(schema.parents).innerJoin(schema.parentStudents, eq(schema.parentStudents.parentId, schema.parents.id))
    .innerJoin(schema.students, eq(schema.students.id, schema.parentStudents.studentId))
    .innerJoin(schema.enrollments, and(eq(schema.enrollments.studentId, schema.students.id), eq(schema.enrollments.status, 'ACTIVE')))
    .innerJoin(schema.classes, eq(schema.classes.id, schema.enrollments.classId))
    .innerJoin(schema.schoolYears, and(eq(schema.schoolYears.id, schema.classes.schoolYearId), eq(schema.schoolYears.current, true)))
    .where(eq(schema.parents.userId, userId));
}

async function parentContacts(userId: string): Promise<Contact[]> {
  const kids = await childrenClasses(userId);
  if (!kids.length) return [];
  const schoolIds = [...new Set(kids.map((k) => k.schoolId))];
  const out = new Map<string, Contact>();
  const staff = await db.select({ id: U.id, firstName: U.firstName, lastName: U.lastName, role: U.role }).from(U)
    .where(and(eq(U.active, true), inArray(U.role, ['DIRECTEUR', 'SECRETAIRE', 'COMPTABLE', 'ADMINISTRATEUR']),
      or(inArray(U.schoolId, schoolIds), sql`exists (select 1 from user_schools us where us.user_id = ${U.id} and us.school_id in ${schoolIds})`)));
  const ROLE: Record<string, string> = { DIRECTEUR: 'Direction', SECRETAIRE: 'Secrétariat', COMPTABLE: 'Comptabilité', ADMINISTRATEUR: 'Administration' };
  for (const s of staff) out.set(s.id, { id: s.id, name: fullName(s), label: ROLE[s.role] ?? s.role });
  const classIds = kids.map((k) => k.classId);
  const teachers = await db.select({ id: U.id, firstName: U.firstName, lastName: U.lastName, tid: schema.teachers.id }).from(schema.teachers).innerJoin(U, eq(U.id, schema.teachers.userId))
    .where(and(eq(U.active, true), or(
      sql`${schema.teachers.id} in (select main_teacher_id from classes where id in ${classIds} and main_teacher_id is not null)`,
      sql`${schema.teachers.id} in (select teacher_id from class_subjects where class_id in ${classIds} and teacher_id is not null)`)));
  for (const t of teachers) out.set(t.id, { id: t.id, name: fullName(t), label: 'Enseignant(e)' });
  return [...out.values()].sort((a, b) => a.label.localeCompare(b.label) || a.name.localeCompare(b.name));
}

/** Le personnel a-t-il la charge d'au moins un enfant de ce parent ? */
async function staffMayWriteToParent(user: AuthUser, parentUserId: string) {
  for (const k of await childrenClasses(parentUserId)) {
    if (!canAccessSchool(user, k.schoolId)) continue;
    if (user.role !== 'ENSEIGNANT') return true;
    try { await assertClassAccess(user, await loadClass(k.classId)); return true; } catch { /* classe suivante */ }
  }
  return false;
}

/** Classes et élèves que l'expéditeur (personnel) peut cibler. */
messagesRouter.get('/targets', ah(async (req, res) => {
  const u = req.user!; if (u.role === 'PARENT' || !u.perms.has('messages.send')) throw forbidden();
  let classes = await db.select({ order: sql<string>`(select l."order" from levels l where l.id = classes.level_id)`, id: schema.classes.id, name: schema.classes.name, schoolId: schema.classes.schoolId, mainTeacherId: schema.classes.mainTeacherId }).from(schema.classes)
    .innerJoin(schema.schoolYears, and(eq(schema.schoolYears.id, schema.classes.schoolYearId), eq(schema.schoolYears.current, true))).where(eq(schema.classes.archived, false));
  classes = classes.filter((c) => canAccessSchool(u, c.schoolId));
  if (u.role === 'ENSEIGNANT') {
    const t = await teacherOf(u.id); if (!t) return res.json({ classes: [] });
    const taught = new Set((await db.select({ c: schema.classSubjects.classId }).from(schema.classSubjects).where(eq(schema.classSubjects.teacherId, t.id))).map((r) => r.c));
    classes = classes.filter((c) => c.mainTeacherId === t.id || taught.has(c.id));
  }
  const ids = classes.map((c) => c.id);
  const kids = ids.length ? await db.select({ classId: schema.enrollments.classId, id: schema.students.id, firstName: schema.students.firstName, lastName: schema.students.lastName }).from(schema.enrollments)
    .innerJoin(schema.students, eq(schema.students.id, schema.enrollments.studentId)).where(and(inArray(schema.enrollments.classId, ids), eq(schema.enrollments.status, 'ACTIVE'))) : [];
  res.json({ classes: classes.map((c) => ({ id: c.id, name: c.name, order: c.order, students: kids.filter((k) => k.classId === c.id).map((k) => ({ id: k.id, name: `${k.firstName} ${k.lastName}` })).sort((a, b) => a.name.localeCompare(b.name)) })).sort((a, b) => a.name.localeCompare(b.name)) });
}));

messagesRouter.get('/contacts', ah(async (req, res) => {
  if (req.user!.role !== 'PARENT') throw forbidden();
  res.json({ contacts: await parentContacts(req.user!.id) });
}));

messagesRouter.get('/unread-count', ah(async (req, res) => {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.messages).where(and(eq(schema.messages.recipientId, req.user!.id), isNull(schema.messages.readAt), eq(schema.messages.archived, false)));
  res.json({ unread: r.n });
}));

messagesRouter.get('/', ah(async (req, res) => {
  const { box } = parse(z.object({ box: z.enum(['inbox', 'sent']).default('inbox') }), req.query);
  const me = req.user!.id; const M = schema.messages;
  const other = box === 'inbox' ? M.senderId : M.recipientId;
  const rows = await db.select({ id: M.id, threadId: M.threadId, subject: M.subject, body: M.body, readAt: M.readAt, createdAt: M.createdAt, classId: M.classId, otherFirst: U.firstName, otherLast: U.lastName })
    .from(M).innerJoin(U, eq(U.id, other)).where(and(box === 'inbox' ? eq(M.recipientId, me) : eq(M.senderId, me), eq(M.archived, false))).orderBy(desc(M.createdAt)).limit(200);
  res.json({ messages: rows.map((r) => ({ id: r.id, threadId: r.threadId ?? r.id, subject: r.subject, preview: r.body.slice(0, 120), unread: box === 'inbox' && !r.readAt, createdAt: r.createdAt, group: !!r.classId, other: fullName({ firstName: r.otherFirst, lastName: r.otherLast }) })) });
}));

/** Conversation complète (uniquement les messages dont l'utilisateur est expéditeur ou destinataire). Marque comme lu. */
messagesRouter.get('/:id', ah(async (req, res) => {
  const id = parse(uuid, req.params.id); const me = req.user!.id; const M = schema.messages;
  const [m] = await db.select().from(M).where(and(eq(M.id, id), or(eq(M.senderId, me), eq(M.recipientId, me))));
  if (!m) throw notFound('Message introuvable.');
  const thread = m.threadId ?? m.id;
  const rows = await db.select({ m: M, f: U.firstName, l: U.lastName }).from(M).innerJoin(U, eq(U.id, M.senderId))
    .where(and(or(eq(M.id, thread), eq(M.threadId, thread)), or(eq(M.senderId, me), eq(M.recipientId, me)))).orderBy(M.createdAt);
  await db.update(M).set({ readAt: new Date() }).where(and(inArray(M.id, rows.map((r) => r.m.id)), eq(M.recipientId, me), isNull(M.readAt)));
  res.json({ subject: rows[0]?.m.subject ?? m.subject, threadId: thread, messages: rows.map((r) => ({ id: r.m.id, mine: r.m.senderId === me, from: fullName({ firstName: r.f, lastName: r.l }), body: r.m.body, createdAt: r.m.createdAt })) });
}));

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('user'), userId: uuid }),
  z.object({ kind: z.literal('student'), studentId: uuid }),
  z.object({ kind: z.literal('class'), classId: uuid }),
]);
messagesRouter.post('/', ah(async (req, res) => {
  const u = req.user!;
  if (u.role !== 'PARENT' && !u.perms.has('messages.send')) throw forbidden();
  const d = parse(z.object({ to: target.optional(), replyTo: uuid.optional(), subject: z.string().trim().min(1).max(150).optional(), body: z.string().trim().min(1).max(5000) }), req.body);
  const M = schema.messages;
  let threadId: string | null = null; let subject = d.subject ?? ''; let to = d.to;
  if (d.replyTo) {
    const [orig] = await db.select().from(M).where(and(eq(M.id, d.replyTo), or(eq(M.senderId, u.id), eq(M.recipientId, u.id))));
    if (!orig) throw notFound('Message introuvable.');
    threadId = orig.threadId ?? orig.id; subject = orig.subject.startsWith('Re : ') ? orig.subject : `Re : ${orig.subject}`;
    const otherId = orig.senderId === u.id ? orig.recipientId : orig.senderId;
    if (!otherId) throw badRequest('Réponse impossible.');
    to = { kind: 'user', userId: otherId };
  }
  if (!to) throw badRequest('Indiquez le destinataire.');
  if (!subject) throw badRequest('Indiquez un objet.');

  let schoolId: string; let classId: string | null = null; let recipients: string[];
  if (u.role === 'PARENT') {
    if (to.kind !== 'user') throw forbidden('Vous pouvez écrire uniquement au personnel de l\'école.');
    const contacts = await parentContacts(u.id);
    if (!contacts.some((c) => c.id === to.userId)) throw forbidden("Ce destinataire n'est pas joignable depuis votre compte.");
    const [r] = await db.select({ schoolId: U.schoolId, id: U.id }).from(U).where(eq(U.id, to.userId));
    const kids = await childrenClasses(u.id);
    schoolId = r?.schoolId ?? kids[0].schoolId; recipients = [to.userId];
    if (!kids.some((k) => k.schoolId === schoolId)) schoolId = kids[0].schoolId;
  } else if (to.kind === 'user') {
    if (!(await staffMayWriteToParent(u, to.userId))) throw notFound('Destinataire introuvable.');
    recipients = [to.userId]; schoolId = (await childrenClasses(to.userId)).find((k) => canAccessSchool(u, k.schoolId))!.schoolId;
  } else if (to.kind === 'student') {
    const [en] = await db.select({ classId: schema.enrollments.classId, schoolId: schema.enrollments.schoolId }).from(schema.enrollments)
      .innerJoin(schema.schoolYears, and(eq(schema.schoolYears.id, schema.enrollments.schoolYearId), eq(schema.schoolYears.current, true)))
      .where(and(eq(schema.enrollments.studentId, to.studentId), eq(schema.enrollments.status, 'ACTIVE')));
    if (!en) throw notFound('Élève introuvable.');
    await assertClassAccess(u, await loadClass(en.classId));
    recipients = (await parentUserIdsOfStudents([to.studentId])).get(to.studentId) ?? []; schoolId = en.schoolId;
    if (!recipients.length) throw badRequest("Aucun parent n'est rattaché à cet élève.");
  } else {
    const cls = await loadClass(to.classId); await assertClassAccess(u, cls);
    const ids = (await db.select({ s: schema.enrollments.studentId }).from(schema.enrollments).where(and(eq(schema.enrollments.classId, cls.id), eq(schema.enrollments.status, 'ACTIVE')))).map((r) => r.s);
    const map = await parentUserIdsOfStudents(ids); recipients = [...new Set([...map.values()].flat())]; schoolId = cls.schoolId; classId = cls.id;
    if (!recipients.length) throw badRequest("Aucun parent n'est rattaché aux élèves de cette classe.");
  }
  recipients = recipients.filter((r) => r !== u.id);
  const rows = await db.insert(M).values(recipients.map((r) => ({ schoolId, senderId: u.id, recipientId: r, classId, threadId, subject, body: d.body }))).returning({ id: M.id, recipientId: M.recipientId });
  const roles = new Map((await db.select({ id: U.id, role: U.role }).from(U).where(inArray(U.id, recipients))).map((r) => [r.id, r.role]));
  const [me] = await db.select({ firstName: U.firstName, lastName: U.lastName }).from(U).where(eq(U.id, u.id));
  await db.insert(schema.notifications).values(rows.map((r) => ({ userId: r.recipientId!, type: 'message.new', title: `Nouveau message de ${fullName(me)}`, body: subject, link: homeOf(roles.get(r.recipientId!) ?? 'PARENT') })));
  await audit(req, 'message.send', { entity: 'message', entityId: rows[0].id, schoolId, details: { recipients: recipients.length, group: !!classId } });
  res.status(201).json({ sent: rows.length, id: rows[0].id });
}));

/** Annonce aux familles (notification interne) : à tous les parents d'un établissement ou d'une classe. Réservé à la communication de l'école. */
messagesRouter.post('/broadcast', ah(async (req, res) => {
  const u = req.user!; if (!u.perms.has('content.manage')) throw forbidden();
  const d = parse(z.object({ schoolId: uuid, classId: uuid.optional(), title: z.string().trim().min(1).max(120), body: z.string().trim().max(1000).optional() }), req.body);
  if (!canAccessSchool(u, d.schoolId)) throw notFound();
  if (d.classId) { const c = await loadClass(d.classId); if (c.schoolId !== d.schoolId) throw notFound('Classe introuvable.'); }
  const sids = (await db.select({ s: schema.enrollments.studentId }).from(schema.enrollments).where(and(eq(schema.enrollments.schoolId, d.schoolId), eq(schema.enrollments.status, 'ACTIVE'), d.classId ? eq(schema.enrollments.classId, d.classId) : undefined))).map((r) => r.s);
  const users = [...new Set([...(await parentUserIdsOfStudents(sids)).values()].flat())];
  if (!users.length) throw badRequest('Aucun parent à notifier.');
  await db.insert(schema.notifications).values(users.map((id) => ({ userId: id, type: 'school.announcement', title: d.title, body: d.body ?? null, link: '/parent/notifications' })));
  await audit(req, 'notification.broadcast', { entity: 'school', entityId: d.schoolId, schoolId: d.schoolId, details: { recipients: users.length, classId: d.classId ?? null } });
  res.status(201).json({ sent: users.length });
}));
