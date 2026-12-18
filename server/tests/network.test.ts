import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db/index.js';
import { closeDb, login, makeClass, makeEnrolledStudent, makeSchool, makeUser, resetDb } from './helpers.js';

type Agent = Awaited<ReturnType<typeof login>>;
let A: Awaited<ReturnType<typeof makeSchool>>, B: Awaited<ReturnType<typeof makeSchool>>, C: Awaited<ReturnType<typeof makeSchool>>;
let root: Agent, dirA: Agent, multi: Agent, secA: Agent, cptA: Agent;

beforeAll(async () => {
  await resetDb();
  A = await makeSchool('NA'); B = await makeSchool('NB'); C = await makeSchool('NC');
  await makeUser('SUPER_ADMIN', 'root@example.com', null); await makeUser('DIRECTEUR', 'dira@example.com', A.school.id); await makeUser('SECRETAIRE', 'seca@example.com', A.school.id); await makeUser('COMPTABLE', 'cpta@example.com', A.school.id);
  const multiUser = await makeUser('DIRECTEUR', 'multi@example.com', A.school.id);
  await db.insert(schema.userSchools).values([{ userId: multiUser.id, schoolId: A.school.id }, { userId: multiUser.id, schoolId: B.school.id }]).onConflictDoNothing();
  const cA = await makeClass(A.school.id, A.year.id, 'CM2', 'CM2 A'); const cB = await makeClass(B.school.id, B.year.id, 'CM2', 'CM2 B');
  await makeUser('PARENT', 'pa@example.com', null); await makeUser('PARENT', 'pb@example.com', null);
  await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: cA.cls.id, parentEmail: 'pa@example.com', firstName: 'A1' });
  await makeEnrolledStudent({ schoolId: B.school.id, yearId: B.year.id, classId: cB.cls.id, parentEmail: 'pb@example.com', firstName: 'B1' });
  [root, dirA, multi, secA, cptA] = await Promise.all(['root', 'dira', 'multi', 'seca', 'cpta'].map((e) => login(`${e}@example.com`)));
  await cptA.post('/api/finance/fees').send({ schoolId: A.school.id, schoolYearId: A.year.id, levelId: cA.level.id, label: 'Scolarité', kind: 'SCOLARITE', amount: 100000 });
  await cptA.post('/api/finance/invoices/generate').send({ classId: cA.cls.id });
  const inv = (await cptA.get(`/api/finance/invoices?schoolId=${A.school.id}`)).body.invoices as { id: string }[];
  await cptA.post('/api/finance/invoices/issue').send({ invoiceIds: inv.map((i) => i.id) });
  await cptA.post(`/api/finance/invoices/${inv[0].id}/payments`).send({ amount: 30000, method: 'ESPECES' });
});
afterAll(async () => { await closeDb(); });

describe('vue d\'ensemble du réseau', () => {
  it('chaque utilisateur ne voit que ses établissements', async () => {
    const names = async (a: Agent) => ((await a.get('/api/admin/network')).body.schools as { code: string }[]).map((s) => s.code).sort();
    expect(await names(root)).toEqual(['NA', 'NB', 'NC']);
    expect(await names(dirA)).toEqual(['NA']);
    expect(await names(multi)).toEqual(['NA', 'NB']);
  });
  it('chiffres exacts et cohérents avec la comptabilité', async () => {
    const r = (await dirA.get('/api/admin/network')).body; const a = r.schools[0];
    expect(a).toMatchObject({ students: 1, classes: 1, finance: { billed: 100000, collected: 30000, outstanding: 70000, overdueInvoices: 0 } });
    expect(r.totals.finance).toMatchObject({ billed: 100000, outstanding: 70000 });
    const all = (await root.get('/api/admin/network')).body; expect(all.totals.students).toBe(2);
    expect(all.schools.find((s: { code: string }) => s.code === 'NB').finance).toMatchObject({ billed: 0, outstanding: 0 });
  });
  it('sans permission financière : aucun chiffre financier', async () => {
    const r = (await secA.get('/api/admin/network')).body; expect(r.finance).toBe(false); expect(r.totals.finance).toBeNull(); expect(r.schools[0].finance).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/billed|outstanding/);
  });
  it('un parent n\'y a pas accès ; les écoles inactives restent visibles du personnel autorisé', async () => {
    const pa = await login('pa@example.com'); expect((await pa.get('/api/admin/network')).status).toBe(403);
    await db.update(schema.schools).set({ active: false }).where(eq(schema.schools.id, C.school.id));
    expect(((await root.get('/api/admin/network')).body.schools as { code: string; active: boolean }[]).find((s) => s.code === 'NC')?.active).toBe(false);
  });
  it('un compte multi-établissements ne peut agir que sur ses établissements', async () => {
    expect((await multi.get(`/api/admin/stats?schoolId=${B.school.id}`)).status).toBe(200);
    expect((await multi.get(`/api/admin/stats?schoolId=${C.school.id}`)).status).toBe(403);
    expect((await dirA.get(`/api/admin/stats?schoolId=${B.school.id}`)).status).toBe(403);
  });
});
