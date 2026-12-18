import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db/index.js';
import { config } from '../src/config.js';
import { createApp } from '../src/app.js';
import { closeDb, login, makeClass, makeEnrolledStudent, makeSchool, makeUser, resetDb } from './helpers.js';
import { startPiMock } from './piMock.js';

type Agent = Awaited<ReturnType<typeof login>>;
const mock = startPiMock();
let A: Awaited<ReturnType<typeof makeSchool>>, B: Awaited<ReturnType<typeof makeSchool>>;
let cpt: Agent, dir: Agent, p1: Agent, p2: Agent;
let inv1: string, inv2: string, inv3: string;

beforeAll(async () => {
  await resetDb();
  config.pi.apiBase = await mock.ready; config.pi.apiKey = mock.apiKey; 
  A = await makeSchool('ABO'); B = await makeSchool('COT');
  const c = await makeClass(A.school.id, A.year.id, 'CM2', 'CM2 A');
  await makeUser('PARENT', 'p1@example.com', null); await makeUser('PARENT', 'p2@example.com', null);
  await makeUser('COMPTABLE', 'cpt@example.com', A.school.id); await makeUser('DIRECTEUR', 'dir@example.com', A.school.id); await makeUser('COMPTABLE', 'cptb@example.com', B.school.id);
  const s1 = await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: c.cls.id, parentEmail: 'p1@example.com', firstName: 'Ana' });
  const s2 = await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: c.cls.id, parentEmail: 'p2@example.com', firstName: 'Bob' });
  [cpt, dir, p1, p2] = await Promise.all(['cpt', 'dir', 'p1', 'p2'].map((n) => login(`${n}@example.com`)));
  await cpt.post('/api/finance/fees').send({ schoolId: A.school.id, schoolYearId: A.year.id, levelId: c.level.id, label: 'Scolarité', kind: 'SCOLARITE', amount: 120000 });
  await cpt.post('/api/finance/invoices/generate').send({ classId: c.cls.id });
  const list = (await cpt.get(`/api/finance/invoices?schoolId=${A.school.id}`)).body.invoices as { id: string; student: { id: string } }[];
  await cpt.post('/api/finance/invoices/issue').send({ invoiceIds: list.map((i) => i.id) });
  inv1 = list.find((i) => i.student.id === s1.student.id)!.id; inv2 = list.find((i) => i.student.id === s2.student.id)!.id;
  // 3e facture pour Ana (manuelle) : sert aux scénarios de réservation
  const [enr] = await db.select().from(schema.enrollments).where(eq(schema.enrollments.studentId, s1.student.id));
  inv3 = (await cpt.post('/api/finance/invoices').send({ enrollmentId: enr.id, items: [{ label: 'Fournitures', kind: 'FOURNITURES', amount: 60000 }] })).body.invoice.id;
  await cpt.post('/api/finance/invoices/issue').send({ invoiceIds: [inv3] });
  mock.addUser('token-user-one-0001', 'uid-1', 'awa'); mock.addUser('token-user-two-0002', 'uid-2', 'koffi');
  expect((await p1.post('/api/auth/pi/link').send({ accessToken: 'token-user-one-0001' })).status).toBe(200);
  expect((await p2.post('/api/auth/pi/link').send({ accessToken: 'token-user-two-0002' })).status).toBe(200);
});
afterAll(async () => { await mock.close(); await closeDb(); });

const out = async (id: string) => (await cpt.get(`/api/finance/invoices/${id}`)).body.invoice.outstanding as number;
const payCount = async (invoiceId: string) => (await db.select().from(schema.payments).where(eq(schema.payments.invoiceId, invoiceId))).length;
/** Ce que fait le Pi Browser : intention serveur → createPayment → approbation → signature → finalisation. */
async function intent(a: Agent, invoiceId: string, amountFcfa: number) { return a.post('/api/pi/intents').send({ invoiceId, amountFcfa }); }
async function startPay(a: Agent, uid: string, invoiceId: string, amountFcfa: number) {
  const i = await intent(a, invoiceId, amountFcfa); expect(i.status, JSON.stringify(i.body)).toBe(201);
  const pid = mock.createPayment({ uid, amount: i.body.amount, metadata: i.body.metadata });
  return { pid, intentId: i.body.intentId as string, amount: i.body.amount as number };
}

describe('réglages et connexion Pi', () => {
  it('la direction fixe le taux ; il faut un taux pour activer', async () => {
    expect((await cpt.put('/api/pi/settings').send({ schoolId: A.school.id, enabled: true, rateFcfa: 1000 })).status).toBe(403);
    expect((await dir.put('/api/pi/settings').send({ schoolId: A.school.id, enabled: true, rateFcfa: null })).status).toBe(400);
    expect((await dir.put('/api/pi/settings').send({ schoolId: B.school.id, enabled: true, rateFcfa: 1000 })).status).toBe(403); // autre école
    expect((await dir.put('/api/pi/settings').send({ schoolId: A.school.id, enabled: true, rateFcfa: 1000 })).status).toBe(200);
    expect((await cpt.get(`/api/pi/settings?schoolId=${A.school.id}`)).body).toMatchObject({ enabled: true, rateFcfa: 1000, network: 'mainnet', apiKeyConfigured: true });
  });

  it('première connexion Pi : compte parent minimal, sans e-mail ni mot de passe', async () => {
    mock.addUser('token-user-new-0003', 'uid-new', 'nouveau');
    const ag = request.agent(createApp());
    const r = await ag.post('/api/auth/pi').send({ accessToken: 'token-user-new-0003' });
    expect(r.status).toBe(201); expect(r.body.user).toMatchObject({ email: null, role: 'PARENT', piUsername: 'nouveau', needsProfile: true });
    const [u] = await db.select().from(schema.users).where(eq(schema.users.piUid, 'uid-new'));
    expect(u.email).toBeNull(); expect(u.passwordHash).toBeNull(); expect(u.phone).toBeNull();
    expect((await ag.get('/api/auth/me')).body.user).toMatchObject({ needsProfile: true, piUsername: 'nouveau' });
    expect((await ag.patch('/api/auth/profile').send({ firstName: 'Koffi', lastName: 'Adjovi' })).body.user.firstName).toBe('Koffi');
    expect((await request(createApp()).post('/api/auth/pi').send({ accessToken: 'token-user-new-0003' })).status).toBe(200); // même compte, pas de doublon
    expect(await db.select().from(schema.users).where(eq(schema.users.piUid, 'uid-new'))).toHaveLength(1);
    // pas de connexion par mot de passe possible sur un compte Pi
    expect((await request(createApp()).post('/api/auth/login').send({ email: 'x@example.com', password: 'Whatever123' })).status).toBe(401);
  });

  it('jeton invalide → 401 ; Pi indisponible → 502 ; seule l\'identité renvoyée par Pi compte', async () => {
    expect((await request(createApp()).post('/api/auth/pi').send({ accessToken: 'jeton-bidon-1234' })).status).toBe(401);
    mock.setDown(true); expect((await request(createApp()).post('/api/auth/pi').send({ accessToken: 'token-user-one-0001' })).status).toBe(502); mock.setDown(false);
    const r = await request(createApp()).post('/api/auth/pi').send({ accessToken: 'token-user-one-0001', uid: 'uid-2', username: 'pirate' }); // le client « affirme » un autre uid : ignoré
    expect(r.status).toBe(200); expect(r.body.user.piUsername).toBe('awa');
  });

  it('un compte Pi ne peut être rattaché qu\'à un seul parent', async () => {
    expect((await p2.post('/api/auth/pi/link').send({ accessToken: 'token-user-one-0001' })).status).toBe(409);
  });
});

describe('surfaces : application Pi / back-office', () => {
  it('surface « pi » : aucune connexion e-mail, personnel exclu', async () => {
    config.appSurface = 'pi';
    try {
      expect((await request(createApp()).post('/api/auth/login').send({ email: 'p1@example.com', password: 'Password123' })).status).toBe(404);
      expect((await request(createApp()).post('/api/auth/register').send({ email: 'n@example.com', password: 'Password123', firstName: 'a', lastName: 'b' })).status).toBe(404);
      expect((await request(createApp()).post('/api/auth/forgot-password').send({ email: 'p1@example.com' })).status).toBe(404);
      expect((await cpt.get('/api/finance/summary?schoolId=' + A.school.id + '&schoolYearId=' + A.year.id)).status).toBe(403); // session du personnel refusée
      expect((await p1.get('/api/family/children/' + (await db.select().from(schema.students))[0].id + '/finance')).status).toBe(200); // les parents passent
      expect((await request(createApp()).get('/api/public/config')).body).toMatchObject({ surface: 'pi', pi: { enabled: true, network: 'mainnet' } });
    } finally { config.appSurface = 'full'; }
  });
  it('surface « backoffice » : pas de connexion Pi ni de paiement Pi', async () => {
    config.appSurface = 'backoffice';
    try {
      expect((await request(createApp()).post('/api/auth/pi').send({ accessToken: 'token-user-one-0001' })).status).toBe(404);
      expect((await intent(p1, inv1, 1000)).status).toBe(404);
      expect((await request(createApp()).post('/api/auth/register').send({ email: 'n@example.com', password: 'Password123', firstName: 'a', lastName: 'b' })).status).toBe(404);
      expect((await request(createApp()).post('/api/auth/login').send({ email: 'p1@example.com', password: 'Motdepasse123' })).status).toBe(403); // parents → application Pi
      expect((await dir.get(`/api/pi/settings?schoolId=${A.school.id}`)).status).toBe(200); // la direction règle le taux depuis le back-office
    } finally { config.appSurface = 'full'; }
  });
  it('/validation-key.txt sert la clé fournie par le portail', async () => {
    expect((await request(createApp()).get('/validation-key.txt')).status).toBe(404);
    config.pi.validationKey = 'abc123validation';
    try { const r = await request(createApp()).get('/validation-key.txt'); expect(r.status).toBe(200); expect(r.text).toBe('abc123validation'); expect(r.headers['content-type']).toMatch(/text\/plain/); }
    finally { config.pi.validationKey = ''; }
  });
});

describe('création de l\'intention (le serveur décide du montant)', () => {
  it('contrôles d\'accès et de montant', async () => {
    expect((await intent(p2, inv1, 1000)).status).toBe(404); // facture d'une autre famille : invisible
    expect((await intent(p1, inv1, 120001)).status).toBe(400);
    expect((await intent(p1, inv1, 0)).status).toBe(400);
    expect((await intent(cpt, inv1, 1000)).status).toBe(403); // le personnel ne paie pas
    const noPi = await makeUser('PARENT', 'nopi@example.com', null); void noPi;
    expect((await request(createApp()).post('/api/pi/intents').send({ invoiceId: inv1, amountFcfa: 1000 })).status).toBe(401);
  });
  it('montant en Pi calculé par le serveur, arrondi vers le haut à 7 décimales', async () => {
    const r1 = await intent(p1, inv1, 12000); expect(r1.body).toMatchObject({ amount: 12, amountFcfa: 12000, rateFcfaPerPi: 1000 });
    await dir.put('/api/pi/settings').send({ schoolId: A.school.id, enabled: true, rateFcfa: 1500 });
    const r2 = await intent(p1, inv1, 10000); expect(r2.body.amount).toBe(6.6666667);
    await dir.put('/api/pi/settings').send({ schoolId: A.school.id, enabled: false, rateFcfa: 1500 });
    expect((await intent(p1, inv1, 10000)).status).toBe(409); // désactivé
    await dir.put('/api/pi/settings').send({ schoolId: A.school.id, enabled: true, rateFcfa: 1000 });
    await db.update(schema.piPaymentIntents).set({ status: 'ANNULE' }); // nettoyage
  });
});

describe('unité Pi (phase de test)', () => {
  it('les tarifs sont déjà en Pi : taux 1, montant identique, aucun taux requis', async () => {
    config.accountingUnit = 'PI';
    try {
      await dir.put('/api/pi/settings').send({ schoolId: A.school.id, enabled: true, rateFcfa: null }).then((r) => expect(r.status).toBe(200));
      const r = await intent(p1, inv1, 30); expect(r.body).toMatchObject({ amount: 30, amountFcfa: 30, rateFcfaPerPi: 1 });
      expect((await cpt.get(`/api/pi/settings?schoolId=${A.school.id}`)).body).toMatchObject({ unit: 'PI', rateFcfa: 1 });
      await db.update(schema.piPaymentIntents).set({ status: 'ANNULE' });
    } finally { config.accountingUnit = 'FCFA'; await dir.put('/api/pi/settings').send({ schoolId: A.school.id, enabled: true, rateFcfa: 1000 }); }
  });
});

describe('flux complet U2A', () => {
  it('approbation → signature → finalisation → crédit, une seule fois', async () => {
    const { pid, amount } = await startPay(p1, 'uid-1', inv1, 30000);
    expect(amount).toBe(30);
    expect((await p1.post('/api/pi/approve').send({ paymentId: pid })).status).toBe(200);
    expect(mock.get(pid).status.developer_approved).toBe(true);
    expect((await p1.post('/api/pi/approve').send({ paymentId: pid })).status).toBe(200); // rejouable
    expect(await out(inv1)).toBe(120000); // rien n'est crédité avant la finalisation
    const txid = mock.submitTx(pid);
    expect(await out(inv1)).toBe(120000); // …ni après la signature seule
    const r = await p1.post('/api/pi/complete').send({ paymentId: pid, txid });
    expect(r.status, JSON.stringify(r.body)).toBe(200); expect(r.body).toMatchObject({ ok: true, creditedFcfa: 30000 });
    expect(await out(inv1)).toBe(90000);
    const [p] = await db.select().from(schema.payments).where(eq(schema.payments.invoiceId, inv1));
    expect(p).toMatchObject({ method: 'PI_NETWORK', amount: 30000, status: 'CONFIRME', externalRef: txid }); expect(p.reference).toMatch(/^RC-ABO-2026-2027-\d{5}$/);
    // rejeu : aucun doublon
    expect((await p1.post('/api/pi/complete').send({ paymentId: pid, txid })).body.already).toBe(true);
    expect(await payCount(inv1)).toBe(1); expect(await out(inv1)).toBe(90000);
    expect((await p1.post('/api/pi/approve').send({ paymentId: pid })).status).toBe(409); // terminé
    // le parent reçoit une notification ; le reçu PDF mentionne le paiement Pi
    const notes = await db.select().from(schema.notifications).where(eq(schema.notifications.type, 'finance.payment'));
    expect(notes.some((n) => n.body?.includes('Reçu RC-ABO'))).toBe(true);
    const pdf = await p1.get(`/api/family/payments/${p.id}/receipt`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(pdf.status).toBe(200); expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    const audits = (await db.select().from(schema.auditLogs)).map((a) => a.action);
    for (const a of ['pi.intent_created', 'pi.payment_approved', 'pi.payment_completed']) expect(audits).toContain(a);
  });

  it('falsifications refusées : montant, réseau, sens, métadonnées, autre utilisateur, portefeuille', async () => {
    const i = await intent(p1, inv1, 10000); const good = { uid: 'uid-1', amount: i.body.amount, metadata: i.body.metadata };
    const ap = (pid: string, a = p1) => a.post('/api/pi/approve').send({ paymentId: pid });
    expect((await ap(mock.createPayment({ ...good, amount: 1 }))).status).toBe(409); // montant différent
    expect((await ap(mock.createPayment({ ...good, network: 'Pi Testnet' }))).status).toBe(409); // mauvais réseau
    expect((await ap(mock.createPayment({ ...good, direction: 'app_to_user' }))).status).toBe(400);
    expect((await ap(mock.createPayment({ ...good, metadata: null }))).status).toBe(400);
    expect((await ap(mock.createPayment({ ...good, metadata: { intentId: 'pas-un-uuid' } }))).status).toBe(400);
    expect((await ap(mock.createPayment({ ...good, uid: 'uid-2' }))).status).toBe(404); // le paiement n'est pas celui de cet utilisateur
    expect((await ap(mock.createPayment(good), p2)).status).toBe(404); // un autre parent ne peut pas approuver
    expect((await ap('identifiant-inconnu-chez-pi')).status).toBe(404);
    config.pi.appWallet = 'GAUTREPORTEFEUILLE';
    try { expect((await ap(mock.createPayment(good))).status).toBe(409); } finally { config.pi.appWallet = ''; }
    expect(mock.calls.filter((c) => c.includes('/approve'))).toHaveLength(1); // seul l'appel du test précédent a atteint /approve
    await db.update(schema.piPaymentIntents).set({ status: 'ANNULE' });
  });

  it('Pi en panne à la finalisation : aucun crédit, réessai possible, un seul crédit au final', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { pid } = await startPay(p1, 'uid-1', inv1, 20000);
      await p1.post('/api/pi/approve').send({ paymentId: pid }); const txid = mock.submitTx(pid);
      mock.failNext('complete', 500);
      const bad = await p1.post('/api/pi/complete').send({ paymentId: pid, txid });
      expect(bad.status).toBe(502); expect(await out(inv1)).toBe(90000);
      expect((await db.select().from(schema.piPaymentIntents).where(eq(schema.piPaymentIntents.piPaymentId, pid)))[0].status).toBe('APPROUVE');
      const ok = await p1.post('/api/pi/complete').send({ paymentId: pid, txid }); // le SDK réessaie
      expect(ok.status).toBe(200); expect(await out(inv1)).toBe(70000); expect(await payCount(inv1)).toBe(2);
      // jamais de clé ni de jeton dans les journaux ou les réponses
      const logs = JSON.stringify(errSpy.mock.calls) + JSON.stringify(bad.body);
      expect(logs).not.toContain(mock.apiKey); expect(logs).not.toContain('token-user-one-0001'); expect(logs).toContain('[pi]');
    } finally { errSpy.mockRestore(); }
  });

  it('une transaction inexistante ou différente n\'est jamais créditée', async () => {
    const { pid } = await startPay(p1, 'uid-1', inv1, 5000);
    await p1.post('/api/pi/approve').send({ paymentId: pid });
    expect((await p1.post('/api/pi/complete').send({ paymentId: pid, txid: 'tx-imaginaire-123' })).status).toBe(409); // pas de transaction chez Pi
    const txid = mock.submitTx(pid);
    expect((await p1.post('/api/pi/complete').send({ paymentId: pid, txid: 'tx-autre-0000000' })).status).toBe(409); // txid du client ≠ txid de Pi
    expect(await out(inv1)).toBe(70000);
    await p1.post('/api/pi/complete').send({ paymentId: pid, txid }); // on termine proprement
    expect(await out(inv1)).toBe(65000);
  });

  it('finalisations simultanées : un seul crédit', async () => {
    const { pid } = await startPay(p1, 'uid-1', inv1, 5000);
    await p1.post('/api/pi/approve').send({ paymentId: pid }); const txid = mock.submitTx(pid);
    const rs = await Promise.all([1, 2, 3, 4, 5].map(() => p1.post('/api/pi/complete').send({ paymentId: pid, txid })));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(await out(inv1)).toBe(60000);
    const rows = await db.select().from(schema.payments).where(eq(schema.payments.externalRef, txid)); expect(rows).toHaveLength(1);
  });
});

describe('annulation, remplacement, paiements incomplets', () => {
  it('annulation par l\'utilisateur : rien n\'est crédité et l\'intention est close', async () => {
    const { pid, intentId } = await startPay(p2, 'uid-2', inv2, 10000);
    await p2.post('/api/pi/approve').send({ paymentId: pid });
    mock.userCancel(pid);
    expect((await p2.post('/api/pi/cancel').send({ paymentId: pid })).status).toBe(200);
    expect((await db.select().from(schema.piPaymentIntents).where(eq(schema.piPaymentIntents.id, intentId)))[0].status).toBe('ANNULE');
    expect((await p2.post('/api/pi/approve').send({ paymentId: pid })).status).toBe(409);
    expect(await out(inv2)).toBe(120000);
  });

  it('un nouveau paiement remplace un paiement ouvert sans transaction', async () => {
    const first = await startPay(p2, 'uid-2', inv2, 10000); await p2.post('/api/pi/approve').send({ paymentId: first.pid });
    const second = await intent(p2, inv2, 20000); expect(second.status).toBe(201);
    expect((await db.select().from(schema.piPaymentIntents).where(eq(schema.piPaymentIntents.id, first.intentId)))[0]).toMatchObject({ status: 'ANNULE', note: 'remplacée' });
    expect(mock.get(first.pid).status.cancelled).toBe(true);
  });

  it('paiement incomplet à la connexion (transaction soumise, application fermée) : finalisé et crédité', async () => {
    await db.update(schema.piPaymentIntents).set({ status: 'ANNULE' });
    const { pid } = await startPay(p2, 'uid-2', inv2, 40000);
    await p2.post('/api/pi/approve').send({ paymentId: pid }); mock.submitTx(pid); // le client plante ici : pas d'appel à /complete
    expect(await out(inv2)).toBe(120000);
    const r = await p2.post('/api/pi/incomplete').send({ paymentId: pid });
    expect(r.body).toMatchObject({ resolved: true, ok: true, creditedFcfa: 40000 }); expect(await out(inv2)).toBe(80000);
    expect((await p2.post('/api/pi/incomplete').send({ paymentId: pid })).body.already).toBe(true); // rejouable
    expect((await p1.post('/api/pi/incomplete').send({ paymentId: pid })).status).toBe(404); // pas celui d'un autre parent
  });

  it('un paiement incomplet est réglé avant d\'en créer un nouveau', async () => {
    const { pid } = await startPay(p2, 'uid-2', inv2, 10000);
    await p2.post('/api/pi/approve').send({ paymentId: pid }); mock.submitTx(pid);
    const next = await intent(p2, inv2, 5000); expect(next.status).toBe(201);
    expect(await out(inv2)).toBe(70000); // l'ancien paiement a été finalisé au passage
    await db.update(schema.piPaymentIntents).set({ status: 'ANNULE' }).where(eq(schema.piPaymentIntents.id, next.body.intentId));
  });
});

describe('réservation et cohérence avec la caisse', () => {
  it('un paiement Pi en cours réserve le montant : la caisse ne peut pas l\'encaisser deux fois', async () => {
    const { pid } = await startPay(p1, 'uid-1', inv3, 50000); await p1.post('/api/pi/approve').send({ paymentId: pid });
    const cash = (amount: number) => cpt.post(`/api/finance/invoices/${inv3}/payments`).send({ amount, method: 'ESPECES' });
    const r = await cash(20000); expect(r.status).toBe(400); expect(r.body.error).toMatch(/en cours de paiement par Pi/);
    expect((await cash(10000)).status).toBe(201); // il reste 10 000 non réservés
    expect((await dir.post(`/api/finance/invoices/${inv3}/cancel`).send({ reason: 'Erreur de facturation' })).status).toBe(409);
    mock.userCancel(pid); await p1.post('/api/pi/cancel').send({ paymentId: pid });
    expect((await cash(20000)).status).toBe(201); // réservation levée
  });

  it('cas limite : facture soldée entre-temps → on ne crédite que le dû, la caisse est alertée du surplus', async () => {
    await db.update(schema.piPaymentIntents).set({ status: 'ANNULE' });
    const { pid, intentId } = await startPay(p1, 'uid-1', inv3, 30000);
    await p1.post('/api/pi/approve').send({ paymentId: pid }); const txid = mock.submitTx(pid);
    await db.update(schema.piPaymentIntents).set({ createdAt: new Date(Date.now() - 45 * 60_000) }).where(eq(schema.piPaymentIntents.id, intentId)); // réservation expirée
    expect((await cpt.post(`/api/finance/invoices/${inv3}/payments`).send({ amount: 30000, method: 'ESPECES' })).status).toBe(201); // la caisse solde la facture
    expect(await out(inv3)).toBe(0);
    const r = await p1.post('/api/pi/complete').send({ paymentId: pid, txid });
    expect(r.status).toBe(200); expect(r.body.creditedFcfa).toBe(0);
    expect(await out(inv3)).toBe(0); // jamais de solde négatif
    const alerts = await db.select().from(schema.notifications).where(eq(schema.notifications.type, 'finance.pi_alert'));
    expect(alerts.length).toBeGreaterThan(0); expect(alerts[0].body ?? '').toMatch(/Remboursement manuel/);
    expect((await db.select().from(schema.auditLogs)).map((a) => a.action)).toContain('pi.surplus');
    expect((await db.select().from(schema.piPaymentIntents).where(eq(schema.piPaymentIntents.id, intentId)))[0]).toMatchObject({ status: 'TERMINE', creditedFcfa: 0 });
  });

  it('le journal reste cohérent : solde du compte = dette de ses factures', async () => {
    const rows = await db.select().from(schema.paymentTransactions);
    const byInv = new Map<string, number>();
    for (const e of rows) byInv.set(e.invoiceId!, (byInv.get(e.invoiceId!) ?? 0) + (['DEBIT', 'REMBOURSEMENT'].includes(e.kind) ? e.amount : e.kind === 'CORRECTION' ? e.amount : -e.amount));
    for (const [id, v] of byInv) { expect(await out(id)).toBe(v); expect(v).toBeGreaterThanOrEqual(0); }
  });
});

describe('vue parent', () => {
  it('le taux et l\'état Pi sont exposés au parent', async () => {
    const [s] = await db.select().from(schema.students).where(eq(schema.students.firstName, 'Ana'));
    const r = await p1.get(`/api/family/children/${s.id}/finance`);
    expect(r.body.pi).toMatchObject({ enabled: true, rateFcfa: 1000, network: 'mainnet' }); expect(JSON.stringify(r.body)).not.toContain(mock.apiKey);
  });
});
