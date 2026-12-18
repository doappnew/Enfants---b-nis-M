import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedLibrary } from '../src/db/seedLibrary.js';
import { closeDb, login, makeClass, makeEnrolledStudent, makeSchool, makeUser, resetDb } from './helpers.js';

type Agent = Awaited<ReturnType<typeof login>>;
let A: Awaited<ReturnType<typeof makeSchool>>;
let adm: Agent, cpt: Agent, p1: Agent, p2: Agent;
let sAna: string, sBob: string;
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const add = (a: Agent, fields: Record<string, string>, file: Buffer = pdf, name = 'guide.pdf', type = 'application/pdf') => {
  let r = a.post('/api/shop/admin/products'); for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
  return r.attach('file', file, { filename: name, contentType: type });
};

beforeAll(async () => {
  await resetDb();
  A = await makeSchool('SHP');
  const cm2 = await makeClass(A.school.id, A.year.id, 'CM2', 'CM2 A'); const ci = await makeClass(A.school.id, A.year.id, 'CI', 'CI A');
  await makeUser('PARENT', 'p1@example.com', null); await makeUser('PARENT', 'p2@example.com', null);
  await makeUser('SECRETAIRE', 'adm@example.com', A.school.id); await makeUser('COMPTABLE', 'cpt@example.com', A.school.id);
  sAna = (await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: cm2.cls.id, parentEmail: 'p1@example.com', firstName: 'Ana' })).student.id;
  sBob = (await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: ci.cls.id, parentEmail: 'p2@example.com', firstName: 'Bob' })).student.id;
  [adm, cpt, p1, p2] = await Promise.all(['adm', 'cpt', 'p1', 'p2'].map((n) => login(`${n}@example.com`)));
});
afterAll(closeDb);

describe('boutique pédagogique', () => {
  let cm2Id: string, ciId: string, invoiceId: string;
  it('seule la gestion de contenu ajoute ; PDF valide exigé', async () => {
    expect((await add(cpt, { title: 'X', price: '5', levelCode: 'CM2', schoolId: A.school.id })).status).toBe(403);
    expect((await add(p1, { title: 'X', price: '5', levelCode: 'CM2', schoolId: A.school.id })).status).toBe(403);
    expect((await add(adm, { title: 'Faux', price: '5', levelCode: 'CM2', schoolId: A.school.id }, Buffer.from('MZ not a pdf'))).status).toBe(400);
    expect((await add(adm, { title: 'Faux', price: '5', levelCode: 'CM2', schoolId: A.school.id }, pdf, 'a.png', 'image/png')).status).toBe(400);
    expect((await add(adm, { title: 'Prix nul', price: '0', levelCode: 'CM2', schoolId: A.school.id })).status).toBe(400);
    const a = await add(adm, { title: 'Guide CM2 maths', description: 'Révisions', kind: 'GUIDE', price: '12', levelCode: 'CM2', schoolId: A.school.id });
    expect(a.status, JSON.stringify(a.body)).toBe(201); cm2Id = a.body.product.id;
    const b = await add(adm, { title: 'Cours CI lecture', price: '8', levelCode: 'CI', schoolId: A.school.id });
    expect(b.status).toBe(201); ciId = b.body.product.id;
  });
  it('catalogue public sans fichier ; catalogue parent filtré par niveau de l\'enfant', async () => {
    const pubr = await (await import('./helpers.js')).api().get('/api/public/shop');
    expect(pubr.body.products).toHaveLength(2); expect(JSON.stringify(pubr.body)).not.toMatch(/storage|fileName/);
    const c = await p1.get(`/api/shop/catalog?studentId=${sAna}`);
    expect(c.body.products.map((p: { id: string }) => p.id)).toEqual([cm2Id]);
    expect((await p1.get(`/api/shop/catalog?studentId=${sBob}`)).status).toBe(404); // enfant d'une autre famille
  });
  it('commande → facture ; pas de téléchargement avant paiement ; commande idempotente', async () => {
    expect((await p1.post('/api/shop/orders').send({ productId: ciId, studentId: sAna })).status).toBe(404); // mauvais niveau
    expect((await p2.post('/api/shop/orders').send({ productId: cm2Id, studentId: sAna })).status).toBe(404); // pas son enfant
    const o = await p1.post('/api/shop/orders').send({ productId: cm2Id, studentId: sAna });
    expect(o.status).toBe(201); invoiceId = o.body.invoiceId;
    expect((await p1.post('/api/shop/orders').send({ productId: cm2Id, studentId: sAna })).body.invoiceId).toBe(invoiceId);
    expect((await p1.get(`/api/shop/files/${cm2Id}?studentId=${sAna}`)).status).toBe(403);
    expect((await p1.get(`/api/shop/catalog?studentId=${sAna}`)).body.products[0].state).toBe('PENDING');
    expect((await p1.get('/api/shop/library')).body.items).toHaveLength(0);
  });
  it('après paiement : téléchargement par le bon parent seulement', async () => {
    expect((await cpt.post(`/api/finance/invoices/${invoiceId}/payments`).send({ amount: 12, method: 'ESPECES' })).status).toBe(201);
    const f = await p1.get(`/api/shop/files/${cm2Id}?studentId=${sAna}`);
    expect(f.status).toBe(200); expect(f.headers['content-type']).toMatch(/pdf/); expect(f.headers['cache-control']).toMatch(/no-store/);
    expect((await p2.get(`/api/shop/files/${cm2Id}?studentId=${sAna}`)).status).toBe(404);
    expect((await p2.get(`/api/shop/files/${cm2Id}?studentId=${sBob}`)).status).toBe(403);
    const lib = await p1.get('/api/shop/library'); expect(lib.body.items).toHaveLength(1);
    expect((await p1.post('/api/shop/orders').send({ productId: cm2Id, studentId: sAna })).status).toBe(409);
    expect((await p1.get(`/api/shop/catalog?studentId=${sAna}`)).body.products[0].state).toBe('OWNED');
  });
  it('administration : masquer un produit déjà vendu, supprimer un produit sans vente', async () => {
    expect((await adm.delete(`/api/shop/admin/products/${cm2Id}`)).body).toMatchObject({ hidden: true });
    expect((await p1.get(`/api/shop/catalog?studentId=${sAna}`)).body.products).toHaveLength(0);
    expect((await p1.get(`/api/shop/files/${cm2Id}?studentId=${sAna}`)).status).toBe(200); // acheté = conservé
    expect((await adm.delete(`/api/shop/admin/products/${ciId}`)).body).toMatchObject({ deleted: true });
    const pa = await adm.patch(`/api/shop/admin/products/${cm2Id}`).send({ price: 15, active: true }); expect(pa.status).toBe(200);
    expect((await adm.get(`/api/shop/admin/products`)).body.products[0]).toMatchObject({ price: 15, paid: 1 });
  });
});

describe('frais d\'inscription et guides d\'exemple', () => {
  it('un enfant en cours d\'inscription obtient la facture du dossier (idempotente) et peut acheter un guide d\'exemple', async () => {
    const lines = await seedLibrary(); expect(lines[0]).toMatch(/ajouté/); expect((await seedLibrary())[0]).toMatch(/0 guide/);
    await makeUser('PARENT', 'p3@example.com', null); const p3 = await login('p3@example.com');
    const kid = await p3.post('/api/students/mine').send({ firstName: 'Zoé', lastName: 'Test', birthDate: '2018-03-03', gender: 'F' }); expect(kid.status, JSON.stringify(kid.body)).toBe(201);
    const { db, schema } = await import('../src/db/index.js'); const { eq, and } = await import('drizzle-orm');
    const [lvl] = await db.select().from(schema.levels).where(and(eq(schema.levels.schoolId, A.school.id), eq(schema.levels.code, 'CP')));
    const app = await p3.post('/api/applications/mine').send({ studentId: kid.body.child.id, schoolId: A.school.id, schoolYearId: A.year.id, levelId: lvl.id });
    expect(app.status, JSON.stringify(app.body)).toBe(201);
    const f = await p3.post(`/api/applications/mine/${app.body.application.id}/fee-invoice`); expect(f.status).toBe(201);
    expect((await p3.post(`/api/applications/mine/${app.body.application.id}/fee-invoice`)).body.invoiceId).toBe(f.body.invoiceId);
    expect((await p2.post(`/api/applications/mine/${app.body.application.id}/fee-invoice`)).status).toBe(404);
    const fin = await p3.get(`/api/family/children/${kid.body.child.id}/finance`); expect(fin.body.invoices[0].items[0].amount).toBe(1);
    const cat = await p3.get(`/api/shop/catalog?studentId=${kid.body.child.id}`);
    const g = cat.body.products.find((p: { title: string }) => /CP/.test(p.title)); expect(g).toBeTruthy();
    const o = await p3.post('/api/shop/orders').send({ productId: g.id, studentId: kid.body.child.id }); expect(o.status).toBe(201);
    expect((await cpt.post(`/api/finance/invoices/${o.body.invoiceId}/payments`).send({ amount: g.price, method: 'ESPECES' })).status).toBe(201);
    const dl = await p3.get(`/api/shop/files/${g.id}?studentId=${kid.body.child.id}`); expect(dl.status).toBe(200);
    expect(dl.body.subarray?.(0, 5).toString() ?? String(dl.text).slice(0, 5)).toMatch(/%PDF/);
  });
});
