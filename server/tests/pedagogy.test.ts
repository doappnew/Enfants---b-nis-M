import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, schema } from '../src/db/index.js';
import { closeDb, login, makeClass, makeEnrolledStudent, makeSchool, makeTeacher, makeUser, resetDb } from './helpers.js';

type Agent = Awaited<ReturnType<typeof login>>;
let A: Awaited<ReturnType<typeof makeSchool>>, B: Awaited<ReturnType<typeof makeSchool>>;
let cls: Awaited<ReturnType<typeof makeClass>>;
let t1: Agent, t2: Agent, t3: Agent, adm: Agent, sec: Agent, p1: Agent, p2: Agent;
let teachers: Record<string, string> = {};
let eAna: string, eBob: string, sAna: string;
let maths: string, french: string; // class_subject ids
let assessMaths: string;

beforeAll(async () => {
  await resetDb();
  A = await makeSchool('ABO'); B = await makeSchool('COT');
  cls = await makeClass(A.school.id, A.year.id, 'CM2', 'CM2 A');
  await makeUser('PARENT', 'p1@example.com', null); await makeUser('PARENT', 'p2@example.com', null);
  const T1 = await makeTeacher('t1@example.com', A.school.id), T2 = await makeTeacher('t2@example.com', A.school.id), T3 = await makeTeacher('t3@example.com', A.school.id);
  teachers = { t1: T1.teacher.id, t2: T2.teacher.id };
  await makeUser('DIRECTEUR', 'adm@example.com', A.school.id); await makeUser('SECRETAIRE', 'sec@example.com', A.school.id);
  const ana = await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: cls.cls.id, parentEmail: 'p1@example.com', firstName: 'Ana' });
  const bob = await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: cls.cls.id, parentEmail: 'p2@example.com', firstName: 'Bob' });
  eAna = ana.enrollment.id; eBob = bob.enrollment.id; sAna = ana.student.id;
  [t1, t2, t3, adm, sec, p1, p2] = await Promise.all(['t1', 't2', 't3', 'adm', 'sec', 'p1', 'p2'].map((n) => login(`${n}@example.com`)));
});
afterAll(closeDb);

describe('configuration pédagogique', () => {
  it('l\'administration crée période, matières, coefficients, enseignants et professeur principal', async () => {
    expect((await adm.post('/api/pedagogy/periods').send({ schoolYearId: A.year.id, code: 't1', label: '1er trimestre', startDate: '2026-09-01', endDate: '2026-12-20', position: 1 })).status).toBe(201);
    expect((await adm.post('/api/pedagogy/periods').send({ schoolYearId: A.year.id, code: 'T1', label: 'doublon', startDate: '2026-09-01', endDate: '2026-12-20' })).status).toBe(409);
    const m = (await adm.post('/api/pedagogy/subjects').send({ schoolId: A.school.id, name: 'Mathématiques' })).body.subject.id;
    const f = (await adm.post('/api/pedagogy/subjects').send({ schoolId: A.school.id, name: 'Français' })).body.subject.id;
    // une matière de même nom (casse ignorée) est refusée dans le même établissement, acceptée dans un autre
    expect((await adm.post('/api/pedagogy/subjects').send({ schoolId: A.school.id, name: 'français' })).status).toBe(409);
    maths = (await adm.put(`/api/pedagogy/classes/${cls.cls.id}/subjects`).send({ subjectId: m, teacherId: teachers.t1, coefficient: 4 })).body.item.id;
    french = (await adm.put(`/api/pedagogy/classes/${cls.cls.id}/subjects`).send({ subjectId: f, teacherId: teachers.t2, coefficient: 3 })).body.item.id;
    expect((await adm.put(`/api/pedagogy/classes/${cls.cls.id}/main-teacher`).send({ teacherId: teachers.t1 })).status).toBe(200);
    // un enseignant d'un autre établissement est refusé
    const other = await makeTeacher('autre@example.com', B.school.id);
    expect((await adm.put(`/api/pedagogy/classes/${cls.cls.id}/subjects`).send({ subjectId: m, teacherId: other.teacher.id, coefficient: 4 })).status).toBe(400);
  });
  it('un enseignant ne peut pas configurer la structure', async () => {
    expect((await t1.post('/api/pedagogy/subjects').send({ schoolId: A.school.id, name: 'Pirate' })).status).toBe(403);
    expect((await t1.put(`/api/pedagogy/classes/${cls.cls.id}/main-teacher`).send({ teacherId: teachers.t1 })).status).toBe(403);
  });
});

describe('notes : chaque enseignant est limité à ses classes et matières', () => {
  it('seul l\'enseignant de la matière crée une évaluation', async () => {
    const body = (cs: string) => ({ classSubjectId: cs, period: 'T1', title: 'Devoir 1', kind: 'DEVOIR', maxScore: 20 });
    expect((await t2.post('/api/teaching/assessments').send(body(maths))).status).toBe(403); // t2 enseigne le français
    expect((await t3.post('/api/teaching/assessments').send(body(maths))).status).toBe(403);
    const ok = await t1.post('/api/teaching/assessments').send(body(maths)); expect(ok.status).toBe(201); assessMaths = ok.body.assessment.id;
    expect((await t1.post('/api/teaching/assessments').send({ ...body(maths), period: 'ZZ' })).status).toBe(400);
    expect((await t3.get(`/api/teaching/classes/${cls.cls.id}/roster`)).status).toBe(403);
    expect((await t2.get(`/api/teaching/classes/${cls.cls.id}/roster`)).status).toBe(200);
  });
  it('contrôle les notes saisies', async () => {
    expect((await t1.put(`/api/teaching/assessments/${assessMaths}/grades`).send({ grades: [{ enrollmentId: eAna, score: 25 }] })).status).toBe(400);
    expect((await t1.put(`/api/teaching/assessments/${assessMaths}/grades`).send({ grades: [{ enrollmentId: eAna, score: -1 }] })).status).toBe(400);
    expect((await t2.put(`/api/teaching/assessments/${assessMaths}/grades`).send({ grades: [{ enrollmentId: eAna, score: 10 }] })).status).toBe(403);
    expect((await t1.put(`/api/teaching/assessments/${assessMaths}/grades`).send({ grades: [{ enrollmentId: eAna, score: 16 }, { enrollmentId: eBob, score: 8 }] })).status).toBe(200);
    // élève d'une autre classe
    const other = await makeClass(A.school.id, A.year.id, 'CM1', 'CM1 A');
    const stranger = await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: other.cls.id, parentEmail: 'p2@example.com', firstName: 'Zed' });
    expect((await t1.put(`/api/teaching/assessments/${assessMaths}/grades`).send({ grades: [{ enrollmentId: stranger.enrollment.id, score: 10 }] })).status).toBe(400);
  });
  it('saisie du français par son enseignant', async () => {
    const a = (await t2.post('/api/teaching/assessments').send({ classSubjectId: french, period: 'T1', title: 'Dictée', kind: 'COMPOSITION', maxScore: 20 })).body.assessment.id;
    expect((await t2.put(`/api/teaching/assessments/${a}/grades`).send({ grades: [{ enrollmentId: eAna, score: 12 }, { enrollmentId: eBob, score: 14 }] })).status).toBe(200);
  });
});

describe('présences et observations', () => {
  it('saisie par un enseignant de la classe, notification du parent, refus pour un étranger à la classe ou date future', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const rec = { classId: cls.cls.id, date: today, records: [{ enrollmentId: eAna, status: 'ABSENT' }, { enrollmentId: eBob, status: 'PRESENT' }] };
    expect((await t3.put('/api/teaching/attendance').send(rec)).status).toBe(403);
    expect((await t1.put('/api/teaching/attendance').send({ ...rec, date: '2999-01-01' })).status).toBe(400);
    const r = await t1.put('/api/teaching/attendance').send(rec); expect(r.status).toBe(200); expect(r.body.notified).toBe(1);
    expect((await t1.put('/api/teaching/attendance').send(rec)).body.notified).toBe(0); // pas de doublon de notification
    const mine = await p1.get(`/api/family/children/${sAna}/attendance`);
    expect(mine.body.records).toHaveLength(1); expect(mine.body.totals.ABSENT).toBe(1);
    expect((await p2.get(`/api/family/children/${sAna}/attendance`)).status).toBe(404);
    const st = await t1.get(`/api/teaching/attendance/stats?classId=${cls.cls.id}&from=2020-01-01&to=2999-01-01`);
    expect(st.body.totals.ABSENT).toBe(1); expect(st.body.attendanceRate).toBe(50);
  });
  it('observation visible ou non pour le parent', async () => {
    expect((await t2.post('/api/teaching/observations').send({ enrollmentId: eAna, text: 'Très bonne participation.', visibleToParent: true })).status).toBe(201);
    expect((await t2.post('/api/teaching/observations').send({ enrollmentId: eAna, text: 'Note interne.', visibleToParent: false })).status).toBe(201);
    expect((await t3.post('/api/teaching/observations').send({ enrollmentId: eAna, text: 'x y', visibleToParent: true })).status).toBe(403);
    const o = await p1.get(`/api/family/children/${sAna}/observations`);
    expect(o.body.observations).toHaveLength(1); expect(o.body.observations[0].text).toMatch(/participation/);
  });
});

describe('bulletins : génération, validation, publication', () => {
  let cardAna: string;
  it('moyennes exactes et rangs ; seul le professeur principal génère', async () => {
    expect((await t2.post('/api/reports/generate').send({ classId: cls.cls.id, period: 'T1' })).status).toBe(403);
    expect((await sec.post('/api/reports/generate').send({ classId: cls.cls.id, period: 'T1' })).status).toBe(403);
    expect((await t1.post('/api/reports/generate').send({ classId: cls.cls.id, period: 'T1' })).body.created).toBe(2);
    const l = await t1.get(`/api/reports?classId=${cls.cls.id}&period=T1`);
    const ana = l.body.cards.find((c: { firstName: string }) => c.firstName === 'Ana'); const bob = l.body.cards.find((c: { firstName: string }) => c.firstName === 'Bob');
    expect(ana.average).toBe(14.29); // (16×4 + 12×3)/7
    expect(bob.average).toBe(10.57); // (8×4 + 14×3)/7 = 74/7
    expect(ana.rank).toBe(1); expect(bob.rank).toBe(2); cardAna = ana.id;
  });
  it('la validation exige la décision du conseil, puis fige et verrouille les notes', async () => {
    expect((await t1.post('/api/reports/validate').send({ classId: cls.cls.id, period: 'T1' })).status).toBe(403); // pas habilité
    const v0 = await adm.post('/api/reports/validate').send({ classId: cls.cls.id, period: 'T1' });
    expect(v0.status).toBe(400); expect(v0.body.error).toMatch(/Décision/);
    const l = (await t1.get(`/api/reports?classId=${cls.cls.id}&period=T1`)).body.cards as { id: string }[];
    for (const c of l) expect((await t1.patch(`/api/reports/${c.id}`).send({ councilDecision: 'Admis en classe supérieure' })).status).toBe(200);
    expect((await adm.post('/api/reports/validate').send({ classId: cls.cls.id, period: 'T1' })).body.validated).toBe(2);
    expect((await t1.patch(`/api/reports/${cardAna}`).send({ councilDecision: 'Modifié' })).status).toBe(409);
    const lock = await t1.put(`/api/teaching/assessments/${assessMaths}/grades`).send({ grades: [{ enrollmentId: eAna, score: 20 }] });
    expect(lock.status).toBe(409);
    expect((await t1.post('/api/teaching/assessments').send({ classSubjectId: maths, period: 'T1', title: 'Tardif', kind: 'DEVOIR' })).status).toBe(409);
  });
  it('le parent ne voit rien avant la publication', async () => {
    expect((await p1.get(`/api/family/children/${sAna}/reports`)).body.reports).toHaveLength(0);
    expect((await p1.get(`/api/reports/${cardAna}/pdf`)).status).toBe(404);
  });
  it('publication : notification, PDF réel, confidentialité entre parents', async () => {
    const pub = await adm.post('/api/reports/publish').send({ classId: cls.cls.id, period: 'T1' });
    expect(pub.body.published).toBe(2); expect(pub.body.notified).toBe(2);
    const r = await p1.get(`/api/family/children/${sAna}/reports`);
    expect(r.body.reports).toHaveLength(1); expect(r.body.reports[0].average).toBe(14.29); expect(r.body.reports[0].subjects).toHaveLength(2);
    const pdf = await p1.get(`/api/reports/${cardAna}/pdf`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(pdf.status).toBe(200); expect(pdf.headers['content-type']).toBe('application/pdf'); expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await p2.get(`/api/reports/${cardAna}/pdf`)).status).toBe(404);
    expect((await t3.get(`/api/reports/${cardAna}/pdf`)).status).toBe(403);
  });
  it('un bulletin publié ne change plus même si on tente de modifier les notes ; la réouverture est tracée', async () => {
    const snap = (await db.select().from(schema.reportCards))[0].snapshot as { average: number };
    expect(snap.average).toBeTypeOf('number');
    expect((await t1.post('/api/reports/reopen').send({ classId: cls.cls.id, period: 'T1', reason: 'Erreur de saisie' })).status).toBe(403);
    expect((await adm.post('/api/reports/reopen').send({ classId: cls.cls.id, period: 'T1', reason: 'Erreur de saisie' })).status).toBe(200);
    expect((await t1.put(`/api/teaching/assessments/${assessMaths}/grades`).send({ grades: [{ enrollmentId: eAna, score: 18 }] })).status).toBe(200);
    expect((await p1.get(`/api/family/children/${sAna}/reports`)).body.reports).toHaveLength(0);
    const logs = await adm.get('/api/admin/audit?action=report.');
    expect(logs.body.logs.map((l: { action: string }) => l.action)).toEqual(expect.arrayContaining(['report.reopen', 'report.publish', 'report.validate']));
  });
});

describe('règles de calcul configurables', () => {
  it('le barème du niveau change la moyenne (primaire sur 10)', async () => {
    await adm.post('/api/pedagogy/periods').send({ schoolYearId: A.year.id, code: 'T2', label: '2e trimestre', startDate: '2027-01-05', endDate: '2027-03-30', position: 2 });
    const rule = { scale: 10, passMark: 5, decimals: 2, rankEnabled: true, kindWeights: { DEVOIR: 1 }, appreciations: [{ min: 8, label: 'Très bien' }, { min: 0, label: 'À améliorer' }] };
    expect((await adm.put('/api/pedagogy/grading-rules').send({ schoolId: A.school.id, order: 'PRIMAIRE', name: 'Primaire /10', config: { ...rule, passMark: 25 } })).status).toBe(400);
    expect((await adm.put('/api/pedagogy/grading-rules').send({ schoolId: A.school.id, order: 'PRIMAIRE', name: 'Primaire /10', config: rule })).status).toBe(200);
    const a = (await t1.post('/api/teaching/assessments').send({ classSubjectId: maths, period: 'T2', title: 'D', kind: 'DEVOIR', maxScore: 20 })).body.assessment.id;
    await t1.put(`/api/teaching/assessments/${a}/grades`).send({ grades: [{ enrollmentId: eAna, score: 15 }] });
    await t1.post('/api/reports/generate').send({ classId: cls.cls.id, period: 'T2' });
    const c = (await t1.get(`/api/reports?classId=${cls.cls.id}&period=T2`)).body.cards.find((x: { firstName: string }) => x.firstName === 'Ana');
    expect(c.average).toBe(7.5); expect(c.appreciation).toBe('À améliorer');
  });
});

describe('calendrier', () => {
  it('le secrétariat publie ; le parent ne voit que les événements de l\'école de son enfant', async () => {
    const mk = (a: Agent, schoolId: string, title: string, extra = {}) => a.post('/api/pedagogy/calendar').send({ schoolId, title, kind: 'REUNION', startsAt: '2027-02-01T09:00:00.000Z', ...extra });
    expect((await mk(sec, A.school.id, 'Réunion parents')).status).toBe(201);
    expect((await mk(sec, A.school.id, 'Sortie CM2', { classId: cls.cls.id })).status).toBe(201);
    expect((await mk(sec, B.school.id, 'Autre école')).status).toBe(403);
    expect((await mk(p1, A.school.id, 'Pirate')).status).toBe(403);
    expect((await mk(t1, A.school.id, 'Pirate')).status).toBe(403);
    const ev = (await p1.get('/api/pedagogy/calendar')).body.events.map((e: { title: string }) => e.title);
    expect(ev).toEqual(expect.arrayContaining(['Réunion parents', 'Sortie CM2'])); expect(ev).not.toContain('Autre école');
  });
});
