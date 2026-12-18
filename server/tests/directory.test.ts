import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, login, makeClass, makeEnrolledStudent, makeSchool, makeUser, makeTeacher, resetDb } from './helpers.js';

type Agent = Awaited<ReturnType<typeof login>>;
let A: Awaited<ReturnType<typeof makeSchool>>, B: Awaited<ReturnType<typeof makeSchool>>;
let dirA: Agent, cptB: Agent, p1: Agent;
beforeAll(async () => {
  await resetDb(); A = await makeSchool('DIA'); B = await makeSchool('DIB');
  const cls = await makeClass(A.school.id, A.year.id, 'CM2', 'CM2 A');
  await makeUser('PARENT', 'p1@example.com', null); await makeUser('DIRECTEUR', 'dir@example.com', A.school.id); await makeUser('COMPTABLE', 'cptb@example.com', B.school.id);
  await makeTeacher('t1@example.com', A.school.id);
  await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: cls.cls.id, parentEmail: 'p1@example.com', firstName: 'Ana' });
  [dirA, cptB, p1] = await Promise.all(['dir', 'cptb', 'p1'].map((n) => login(`${n}@example.com`)));
});
afterAll(closeDb);

describe('annuaires et filtre par ordre d\'enseignement', () => {
  it('parents, enseignants, remises, moratoires, notes : droits et contenu', async () => {
    const qs = `schoolId=${A.school.id}`;
    const par = await dirA.get(`/api/directory/parents?${qs}`); expect(par.status, JSON.stringify(par.body)).toBe(200);
    expect(par.body.parents).toHaveLength(1); expect(par.body.parents[0].children[0].name).toMatch(/Ana/);
    expect((await dirA.get(`/api/directory/parents?${qs}&order=MATERNEL`)).body.parents).toHaveLength(0);
    expect((await dirA.get(`/api/directory/parents?${qs}&order=PRIMAIRE`)).body.parents).toHaveLength(1);
    expect((await dirA.get(`/api/directory/teachers?${qs}`)).body.teachers).toHaveLength(1);
    for (const r of ['discounts', 'moratoriums', 'assessments']) expect((await dirA.get(`/api/directory/${r}?${qs}`)).status, r).toBe(200);
    for (const r of ['parents', 'teachers', 'discounts', 'moratoriums', 'assessments']) {
      expect((await cptB.get(`/api/directory/${r}?${qs}`)).status, r).toBe(403 as number | 404);
      expect((await p1.get(`/api/directory/${r}?${qs}`)).status, r).toBe(403);
    }
  });
  it('filtre par ordre sur élèves, classes et destinataires', async () => {
    expect((await dirA.get(`/api/students?schoolId=${A.school.id}&order=PRIMAIRE`)).body.total).toBe(1);
    expect((await dirA.get(`/api/students?schoolId=${A.school.id}&order=SECONDAIRE_GENERAL`)).body.total).toBe(0);
    expect((await dirA.get(`/api/structure/classes?schoolId=${A.school.id}&order=MATERNEL`)).body.classes).toHaveLength(0);
    expect((await dirA.get(`/api/structure/classes?schoolId=${A.school.id}&order=PRIMAIRE`)).body.classes[0].order).toBe('PRIMAIRE');
    expect((await dirA.get(`/api/messages/targets`)).body.classes[0].order).toBe('PRIMAIRE');
    expect((await dirA.get(`/api/finance/invoices?schoolId=${A.school.id}&order=PRIMAIRE`)).status).toBe(200);
  });
});
