import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db/index.js';
import { api, closeDb, login, makeClass, makeSchool, makeUser, resetDb, viewer } from './helpers.js';

let A: Awaited<ReturnType<typeof makeSchool>>, B: Awaited<ReturnType<typeof makeSchool>>;
let clsA: Awaited<ReturnType<typeof makeClass>>, clsB: Awaited<ReturnType<typeof makeClass>>;

beforeAll(async () => {
  await resetDb();
  A = await makeSchool('ABO'); B = await makeSchool('COT');
  clsA = await makeClass(A.school.id, A.year.id, 'CP', 'CP A', 1); // capacité 1 : test du plafond
  clsB = await makeClass(B.school.id, B.year.id, 'CP', 'CP B');
  await makeUser('PARENT', 'p1@example.com', null);
  await makeUser('PARENT', 'p2@example.com', null);
  await makeUser('DIRECTEUR', 'adminA@example.com', A.school.id);
  await makeUser('DIRECTEUR', 'adminB@example.com', B.school.id);
  await makeUser('COMPTABLE', 'compta@example.com', A.school.id);
  await makeUser('ENSEIGNANT', 'prof@example.com', A.school.id);
  await makeUser('SUPER_ADMIN', 'root@example.com', null);
});
afterAll(closeDb);

const child = (n: string) => ({ firstName: n, lastName: 'Kossou', birthDate: '2019-03-14', gender: 'F' });


/** Joint toutes les pièces obligatoires du niveau avant l'envoi du dossier. */
async function fillDossier(c: { get: (u: string) => any; post: (u: string) => any }, id: string) {
  const ck = (await c.get(`/api/applications/mine/${id}/checklist`)).body;
  for (const r of ck.requirements.filter((x: { required: boolean }) => x.required)) {
    await c.post('/api/documents').field('applicationId', id).field('kind', r.kind).attach('file', Buffer.from('%PDF-1.4 test'), { filename: `${r.kind}.pdf`, contentType: 'application/pdf' });
  }
}

describe('parents et confidentialité', () => {
  let p1: Awaited<ReturnType<typeof login>>, p2: Awaited<ReturnType<typeof login>>;
  let kidId: string;
  it('un parent gère plusieurs enfants', async () => {
    p1 = await login('p1@example.com'); p2 = await login('p2@example.com');
    const r1 = await p1.post('/api/students/mine').send(child('Ines'));
    const r2 = await p1.post('/api/students/mine').send(child('Noé'));
    expect(r1.status).toBe(201); expect(r2.status).toBe(201);
    kidId = r1.body.child.id;
    const list = await p1.get('/api/students/mine');
    expect(list.body.children).toHaveLength(2);
  });
  it('un autre parent ne voit pas ces enfants et ne peut ni les lire, ni les modifier, ni les inscrire', async () => {
    expect((await p2.get('/api/students/mine')).body.children).toHaveLength(0);
    expect((await p2.patch(`/api/students/mine/${kidId}`).send({ firstName: 'Pirate' })).status).toBe(404);
    const app = await p2.post('/api/applications/mine').send({ studentId: kidId, schoolId: A.school.id, schoolYearId: A.year.id, levelId: clsA.level.id });
    expect(app.status).toBe(404);
  });
  it('un parent n\'a accès à aucune route d\'administration', async () => {
    for (const url of ['/api/students', '/api/users', '/api/admin/stats', '/api/admin/audit', '/api/applications']) {
      expect((await p1.get(url)).status, url).toBe(403);
    }
    expect((await p1.post('/api/schools').send({ code: 'XX', name: 'Pirate' })).status).toBe(403);
  });
});

describe('permissions par rôle (vérifiées côté serveur)', () => {
  it('comptable et enseignant ne peuvent pas traiter les inscriptions ni gérer la structure', async () => {
    const compta = await login('compta@example.com'); const prof = await login('prof@example.com');
    expect((await compta.get('/api/applications')).status).toBe(403);
    expect((await prof.get('/api/applications')).status).toBe(403);
    expect((await prof.get('/api/students')).status).toBe(403);
    expect((await compta.post('/api/structure/classes').send({})).status).toBe(403);
    expect((await compta.get('/api/students')).status).toBe(200);
  });
  it('un administrateur ne peut pas créer d\'établissement ni attribuer des permissions', async () => {
    await makeUser('ADMINISTRATEUR', 'adm2@example.com', A.school.id);
    const adm = await login('adm2@example.com');
    expect((await adm.post('/api/schools').send({ code: 'NEW', name: 'Nouvelle' })).status).toBe(403);
    expect((await adm.put('/api/users/00000000-0000-0000-0000-000000000000/permissions').send({ overrides: [] })).status).toBe(403);
  });
  it('une permission accordée individuellement est prise en compte', async () => {
    const [prof] = await db.select().from(schema.users).where(eq(schema.users.email, 'prof@example.com'));
    await db.insert(schema.userPermissions).values({ userId: prof.id, permissionCode: 'students.read', granted: true });
    const prof2 = await login('prof@example.com');
    expect((await prof2.get('/api/students')).status).toBe(200);
  });
});

describe('inscription : du brouillon à l\'élève inscrit', () => {
  let p1: Awaited<ReturnType<typeof login>>, p2: Awaited<ReturnType<typeof login>>, adm: Awaited<ReturnType<typeof login>>, admB: Awaited<ReturnType<typeof login>>;
  let appId: string, kid1: string, kid2: string, app2Id: string;

  it('crée un brouillon puis soumet le dossier', async () => {
    p1 = await login('p1@example.com'); p2 = await login('p2@example.com'); adm = await login('adminA@example.com'); admB = await login('adminB@example.com');
    const kids = (await p1.get('/api/students/mine')).body.children as { id: string; firstName: string }[];
    kid1 = kids.find((k) => k.firstName === 'Ines')!.id; kid2 = kids.find((k) => k.firstName === 'Noé')!.id;
    const r = await p1.post('/api/applications/mine').send({ studentId: kid1, schoolId: A.school.id, schoolYearId: A.year.id, levelId: clsA.level.id, requestedClassId: clsA.cls.id });
    expect(r.status).toBe(201); appId = r.body.application.id;
    // brouillon invisible de l'administration
    expect((await adm.get('/api/applications')).body.applications).toHaveLength(0);
    expect((await p1.post('/api/applications/mine').send({ studentId: kid1, schoolId: A.school.id, schoolYearId: A.year.id, levelId: clsA.level.id })).status).toBe(409);
    // dossier incomplet : refusé, avec la liste des pièces manquantes
    const early = await p1.post(`/api/applications/mine/${appId}/submit`);
    expect(early.status).toBe(400); expect(JSON.stringify(early.body)).toMatch(/d'où vient/);
    expect((await p1.patch(`/api/applications/mine/${appId}`).send({ previousSchool: 'EPP Zakpota', previousLevel: 'CI', previousYear: '2025-2026' })).status).toBe(200);
    const noDocs = await p1.post(`/api/applications/mine/${appId}/submit`);
    expect(noDocs.status).toBe(400); expect(JSON.stringify(noDocs.body)).toMatch(/manquantes/);
    await fillDossier(p1, appId);
    expect((await p1.post(`/api/applications/mine/${appId}/submit`)).status).toBe(200);
    expect((await adm.get('/api/applications')).body.applications).toHaveLength(1);
  });

  it('isolation : l\'administrateur d\'un autre établissement ne voit ni ne traite le dossier', async () => {
    expect((await admB.get('/api/applications')).body.applications).toHaveLength(0);
    expect((await admB.post(`/api/applications/${appId}/status`).send({ status: 'EN_COURS_EXAMEN' })).status).toBe(404);
    expect((await admB.get(`/api/students/${kid1}`)).status).toBe(404);
    expect((await admB.get(`/api/students?schoolId=${A.school.id}`)).status).toBe(403);
    expect((await admB.post('/api/structure/classes').send({ schoolId: A.school.id, schoolYearId: A.year.id, levelId: clsA.level.id, name: 'Intrus' })).status).toBe(403);
    expect((await admB.get(`/api/admin/stats?schoolId=${A.school.id}`)).status).toBe(403);
  });

  it('refuse les transitions invalides et exige un motif pour un refus', async () => {
    expect((await adm.post(`/api/applications/${appId}/status`).send({ status: 'FINALISEE', assignedClassId: clsA.cls.id })).status).toBe(400);
    expect((await adm.post(`/api/applications/${appId}/status`).send({ status: 'EN_COURS_EXAMEN' })).status).toBe(200);
    expect((await adm.post(`/api/applications/${appId}/status`).send({ status: 'REFUSE' })).status).toBe(400);
    expect((await adm.post(`/api/applications/${appId}/status`).send({ status: 'ACCEPTE' })).status).toBe(200);
  });

  it('finalise : matricule unique, élève actif, affectation en classe, compte financier, notification', async () => {
    const f = await adm.post(`/api/applications/${appId}/status`).send({ status: 'FINALISEE', assignedClassId: clsA.cls.id });
    expect(f.status).toBe(200);
    expect(f.body.matricule).toBe('EB-ABO-2026-00001');
    const [s] = await db.select().from(schema.students).where(eq(schema.students.id, kid1));
    expect(s.status).toBe('ACTIF');
    expect(await db.select().from(schema.studentAccounts).where(eq(schema.studentAccounts.studentId, kid1))).toHaveLength(1);
    const notifs = await p1.get('/api/notifications');
    expect(notifs.body.notifications.some((n: { title: string }) => n.title === 'Inscription finalisée')).toBe(true);
    // une seconde finalisation est impossible (statut terminal)
    expect((await adm.post(`/api/applications/${appId}/status`).send({ status: 'FINALISEE', assignedClassId: clsA.cls.id })).status).toBe(400);
    // le parent ne peut plus modifier l'identité officielle de l'enfant
    expect((await p1.patch(`/api/students/mine/${kid1}`).send({ lastName: 'Autre' })).status).toBe(403);
  });

  it('respecte la capacité de la classe', async () => {
    const r = await p1.post('/api/applications/mine').send({ studentId: kid2, schoolId: A.school.id, schoolYearId: A.year.id, levelId: clsA.level.id, requestedClassId: clsA.cls.id, previousSchool: 'EPP Test', previousLevel: 'CI' });
    app2Id = r.body.application.id;
    await fillDossier(p1, app2Id);
    await p1.post(`/api/applications/mine/${app2Id}/submit`);
    for (const st of ['EN_COURS_EXAMEN', 'ACCEPTE']) await adm.post(`/api/applications/${app2Id}/status`).send({ status: st });
    const full = await adm.post(`/api/applications/${app2Id}/status`).send({ status: 'FINALISEE', assignedClassId: clsA.cls.id });
    expect(full.status).toBe(409);
    expect(full.body.error).toMatch(/complète/);
  });

  it('refuse une classe d\'un autre établissement', async () => {
    const r = await adm.post(`/api/applications/${app2Id}/status`).send({ status: 'FINALISEE', assignedClassId: clsB.cls.id });
    expect(r.status).toBe(400);
  });

  it('un parent ne peut cibler un niveau d\'un autre établissement', async () => {
    const kid = (await p2.post('/api/students/mine').send(child('Zoé'))).body.child.id;
    const r = await p2.post('/api/applications/mine').send({ studentId: kid, schoolId: A.school.id, schoolYearId: A.year.id, levelId: clsB.level.id });
    expect(r.status).toBe(400);
  });

  it('le super administrateur voit tous les établissements ; stats exactes', async () => {
    const root = await login('root@example.com');
    expect((await root.get('/api/schools')).body.schools).toHaveLength(2);
    const st = await root.get('/api/admin/stats');
    expect(st.body.students).toBe(1);
    expect(st.body.finance).toBeNull(); // aucun chiffre financier inventé
    const sa = await adm.get('/api/admin/stats');
    expect(sa.body.byClass.find((c: { name: string }) => c.name === 'CP A').n).toBe(1);
  });

  it('les actions sensibles sont journalisées', async () => {
    const logs = await adm.get('/api/admin/audit');
    expect(logs.status).toBe(200);
    expect(logs.body.logs.map((l: { action: string }) => l.action)).toContain('application.finalize');
  });
});

describe('documents', () => {
  it('accepte un vrai PDF, refuse un faux ; seuls le parent concerné et le personnel autorisé le téléchargent', async () => {
    const p1 = await login('p1@example.com'); const p2 = await login('p2@example.com'); const admB = await login('adminB@example.com'); const adm = await login('adminA@example.com');
    const kid = (await p1.post('/api/students/mine').send(child('Léa'))).body.child.id;
    const a = (await p1.post('/api/applications/mine').send({ studentId: kid, schoolId: A.school.id, schoolYearId: A.year.id, levelId: clsA.level.id })).body.application.id;
    const ok = await p1.post('/api/documents').field('applicationId', a).field('kind', 'acte_naissance').attach('file', Buffer.from('%PDF-1.4 test'), { filename: 'acte.pdf', contentType: 'application/pdf' });
    expect(ok.status).toBe(201);
    const fake = await p1.post('/api/documents').field('applicationId', a).field('kind', 'acte_naissance').attach('file', Buffer.from('<script>alert(1)</script>'), { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(fake.status).toBe(400);
    const exe = await p1.post('/api/documents').field('applicationId', a).field('kind', 'autre').attach('file', Buffer.from('MZ'), { filename: 'x.exe', contentType: 'application/x-msdownload' });
    expect(exe.status).toBe(400);
    const id = ok.body.document.id;
    expect((await p1.get(`/api/documents/${id}/download`)).status).toBe(200);
    expect((await p2.get(`/api/documents/${id}/download`)).status).toBe(404);
    expect((await admB.get(`/api/documents/${id}/download`)).status).toBe(404);
    await p1.post(`/api/applications/mine/${a}/submit`);
    expect((await adm.get(`/api/documents/${id}/download`)).status).toBe(200);
  });
});

describe('API publique', () => {
  it('n\'expose aucune donnée personnelle', async () => {
    const v = await viewer(); // visiteur connecté : rien n'est lisible sans connexion
    const r = await v.get('/api/public/schools');
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toMatch(/Kossou|@example\.com/);
    const o = await v.get(`/api/public/schools/${A.school.id}/enrollment-options`);
    expect(o.body.levels.length).toBeGreaterThan(10);
  });
});
