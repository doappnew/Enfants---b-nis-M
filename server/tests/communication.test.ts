import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db/index.js';
import { app, closeDb, login, makeClass, makeEnrolledStudent, makeSchool, makeTeacher, makeUser, resetDb, viewer } from './helpers.js';
import { cell } from '../src/routes/exports.js';

type Agent = Awaited<ReturnType<typeof login>>;
let A: Awaited<ReturnType<typeof makeSchool>>, B: Awaited<ReturnType<typeof makeSchool>>;
let clsA: Awaited<ReturnType<typeof makeClass>>, clsA2: Awaited<ReturnType<typeof makeClass>>;
let dir: Agent, sec: Agent, cpt: Agent, tProf: Agent, tOther: Agent, p1: Agent, p2: Agent, p3: Agent, dirB: Agent;
let ids: Record<string, string> = {}; let s1: string, s2: string, s3: string;

// PNG minimal valide (1x1)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const bin = (res: request.Response, cb: (e: Error | null, b: Buffer) => void) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };

beforeAll(async () => {
  await resetDb();
  A = await makeSchool('ABO'); B = await makeSchool('COT');
  clsA = await makeClass(A.school.id, A.year.id, 'CM2', 'CM2 A'); clsA2 = await makeClass(A.school.id, A.year.id, 'CM1', 'CM1 A');
  const clsB = await makeClass(B.school.id, B.year.id, 'CM2', 'CM2 B');
  await makeUser('DIRECTEUR', 'dir@example.com', A.school.id); await makeUser('SECRETAIRE', 'sec@example.com', A.school.id); await makeUser('COMPTABLE', 'cpt@example.com', A.school.id); await makeUser('DIRECTEUR', 'dirb@example.com', B.school.id);
  const t1 = await makeTeacher('prof@example.com', A.school.id); const t2 = await makeTeacher('autre@example.com', A.school.id);
  await db.update(schema.classes).set({ mainTeacherId: t1.teacher.id }).where(eq(schema.classes.id, clsA.cls.id));
  await db.update(schema.classes).set({ mainTeacherId: t2.teacher.id }).where(eq(schema.classes.id, clsA2.cls.id));
  for (const e of ['p1', 'p2', 'p3']) await makeUser('PARENT', `${e}@example.com`, null);
  s1 = (await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: clsA.cls.id, parentEmail: 'p1@example.com', firstName: 'Ana' })).student.id;
  s2 = (await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: clsA2.cls.id, parentEmail: 'p2@example.com', firstName: 'Bob' })).student.id;
  s3 = (await makeEnrolledStudent({ schoolId: B.school.id, yearId: B.year.id, classId: clsB.cls.id, parentEmail: 'p3@example.com', firstName: 'Cleo' })).student.id;
  [dir, sec, cpt, tProf, tOther, p1, p2, p3, dirB] = await Promise.all(['dir', 'sec', 'cpt', 'prof', 'autre', 'p1', 'p2', 'p3', 'dirb'].map((n) => login(`${n}@example.com`)));
  const users = await db.select().from(schema.users); ids = Object.fromEntries(users.map((u) => [u.email!.split('@')[0], u.id]));
});
afterAll(async () => { await closeDb(); });

describe('messagerie', () => {
  it('un parent ne voit que le personnel de l\'école de son enfant', async () => {
    const c = (await p1.get('/api/messages/contacts')).body.contacts as { id: string; label: string }[];
    const got = new Set(c.map((x) => x.id));
    expect(got.has(ids.dir)).toBe(true); expect(got.has(ids.sec)).toBe(true); expect(got.has(ids.cpt)).toBe(true); expect(got.has(ids.prof)).toBe(true);
    expect(got.has(ids.autre)).toBe(false); // enseignant d'une autre classe
    expect(got.has(ids.dirb)).toBe(false); // autre école
    expect(got.has(ids.p2)).toBe(false); // jamais un autre parent
    expect(JSON.stringify(c)).not.toMatch(/@example/); // pas d'e-mail exposé
    expect((await dir.get('/api/messages/contacts')).status).toBe(403);
  });

  it('parent → enseignant, réponse, lecture et fil de discussion', async () => {
    const r = await p1.post('/api/messages').send({ to: { kind: 'user', userId: ids.prof }, subject: 'Devoirs', body: 'Bonjour, Ana a-t-elle des devoirs ?' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await tProf.get('/api/messages/unread-count')).body.unread).toBe(1);
    const inbox = (await tProf.get('/api/messages?box=inbox')).body.messages; expect(inbox).toHaveLength(1); expect(inbox[0]).toMatchObject({ subject: 'Devoirs', unread: true });
    const thread = (await tProf.get(`/api/messages/${inbox[0].id}`)).body; expect(thread.messages).toHaveLength(1);
    expect((await tProf.get('/api/messages/unread-count')).body.unread).toBe(0);
    const rep = await tProf.post('/api/messages').send({ replyTo: inbox[0].id, body: 'Oui, page 12.' }); expect(rep.status).toBe(201);
    const t2 = (await p1.get(`/api/messages/${(await p1.get('/api/messages?box=inbox')).body.messages[0].id}`)).body;
    expect(t2.subject).toBe('Devoirs'); expect(t2.messages.map((m: { mine: boolean }) => m.mine)).toEqual([true, false]);
    const notes = await db.select().from(schema.notifications).where(eq(schema.notifications.userId, ids.prof)); expect(notes.some((n) => n.type === 'message.new')).toBe(true);
  });

  it('refus : parent → parent, parent → personnel d\'une autre école, enseignant d\'une autre classe', async () => {
    const send = (a: Agent, userId: string) => a.post('/api/messages').send({ to: { kind: 'user', userId }, subject: 'x', body: 'y' });
    expect((await send(p1, ids.p2)).status).toBe(403);
    expect((await send(p1, ids.dirb)).status).toBe(403);
    expect((await send(p1, ids.autre)).status).toBe(403);
    expect((await p1.post('/api/messages').send({ to: { kind: 'class', classId: clsA.cls.id }, subject: 'x', body: 'y' })).status).toBe(403);
    expect((await send(tOther, ids.p1)).status).toBe(404); // l'enseignant d'une autre classe ne connaît pas ce parent
    expect((await send(dirB, ids.p1)).status).toBe(404); // direction d'une autre école
    expect((await send(cpt, ids.p1)).status).toBe(201); // comptabilité de la même école : oui
  });

  it('une conversation reste privée', async () => {
    const mid = (await p1.get('/api/messages?box=sent')).body.messages[0].id;
    expect((await p2.get(`/api/messages/${mid}`)).status).toBe(404);
    expect((await dir.get(`/api/messages/${mid}`)).status).toBe(404); // même la direction ne lit pas la conversation d'un enseignant
    expect((await p2.post('/api/messages').send({ replyTo: mid, body: 'intrusion' })).status).toBe(404);
  });

  it('personnel → parents d\'un élève ou de toute une classe ; l\'enseignant reste dans ses classes', async () => {
    const t = (await tProf.get('/api/messages/targets')).body.classes as { id: string; students: { id: string }[] }[];
    expect(t.map((c) => c.id)).toEqual([clsA.cls.id]);
    expect((await tOther.get('/api/messages/targets')).body.classes.map((c: { id: string }) => c.id)).toEqual([clsA2.cls.id]);
    expect((await sec.get('/api/messages/targets')).body.classes).toHaveLength(2);
    const before = (await p1.get('/api/messages/unread-count')).body.unread;
    expect((await tProf.post('/api/messages').send({ to: { kind: 'class', classId: clsA.cls.id }, subject: 'Sortie', body: 'Sortie jeudi.' })).status).toBe(201);
    expect((await p1.get('/api/messages/unread-count')).body.unread).toBe(before + 1);
    expect((await p2.get('/api/messages/unread-count')).body.unread).toBe(0);
    expect((await tProf.post('/api/messages').send({ to: { kind: 'class', classId: clsA2.cls.id }, subject: 'x', body: 'y' })).status).toBe(403);
    expect((await tProf.post('/api/messages').send({ to: { kind: 'student', studentId: s2 }, subject: 'x', body: 'y' })).status).toBe(403);
    expect((await dirB.post('/api/messages').send({ to: { kind: 'class', classId: clsA.cls.id }, subject: 'x', body: 'y' })).status).toBe(404);
    expect((await sec.post('/api/messages').send({ to: { kind: 'student', studentId: s2 }, subject: 'RDV', body: 'Merci de passer.' })).status).toBe(201);
    expect((await p2.get('/api/messages?box=inbox')).body.messages).toHaveLength(1);
    expect((await p3.get('/api/messages?box=inbox')).body.messages).toHaveLength(0);
  });

  it('validation et journal sans contenu', async () => {
    expect((await p1.post('/api/messages').send({ to: { kind: 'user', userId: ids.dir }, subject: '', body: 'y' })).status).toBe(400);
    expect((await p1.post('/api/messages').send({ to: { kind: 'user', userId: ids.dir }, subject: 's', body: 'x'.repeat(5001) })).status).toBe(400);
    expect((await request(app).get('/api/messages')).status).toBe(401);
    const a = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'message.send'));
    expect(a.length).toBeGreaterThan(0); expect(JSON.stringify(a)).not.toContain('page 12');
  });

  it('annonce aux familles', async () => {
    expect((await cpt.post('/api/messages/broadcast').send({ schoolId: A.school.id, title: 'x' })).status).toBe(403);
    expect((await dirB.post('/api/messages/broadcast').send({ schoolId: A.school.id, title: 'x' })).status).toBe(404);
    const r = await sec.post('/api/messages/broadcast').send({ schoolId: A.school.id, title: 'Rentrée le 7 septembre', body: 'Merci de votre confiance.' });
    expect(r.status).toBe(201); expect(r.body.sent).toBe(2); // p1 et p2, pas p3 (autre école)
    expect((await db.select().from(schema.notifications).where(eq(schema.notifications.userId, ids.p3))).some((n) => n.type === 'school.announcement')).toBe(false);
    expect((await sec.post('/api/messages/broadcast').send({ schoolId: A.school.id, classId: clsA.cls.id, title: 'Classe A' })).body.sent).toBe(1);
  });
});

describe('galerie et protection des mineurs', () => {
  let mid: string;
  const up = (a: Agent, f: Record<string, string>, buf: Buffer = PNG, name = 'p.png', type = 'image/png') => {
    let r = a.post('/api/content/media').field('schoolId', A.school.id); for (const [k, v] of Object.entries(f)) r = r.field(k, v);
    return r.attach('file', buf, { filename: name, contentType: type });
  };
  it('refuse faux formats, publication sans autorisation, et rôle sans droit', async () => {
    expect((await up(sec, {}, Buffer.from('<script>alert(1)</script>'), 'x.png')).status).toBe(400);
    expect((await up(sec, {}, Buffer.from('MZ binaire'), 'x.exe', 'application/x-msdownload')).status).toBe(400);
    expect((await up(sec, { publicVisible: 'true' })).status).toBe(400); // enfants visibles, pas d'autorisation
    expect((await up(cpt, {})).status).toBe(403);
    expect((await up(dirB, {})).status).toBe(403);
  });
  it('cycle de vie : privé → autorisation attestée → public → retrait automatique', async () => {
    const r = await up(sec, { caption: 'Fête de l\'école' }); expect(r.status).toBe(201); mid = r.body.media.id;
    const v = await viewer();
    expect((await request(app).get(`/api/public/gallery/${mid}/file`)).status).toBe(404); // privé
    expect((await v.get('/api/public/gallery')).body.media).toHaveLength(0);
    expect((await sec.get(`/api/content/media/${mid}/file`)).status).toBe(200);
    expect((await dirB.get(`/api/content/media/${mid}/file`)).status).toBe(404);
    expect((await sec.patch(`/api/content/media/${mid}`).send({ publicVisible: true })).status).toBe(400);
    expect((await sec.patch(`/api/content/media/${mid}`).send({ consentVerified: true, publicVisible: true })).status).toBe(200);
    const pub = await request(app).get(`/api/public/gallery/${mid}/file`).buffer(true).parse(bin);
    expect(pub.status).toBe(200); expect(pub.headers['content-type']).toBe('image/png'); expect(pub.headers['x-content-type-options']).toBe('nosniff'); expect((pub.body as Buffer).equals(PNG)).toBe(true);
    const list = (await v.get('/api/public/gallery?school=ABO')).body.media; expect(list).toHaveLength(1); expect(JSON.stringify(list)).not.toMatch(/storage|uploadedBy|consent/);
    expect((await v.get('/api/public/gallery?school=COT')).body.media).toHaveLength(0);
    // retirer l'autorisation retire aussitôt la publication
    const r2 = await sec.patch(`/api/content/media/${mid}`).send({ consentVerified: false }); expect(r2.body.media.publicVisible).toBe(false);
    expect((await request(app).get(`/api/public/gallery/${mid}/file`)).status).toBe(404);
  });
  it('un média sans enfant est publiable sans attestation ; suppression efface le fichier', async () => {
    const r = await up(sec, { containsMinors: 'false', publicVisible: 'true' }); expect(r.status).toBe(201);
    expect((await request(app).get(`/api/public/gallery/${r.body.media.id}/file`)).status).toBe(200);
    const [row] = await db.select().from(schema.media).where(eq(schema.media.id, r.body.media.id)); const file = `${process.env.STORAGE_DIR ?? './storage'}/media/${row.storageKey}`;
    expect((await sec.delete(`/api/content/media/${r.body.media.id}`)).status).toBe(200);
    expect(fs.existsSync(file)).toBe(false); expect((await request(app).get(`/api/public/gallery/${r.body.media.id}/file`)).status).toBe(404);
  });
  it('audit des opérations sur les médias', async () => {
    const acts = (await db.select().from(schema.auditLogs)).map((a) => a.action); for (const a of ['media.upload', 'media.update', 'media.delete']) expect(acts).toContain(a);
  });
});

describe('exports Excel et PDF', () => {
  it('élèves : droits, cloisonnement, contenu', async () => {
    const q = `schoolId=${A.school.id}`;
    expect((await request(app).get(`/api/exports/students.xlsx?${q}`)).status).toBe(401);
    expect((await p1.get(`/api/exports/students.xlsx?${q}`)).status).toBe(403);
    expect((await dirB.get(`/api/exports/students.xlsx?${q}`)).status).toBe(403); // autre école
    expect((await tOther.get(`/api/exports/students.xlsx?${q}&classId=${clsA.cls.id}`)).status).toBe(403); // sans permission students.read
    const r = await sec.get(`/api/exports/students.xlsx?${q}`).buffer(true).parse(bin);
    expect(r.status).toBe(200); expect(r.headers['content-type']).toMatch(/spreadsheetml/); expect(r.headers['cache-control']).toBe('no-store');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.body as never); const ws = wb.worksheets[0];
    expect(ws.rowCount).toBe(3); expect(ws.getRow(1).getCell(2).value).toBe('Nom'); expect(JSON.stringify(ws.getSheetValues())).toContain('Ana');
    const one = await sec.get(`/api/exports/students.xlsx?${q}&classId=${clsA.cls.id}`).buffer(true).parse(bin); const w2 = new ExcelJS.Workbook(); await w2.xlsx.load(one.body as never); expect(w2.worksheets[0].rowCount).toBe(2);
    const pdf = await sec.get(`/api/exports/students.pdf?${q}`).buffer(true).parse(bin); expect(pdf.status).toBe(200); expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, 'export.students'))).length).toBe(3);
  });
  it('finances : réservé à la comptabilité ; chiffres cohérents', async () => {
    await cpt.post('/api/finance/fees').send({ schoolId: A.school.id, schoolYearId: A.year.id, levelId: clsA.level.id, label: 'Scolarité', kind: 'SCOLARITE', amount: 100000 });
    await cpt.post('/api/finance/invoices/generate').send({ classId: clsA.cls.id });
    const inv = (await cpt.get(`/api/finance/invoices?schoolId=${A.school.id}`)).body.invoices as { id: string }[];
    await cpt.post('/api/finance/invoices/issue').send({ invoiceIds: inv.map((i) => i.id) });
    expect((await cpt.post(`/api/finance/invoices/${inv[0].id}/payments`).send({ amount: 40000, method: 'ESPECES' })).status).toBe(201);
    const q = `schoolId=${A.school.id}&schoolYearId=${A.year.id}`;
    expect((await sec.get(`/api/exports/finance.xlsx?${q}`)).status).toBe(403);
    expect((await dirB.get(`/api/exports/finance.xlsx?${q}`)).status).toBe(403);
    const r = await cpt.get(`/api/exports/finance.xlsx?${q}`).buffer(true).parse(bin); expect(r.status).toBe(200);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.body as never);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Factures', 'Paiements']);
    const f = wb.getWorksheet('Factures')!; expect(f.rowCount).toBe(2); expect([f.getRow(2).getCell(6).value, f.getRow(2).getCell(7).value, f.getRow(2).getCell(8).value]).toEqual([100000, 40000, 60000]);
    expect(wb.getWorksheet('Paiements')!.getRow(2).getCell(6).value).toBe(40000);
    const pdf = await cpt.get(`/api/exports/finance.pdf?${q}`).buffer(true).parse(bin); expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
  });
  it('présences : enseignant limité à ses classes', async () => {
    const q = `from=2026-09-01&to=2026-12-31`;
    expect((await tProf.get(`/api/exports/attendance.xlsx?classId=${clsA.cls.id}&${q}`)).status).toBe(200);
    expect((await tProf.get(`/api/exports/attendance.xlsx?classId=${clsA2.cls.id}&${q}`)).status).toBe(403);
    expect((await p1.get(`/api/exports/attendance.xlsx?classId=${clsA.cls.id}&${q}`)).status).toBe(403);
  });
  it('neutralise l\'injection de formules dans les cellules', () => {
    for (const evil of ['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)']) expect(String(cell(evil)).startsWith("'")).toBe(true);
    expect(cell('Kossou')).toBe('Kossou'); expect(cell(5)).toBe(5); expect(cell('')).toBeNull();
  });
});
