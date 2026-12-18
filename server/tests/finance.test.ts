import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, pool, schema } from '../src/db/index.js';
import { closeDb, login, makeClass, makeEnrolledStudent, makeSchool, makeUser, resetDb } from './helpers.js';
import { balanceOf } from '../src/lib/money.js';

type Agent = Awaited<ReturnType<typeof login>>;
let A: Awaited<ReturnType<typeof makeSchool>>, B: Awaited<ReturnType<typeof makeSchool>>;
let cls: Awaited<ReturnType<typeof makeClass>>;
let cpt: Agent, cptB: Agent, dir: Agent, teach: Agent, p1: Agent, p2: Agent;
let sAna: string, sBob: string, eAna: string;
let invAna: string, invBob: string;
const PAST = '2020-01-01';

beforeAll(async () => {
  await resetDb();
  A = await makeSchool('ABO'); B = await makeSchool('COT');
  cls = await makeClass(A.school.id, A.year.id, 'CM2', 'CM2 A');
  await makeUser('PARENT', 'p1@example.com', null); await makeUser('PARENT', 'p2@example.com', null);
  await makeUser('COMPTABLE', 'cpt@example.com', A.school.id); await makeUser('COMPTABLE', 'cptb@example.com', B.school.id);
  await makeUser('DIRECTEUR', 'dir@example.com', A.school.id); await makeUser('ENSEIGNANT', 'teach@example.com', A.school.id);
  const ana = await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: cls.cls.id, parentEmail: 'p1@example.com', firstName: 'Ana' });
  const bob = await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: cls.cls.id, parentEmail: 'p2@example.com', firstName: 'Bob' });
  sAna = ana.student.id; sBob = bob.student.id; eAna = ana.enrollment.id;
  [cpt, cptB, dir, teach, p1, p2] = await Promise.all(['cpt', 'cptb', 'dir', 'teach', 'p1', 'p2'].map((n) => login(`${n}@example.com`)));
});
afterAll(closeDb);

const out = async (id: string) => (await cpt.get(`/api/finance/invoices/${id}`)).body.invoice.outstanding as number;
/** Invariant fondamental : dette de chaque facture et de chaque compte = somme signée du journal. */
async function checkLedger() {
  const rows = await db.select().from(schema.paymentTransactions);
  const byInv = new Map<string, { kind: string; amount: number }[]>();
  for (const r of rows) byInv.set(r.invoiceId!, [...(byInv.get(r.invoiceId!) ?? []), r]);
  for (const [id, entries] of byInv) expect(await out(id), `facture ${id}`).toBe(balanceOf(entries));
}

describe('barème et facturation', () => {
  it('seule la comptabilité configure les frais ; isolation entre établissements', async () => {
    const body = { schoolId: A.school.id, schoolYearId: A.year.id, levelId: cls.level.id, label: 'Scolarité', kind: 'SCOLARITE', amount: 100000 };
    expect((await teach.post('/api/finance/fees').send(body)).status).toBe(403);
    expect((await p1.post('/api/finance/fees').send(body)).status).toBe(403);
    expect((await cptB.post('/api/finance/fees').send(body)).status).toBe(403); // autre établissement
    expect((await cpt.post('/api/finance/fees').send(body)).status).toBe(201);
    expect((await cpt.post('/api/finance/fees').send({ ...body, label: 'SCOLARITÉ'.toLowerCase() })).status).toBe(409); // doublon (casse ignorée)
    expect((await cpt.post('/api/finance/fees').send({ ...body, levelId: null, label: 'Inscription', kind: 'INSCRIPTION', amount: 20000 })).status).toBe(201);
    expect((await cpt.post('/api/finance/fees').send({ ...body, label: 'Cantine', kind: 'CANTINE', amount: 15000, optional: true })).status).toBe(201);
    expect((await cpt.post('/api/finance/fees').send({ ...body, label: 'Négatif', amount: -5 })).status).toBe(400);
    expect((await cptB.get(`/api/finance/fees?schoolId=${A.school.id}&schoolYearId=${A.year.id}`)).status).toBe(403);
    expect((await cpt.get(`/api/finance/fees?schoolId=${A.school.id}&schoolYearId=${A.year.id}`)).body.fees).toHaveLength(3);
  });

  it('génère les factures en brouillon (sans le facultatif), de façon idempotente', async () => {
    const r1 = await cpt.post('/api/finance/invoices/generate').send({ classId: cls.cls.id, dueDate: PAST });
    expect(r1.body).toMatchObject({ created: 2, skipped: 0 });
    expect((await cpt.post('/api/finance/invoices/generate').send({ classId: cls.cls.id })).body).toMatchObject({ created: 0, skipped: 2 });
    const list = (await cpt.get(`/api/finance/invoices?schoolId=${A.school.id}`)).body.invoices;
    expect(list).toHaveLength(2);
    expect(list.every((i: { status: string; total: number; number: unknown }) => i.status === 'BROUILLON' && i.total === 120000 && i.number === null)).toBe(true);
    invAna = list.find((i: { student: { id: string } }) => i.student.id === sAna).id; invBob = list.find((i: { student: { id: string } }) => i.student.id === sBob).id;
    // Un parent ne voit rien d'un brouillon
    expect((await p1.get(`/api/family/children/${sAna}/finance`)).body.invoices).toHaveLength(0);
  });

  it('un brouillon est modifiable ; une facture émise est immuable', async () => {
    const d = await cpt.patch(`/api/finance/invoices/${invBob}`).send({ items: [{ label: 'Scolarité', kind: 'SCOLARITE', amount: 100000 }, { label: 'Inscription', kind: 'INSCRIPTION', amount: 20000 }, { label: 'Uniforme', kind: 'UNIFORME', amount: 10000 }] });
    expect(d.status).toBe(200); expect(d.body.invoice.total).toBe(130000);
    expect((await cpt.patch(`/api/finance/invoices/${invBob}`).send({ items: [] })).status).toBe(400);
  });

  it('émet avec numérotation séquentielle, débite le compte et prévient le parent', async () => {
    expect((await teach.post('/api/finance/invoices/issue').send({ invoiceIds: [invAna] })).status).toBe(403);
    const r = await cpt.post('/api/finance/invoices/issue').send({ invoiceIds: [invAna, invBob] });
    expect(r.body.issued).toBe(2);
    const nums = r.body.results.map((x: { number: string }) => x.number).sort();
    expect(nums).toEqual(['FA-ABO-2026-2027-00001', 'FA-ABO-2026-2027-00002']);
    expect((await cpt.post('/api/finance/invoices/issue').send({ invoiceIds: [invAna] })).body.results[0].ok).toBe(false); // déjà émise
    expect(await out(invAna)).toBe(120000); expect(await out(invBob)).toBe(130000);
    const notifs = await db.select().from(schema.notifications).where(eq(schema.notifications.type, 'finance.invoice'));
    expect(notifs).toHaveLength(2);
    // immuable
    expect((await cpt.patch(`/api/finance/invoices/${invAna}`).send({ items: [{ label: 'Autre frais', kind: 'AUTRE', amount: 1 }] })).status).toBe(409);
    expect((await cpt.delete(`/api/finance/invoices/${invAna}`)).status).toBe(409);
    await checkLedger();
  });
});

describe('paiements', () => {
  let pay1: string;
  it('refuse les montants invalides, le trop-perçu, Pi Network manuel et les références manquantes', async () => {
    const post = (b: object, a = cpt) => a.post(`/api/finance/invoices/${invAna}/payments`).send(b);
    expect((await post({ amount: 0, method: 'ESPECES' })).status).toBe(400);
    expect((await post({ amount: 10.5, method: 'ESPECES' })).status).toBe(400);
    expect((await post({ amount: 5000, method: 'PI_NETWORK' })).status).toBe(400);
    expect((await post({ amount: 5000, method: 'VIREMENT' })).status).toBe(400); // référence obligatoire
    expect((await post({ amount: 120001, method: 'ESPECES' })).body.error).toMatch(/dépasse le reste à payer/);
    expect((await post({ amount: 5000, method: 'ESPECES', paidAt: '2999-01-01' })).status).toBe(400);
    expect((await post({ amount: 5000, method: 'ESPECES' }, p1)).status).toBe(403);
    expect((await post({ amount: 5000, method: 'ESPECES' }, cptB)).status).toBe(404); // facture d'un autre établissement : invisible
    expect(await out(invAna)).toBe(120000);
  });

  it('enregistre un paiement partiel puis le solde ; reçus numérotés', async () => {
    const a = await cpt.post(`/api/finance/invoices/${invAna}/payments`).send({ amount: 50000, method: 'ESPECES' });
    expect(a.status).toBe(201); expect(a.body.payment.reference).toBe('RC-ABO-2026-2027-00001'); expect(a.body.outstanding).toBe(70000);
    pay1 = a.body.payment.id;
    expect((await cpt.get(`/api/finance/invoices/${invAna}`)).body.invoice.status).toBe('PARTIELLE');
    const b = await cpt.post(`/api/finance/invoices/${invAna}/payments`).send({ amount: 70000, method: 'MOBILE_MONEY', externalRef: 'MM-998877' });
    expect(b.status).toBe(201); expect(b.body.payment.reference).toBe('RC-ABO-2026-2027-00002'); expect(b.body.outstanding).toBe(0);
    expect((await cpt.get(`/api/finance/invoices/${invAna}`)).body.invoice.status).toBe('PAYEE');
    expect((await cpt.post(`/api/finance/invoices/${invAna}/payments`).send({ amount: 1, method: 'ESPECES' })).status).toBe(409); // déjà soldée
    await checkLedger();
  });

  it('une même référence Mobile Money ne peut pas être enregistrée deux fois', async () => {
    const r = await cpt.post(`/api/finance/invoices/${invBob}/payments`).send({ amount: 1000, method: 'MOBILE_MONEY', externalRef: 'MM-998877' });
    expect(r.status).toBe(409);
    expect(await out(invBob)).toBe(130000);
  });

  it('deux paiements simultanés du solde complet : un seul passe (pas de trop-perçu)', async () => {
    const reqs = await Promise.all([1, 2, 3, 4].map(() => cpt.post(`/api/finance/invoices/${invBob}/payments`).send({ amount: 130000, method: 'ESPECES' })));
    expect(reqs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await out(invBob)).toBe(0);
    const pays = await db.select().from(schema.payments).where(eq(schema.payments.invoiceId, invBob));
    expect(pays).toHaveLength(1);
    await checkLedger();
  });

  it('le reçu PDF est accessible au personnel de l\'école et au parent concerné uniquement', async () => {
    const pdf = (a: Agent, url: string) => a.get(url).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    const s = await pdf(cpt, `/api/finance/payments/${pay1}/receipt`);
    expect(s.status).toBe(200); expect(s.headers['content-type']).toBe('application/pdf'); expect((s.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await pdf(p1, `/api/family/payments/${pay1}/receipt`)).status).toBe(200);
    expect((await pdf(p2, `/api/family/payments/${pay1}/receipt`)).status).toBe(404); // autre famille
    expect((await pdf(cptB, `/api/finance/payments/${pay1}/receipt`)).status).toBe(404); // autre établissement
    expect((await pdf(teach, `/api/finance/payments/${pay1}/receipt`)).status).toBe(403);
    expect((await pdf(p1, `/api/finance/payments/${pay1}/receipt`)).status).toBe(403);
  });

  it('annuler un paiement exige la permission d\'ajustement et passe par une écriture corrective', async () => {
    expect((await cpt.post(`/api/finance/payments/${pay1}/reverse`).send({ reason: 'Erreur de saisie' })).status).toBe(403);
    expect((await dir.post(`/api/finance/payments/${pay1}/reverse`).send({ reason: 'ok' })).status).toBe(400); // motif trop court
    const r = await dir.post(`/api/finance/payments/${pay1}/reverse`).send({ reason: 'Erreur de saisie du caissier' });
    expect(r.status).toBe(200);
    expect(await out(invAna)).toBe(50000); expect(r.body.invoice.status).toBe('PARTIELLE');
    expect((await dir.post(`/api/finance/payments/${pay1}/reverse`).send({ reason: 'Encore une fois' })).status).toBe(409);
    const kinds = (await db.select().from(schema.paymentTransactions).where(eq(schema.paymentTransactions.invoiceId, invAna))).map((e) => e.kind).sort();
    expect(kinds).toEqual(['CREDIT', 'CREDIT', 'DEBIT', 'REMBOURSEMENT']); // rien n'a été effacé
    await checkLedger();
  });

  it('le journal est en ajout seul, même pour un accès SQL direct', async () => {
    await expect(pool.query(`update payment_transactions set amount = 1`)).rejects.toThrow(/ajout seul/);
    await expect(pool.query(`delete from payment_transactions`)).rejects.toThrow(/ajout seul/);
  });
});

describe('remises, échéancier, moratoires', () => {
  it('remises : permission dédiée, plafonnées au reste à payer, révocables par écriture corrective', async () => {
    const d = (a: Agent, b: object) => a.post(`/api/finance/invoices/${invAna}/discounts`).send(b);
    expect((await d(teach, { type: 'POURCENTAGE', value: 10, reason: 'Fratrie' })).status).toBe(403);
    expect((await d(dir, { type: 'POURCENTAGE', value: 101, reason: 'Trop grand' })).status).toBe(400);
    expect((await d(dir, { type: 'MONTANT', value: 60000, reason: 'Dépasse le reste' })).status).toBe(400);
    expect((await d(dir, { type: 'POURCENTAGE', value: 10, reason: '' })).status).toBe(400);
    const r = await d(dir, { type: 'POURCENTAGE', value: 10, reason: 'Fratrie (2e enfant)' });
    expect(r.status).toBe(201); expect(r.body.discounts[0].amount).toBe(12000); // 10 % du total (120 000)
    expect(await out(invAna)).toBe(38000);
    const rev = await dir.post(`/api/finance/discounts/${r.body.discounts[0].id}/revoke`).send({ reason: 'Justificatif non fourni' });
    expect(rev.status).toBe(200); expect(await out(invAna)).toBe(50000);
    expect((await dir.post(`/api/finance/discounts/${r.body.discounts[0].id}/revoke`).send({ reason: 'Deuxième fois' })).status).toBe(409);
    // remise de solde : la facture devient payée
    const full = await d(dir, { type: 'MONTANT', value: 50000, reason: 'Bourse du mérite' });
    expect(full.status).toBe(201); expect(full.body.invoice.status).toBe('PAYEE');
    await checkLedger();
  });

  it('échéancier et moratoire : retard calculé, prolongation tracée', async () => {
    // facture manuelle pour Ana, émise avec une date limite passée
    const c = await cpt.post('/api/finance/invoices').send({ enrollmentId: eAna, dueDate: PAST, items: [{ label: 'Fournitures', kind: 'FOURNITURES', amount: 30000 }] });
    expect(c.status).toBe(201); const id = c.body.invoice.id as string;
    await cpt.post('/api/finance/invoices/issue').send({ invoiceIds: [id] });
    let det = (await cpt.get(`/api/finance/invoices/${id}`)).body;
    expect(det.invoice.overdue).toBe(30000);
    // moratoire sans échéancier
    expect((await teach.post(`/api/finance/invoices/${id}/moratoriums`).send({ newDueDate: '2999-01-01', reason: 'Famille en difficulté' })).status).toBe(403);
    expect((await dir.post(`/api/finance/invoices/${id}/moratoriums`).send({ newDueDate: '2019-01-01', reason: 'Date antérieure' })).status).toBe(400);
    expect((await dir.post(`/api/finance/invoices/${id}/moratoriums`).send({ newDueDate: '2999-01-01', reason: 'Trop long' })).status).toBe(400);
    const nd = new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10);
    const m = await dir.post(`/api/finance/invoices/${id}/moratoriums`).send({ newDueDate: nd, reason: 'Famille en difficulté' });
    // l'ancienne date limite (2020) est très loin de nd (> 1 an) → refusé ; on prolonge d'abord par étapes
    expect(m.status).toBe(400);
    // Avec échéancier : plan de 2 échéances, la 1re passée, la 2e future
    const future = new Date(Date.now() + 90 * 86400_000).toISOString().slice(0, 10);
    expect((await cpt.put(`/api/finance/invoices/${id}/plan`).send({ installments: [{ dueDate: PAST, amount: 10000 }, { dueDate: future, amount: 10000 }] })).status).toBe(400); // somme ≠ total
    const pl = await cpt.put(`/api/finance/invoices/${id}/plan`).send({ installments: [{ dueDate: PAST, amount: 10000 }, { dueDate: future, amount: 20000 }] });
    expect(pl.status).toBe(200); expect(pl.body.invoice.overdue).toBe(10000);
    const first = pl.body.installments.find((p: { dueDate: string }) => p.dueDate === PAST).id;
    const mo = await dir.post(`/api/finance/invoices/${id}/moratoriums`).send({ planId: first, newDueDate: new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10), reason: 'Délai de 3 semaines accordé' });
    expect(mo.status).toBe(400); // > 1 an après l'échéance de 2020
    // une échéance récente : refaire un plan avec une échéance échue il y a peu
    const recent = new Date(Date.now() - 10 * 86400_000).toISOString().slice(0, 10);
    await cpt.put(`/api/finance/invoices/${id}/plan`).send({ installments: [{ dueDate: recent, amount: 10000 }, { dueDate: future, amount: 20000 }] });
    det = (await cpt.get(`/api/finance/invoices/${id}`)).body; expect(det.invoice.overdue).toBe(10000);
    const rid = det.installments.find((p: { dueDate: string }) => p.dueDate === recent).id;
    const ok = await dir.post(`/api/finance/invoices/${id}/moratoriums`).send({ planId: rid, newDueDate: nd, reason: 'Délai de 3 semaines accordé' });
    expect(ok.status).toBe(201); expect(ok.body.invoice.overdue).toBe(0); expect(ok.body.moratoriums[0]).toMatchObject({ status: 'ACTIF', oldDueDate: recent, newDueDate: nd });
    // modifier l'échéancier alors qu'un moratoire s'y rattache est refusé
    expect((await cpt.put(`/api/finance/invoices/${id}/plan`).send({ installments: [] })).status).toBe(409);
    // annuler le moratoire → le retard réapparaît
    const cancelled = await dir.post(`/api/finance/moratoriums/${ok.body.moratoriums[0].id}/cancel`).send({});
    expect(cancelled.body.invoice.overdue).toBe(10000);
    // paiement de 10 000 : l'échéance échue est couverte
    await cpt.post(`/api/finance/invoices/${id}/payments`).send({ amount: 10000, method: 'ESPECES' });
    expect((await cpt.get(`/api/finance/invoices/${id}`)).body.invoice.overdue).toBe(0);
    await checkLedger();
  });

  it('annulation de facture : refusée avec paiement, autorisée sinon, puis regénération possible', async () => {
    const c = await cpt.post('/api/finance/invoices').send({ enrollmentId: eAna, items: [{ label: 'Transport', kind: 'TRANSPORT', amount: 25000 }] });
    const id = c.body.invoice.id as string; await cpt.post('/api/finance/invoices/issue').send({ invoiceIds: [id] });
    await cpt.post(`/api/finance/invoices/${id}/payments`).send({ amount: 1000, method: 'ESPECES' });
    expect((await dir.post(`/api/finance/invoices/${id}/cancel`).send({ reason: 'Erreur de facturation' })).status).toBe(409);
    const [p] = await db.select().from(schema.payments).where(eq(schema.payments.invoiceId, id));
    await dir.post(`/api/finance/payments/${p.id}/reverse`).send({ reason: 'Remboursement à la famille' });
    expect((await cpt.post(`/api/finance/invoices/${id}/cancel`).send({ reason: 'Erreur de facturation' })).status).toBe(403);
    const r = await dir.post(`/api/finance/invoices/${id}/cancel`).send({ reason: 'Erreur de facturation' });
    expect(r.status).toBe(200); expect(r.body.invoice.status).toBe('ANNULEE'); expect(r.body.invoice.outstanding).toBe(0);
    expect((await cpt.post(`/api/finance/invoices/${id}/payments`).send({ amount: 1, method: 'ESPECES' })).status).toBe(409);
    await checkLedger();
  });
});

describe('vue parent, rapports, exports', () => {
  it('le parent voit uniquement les factures émises de ses enfants', async () => {
    const a = await p1.get(`/api/family/children/${sAna}/finance`);
    expect(a.status).toBe(200);
    expect(a.body.invoices.length).toBeGreaterThanOrEqual(2);
    expect(a.body.invoices.every((i: { status: string }) => ['EMISE', 'PARTIELLE', 'PAYEE'].includes(i.status))).toBe(true);
    expect(a.body.balance).toBe(a.body.invoices.reduce((s: number, i: { outstanding: number }) => s + i.outstanding, 0));
    expect((await p2.get(`/api/family/children/${sAna}/finance`)).status).toBe(404);
    expect((await p1.get(`/api/family/children/${sBob}/finance`)).status).toBe(404);
  });

  it('tableau de bord : totaux cohérents avec le journal', async () => {
    const s = (await cpt.get(`/api/finance/summary?schoolId=${A.school.id}&schoolYearId=${A.year.id}`)).body;
    const ledger = await db.select().from(schema.paymentTransactions);
    const debt = balanceOf(ledger);
    expect(s.outstanding).toBe(debt);
    expect(s.invoiced - s.collected).toBe(s.outstanding);
    expect(s.byClass[0].className).toBe('CM2 A');
    expect((await cptB.get(`/api/finance/summary?schoolId=${A.school.id}&schoolYearId=${A.year.id}`)).status).toBe(403);
    expect((await teach.get(`/api/finance/summary?schoolId=${A.school.id}&schoolYearId=${A.year.id}`)).status).toBe(403);
  });

  it('exports CSV protégés ; relances dédupliquées sur 7 jours', async () => {
    const csv = await cpt.get(`/api/finance/export/invoices.csv?schoolId=${A.school.id}&schoolYearId=${A.year.id}`);
    expect(csv.status).toBe(200); expect(csv.headers['content-type']).toMatch(/text\/csv/); expect(csv.text.startsWith('\uFEFFFacture;Statut')).toBe(true);
    expect((await cptB.get(`/api/finance/export/payments.csv?schoolId=${A.school.id}&schoolYearId=${A.year.id}`)).status).toBe(403);
    const r1 = await cpt.post('/api/finance/reminders').send({ schoolId: A.school.id, schoolYearId: A.year.id });
    expect(r1.status).toBe(200);
    const r2 = await cpt.post('/api/finance/reminders').send({ schoolId: A.school.id, schoolYearId: A.year.id });
    expect(r2.body.sent).toBe(0); expect(r2.body.skipped).toBe(r1.body.sent);
  });

  it('toutes les opérations sensibles sont dans le journal d\'audit', async () => {
    const actions = new Set((await db.select().from(schema.auditLogs)).map((a) => a.action));
    for (const a of ['fee.create', 'invoice.generate', 'invoice.issue', 'payment.record', 'payment.reverse', 'discount.grant', 'discount.revoke', 'invoice.plan', 'moratorium.grant', 'moratorium.cancel', 'invoice.cancel'])
      expect(actions.has(a), a).toBe(true);
  });
});
