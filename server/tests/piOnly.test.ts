import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db/index.js';
import { config } from '../src/config.js';
import { app, closeDb, login, makeSchool, makeUser, resetDb } from './helpers.js';
import { startPiMock } from './piMock.js';

const mock = startPiMock();
let A: Awaited<ReturnType<typeof makeSchool>>;
let admin: Awaited<ReturnType<typeof login>>;

beforeAll(async () => {
  await resetDb(); A = await makeSchool('PIO');
  await makeUser('DIRECTEUR', 'adm@pio.test', A.school.id); admin = await login('adm@pio.test');
  config.pi.apiBase = await mock.ready; config.pi.apiKey = mock.apiKey; 
  config.passwordLogin = false; // comportement par défaut en production
});
afterAll(async () => { config.passwordLogin = true; await mock.close(); await closeDb(); });

describe('Connexion uniquement par Pi', () => {
  it("e-mail + mot de passe, inscription et réinitialisation sont refusés", async () => {
    for (const [path, body] of [['/api/auth/login', { email: 'adm@pio.test', password: 'Motdepasse123' }], ['/api/auth/register', { email: 'x@y.test', password: 'Motdepasse123', firstName: 'A', lastName: 'B' }], ['/api/auth/forgot-password', { email: 'adm@pio.test' }], ['/api/auth/reset-password', { token: 'x'.repeat(40), password: 'Motdepasse123' }]] as const) {
      const r = await request(app).post(path).send(body); expect(r.status, path).toBe(404); expect(JSON.stringify(r.body)).toMatch(/EMAIL_AUTH_DISABLED/);
    }
  });
  it("le personnel est créé avec son nom d'utilisateur Pi et se lie à sa première connexion Pi", async () => {
    expect((await admin.post('/api/users').send({ firstName: 'Awa', lastName: 'Koné', role: 'SECRETAIRE', schoolId: A.school.id })).status).toBe(400);
    const c = await admin.post('/api/users').send({ piUsername: 'Awa_Kone', firstName: 'Awa', lastName: 'Koné', role: 'SECRETAIRE', schoolId: A.school.id });
    expect(c.status).toBe(201);
    expect((await admin.post('/api/users').send({ piUsername: 'awa_kone', firstName: 'B', lastName: 'C', role: 'SECRETAIRE', schoolId: A.school.id })).status).toBe(409);
    mock.addUser('tok-awa-0000000001', 'uid-awa', 'Awa_Kone');
    const r = await request(app).post('/api/auth/pi').send({ accessToken: 'tok-awa-0000000001' });
    expect(r.status).toBe(200); expect(r.body.user.role).toBe('SECRETAIRE'); expect(r.body.user.id).toBe(c.body.user.id);
    const [u] = await db.select().from(schema.users).where(eq(schema.users.id, c.body.user.id)); expect(u.piUid).toBe('uid-awa'); expect(u.passwordHash).toBeNull();
  });
  it("la connexion Pi renvoie un jeton de session utilisable sans cookie (Pi Browser)", async () => {
    mock.addUser('tok-tkn-00000000003', 'uid-tkn', 'Pionnier3');
    const r = await request(app).post('/api/auth/pi').send({ accessToken: 'tok-tkn-00000000003' });
    expect(typeof r.body.sessionToken).toBe('string');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${r.body.sessionToken}`);
    expect(me.status).toBe(200); expect(me.body.user.id).toBe(r.body.user.id);
  });
  it("un inconnu qui se connecte avec Pi devient seulement parent", async () => {
    mock.addUser('tok-new-00000000002', 'uid-new', 'Inconnu1');
    const r = await request(app).post('/api/auth/pi').send({ accessToken: 'tok-new-00000000002' });
    expect(r.status).toBe(201); expect(r.body.user.role).toBe('PARENT');
  });
});

describe('Rôles du personnel et finance', () => {
  it("l'administrateur peut créer un censeur, un comptable et un autre administrateur ; le comptable accorde remises et moratoires", async () => {
    for (const [role, pi] of [['CENSEUR', 'Censeur_Un'], ['COMPTABLE', 'Compta_Un'], ['ADMINISTRATEUR', 'Admin_Deux']] as const) {
      expect((await admin.post('/api/users').send({ piUsername: pi, firstName: 'X', lastName: role, role, schoolId: A.school.id })).status, role).toBe(201);
    }
    const { ROLE_DEFAULTS } = await import('../src/lib/permissions.js');
    expect(ROLE_DEFAULTS.COMPTABLE).toEqual(expect.arrayContaining(['discounts.grant', 'moratoriums.grant']));
    expect(ROLE_DEFAULTS.CENSEUR).toContain('grades.validate');
  });
  it("les encaissements d'une période se calculent à partir de dates choisies", async () => {
    await makeUser('COMPTABLE', 'cpt@pio.test', A.school.id); config.passwordLogin = true; const cpt = await login('cpt@pio.test'); config.passwordLogin = false;
    const r = await cpt.get(`/api/finance/collections?schoolId=${A.school.id}&from=2023-01-01&to=2023-12-31`);
    expect(r.status).toBe(200); expect(r.body.total).toBe(0);
    expect((await cpt.get(`/api/finance/collections?schoolId=${A.school.id}&from=2024-01-01&to=2023-01-01`)).status).toBe(400);
  });
});

describe('Fonctions et missions', () => {
  it("chaque fonction n'accède qu'à ce qui la concerne ; la direction peut ajuster les missions", async () => {
    const mk = async (role: 'CENSEUR' | 'SURVEILLANT' | 'DELEGUE_PARENTS', email: string) => { await makeUser(role, email, A.school.id); config.passwordLogin = true; const a = await login(email); config.passwordLogin = false; return a; };
    const cen = await mk('CENSEUR', 'cen@pio.test'), sur = await mk('SURVEILLANT', 'sur@pio.test'), del = await mk('DELEGUE_PARENTS', 'del@pio.test');
    // Censeur : peut ajouter un enseignant, pas un comptable ni voir les finances
    expect((await cen.post('/api/users').send({ piUsername: 'Prof_Un', firstName: 'P', lastName: 'Un', role: 'ENSEIGNANT', title: 'Enseignant', schoolId: A.school.id })).status).toBe(201);
    expect((await cen.post('/api/users').send({ piUsername: 'Compta_Trois', firstName: 'C', lastName: 'Trois', role: 'COMPTABLE', schoolId: A.school.id })).status).toBe(403);
    expect((await cen.get(`/api/finance/fees?schoolId=${A.school.id}&schoolYearId=${A.year.id}`)).status).toBe(403);
    expect((await cen.get(`/api/directory/teachers?schoolId=${A.school.id}`)).status).toBe(200);
    // Surveillant : ni classes, ni finances, ni parents
    expect((await sur.get(`/api/directory/parents?schoolId=${A.school.id}`)).status).toBe(403);
    expect((await sur.get(`/api/finance/fees?schoolId=${A.school.id}&schoolYearId=${A.year.id}`)).status).toBe(403);
    // Délégué des parents : la gestion des parents seulement
    expect((await del.get(`/api/directory/parents?schoolId=${A.school.id}`)).status).toBe(200);
    expect((await del.get(`/api/directory/teachers?schoolId=${A.school.id}`)).status).toBe(403);
    // Missions : la direction ajoute « parents.read » au surveillant, qui l'obtient ; un censeur ne peut pas gérer les missions
    const [su] = await db.select().from(schema.users).where(eq(schema.users.email, 'sur@pio.test'));
    expect((await cen.put(`/api/users/${su.id}/permissions`).send({ overrides: [{ code: 'parents.read', granted: true }] })).status).toBe(403);
    expect((await admin.put(`/api/users/${su.id}/permissions`).send({ overrides: [{ code: 'parents.read', granted: true }] })).status).toBe(200);
    const g = await admin.get(`/api/users/${su.id}/permissions`); expect(g.body.defaults).toContain('attendance.write'); expect(g.body.overrides).toEqual([{ code: 'parents.read', granted: true }]);
    expect((await sur.get(`/api/directory/parents?schoolId=${A.school.id}`)).status).toBe(200);
  });
});

describe('accès réservé aux personnes connectées', () => {
  it('sans connexion Pi : aucune donnée publique, seule la configuration reste ouverte', async () => {
    for (const p of ['/api/public/schools', '/api/public/fees', '/api/public/announcements', '/api/public/upcoming', '/api/public/shop', '/api/public/gallery']) {
      expect((await request(app).get(p)).status, p).toBe(401);
    }
    expect((await request(app).get('/api/public/config')).status).toBe(200);
    expect((await request(app).get('/api/health')).status).toBe(200);
  });
});
