import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { and, eq } from 'drizzle-orm';
import { db, schema } from '../src/db/index.js';
import { app, closeDb, login, makeUser, resetDb, viewer } from './helpers.js';
import { seedStructure, SITES } from '../src/db/seedStructure.js';
import { fmtMoney, setAccountingUnit } from '../src/lib/money.js';

beforeAll(async () => { await resetDb(); });
afterAll(async () => { setAccountingUnit('FCFA'); await closeDb(); });

describe('structure réelle et tarifs de test en Pi', () => {
  it('crée 5 sites (2 actifs, 3 à venir) avec niveaux, classes et frais', async () => {
    const r1 = await seedStructure(); expect(r1.length).toBeGreaterThan(5);
    const schools = await db.select().from(schema.schools);
    expect(schools.map((s) => s.code).sort()).toEqual(SITES.map((s) => s.code).sort());
    expect(schools.filter((s) => s.active).map((s) => s.code).sort()).toEqual(['AGO', 'ZAK']);
    const [zak] = schools.filter((s) => s.code === 'ZAK');
    const levels = await db.select().from(schema.levels).where(eq(schema.levels.schoolId, zak.id));
    const codes = levels.map((l) => l.code);
    for (const c of ['M1', 'M2', 'CI', 'CM2', '6E', 'TLE', 'TECH-1A', 'TECH-TLE', 'PRO-MAC', 'PRO-JOA']) expect(codes).toContain(c);
    expect(codes).not.toContain('PS'); // plus de niveaux génériques
    const classes = await db.select().from(schema.classes).where(eq(schema.classes.schoolId, zak.id));
    expect(classes.filter((c) => c.name.startsWith('Tle ')).map((c) => c.series).sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(classes.filter((c) => c.name.startsWith('Seconde')).length).toBe(4);
  });
  it('tarifs de test : écolage selon le niveau, frais optionnels jamais obligatoires', async () => {
    const [zak] = await db.select().from(schema.schools).where(eq(schema.schools.code, 'ZAK'));
    const fee = async (code: string, label: string) => { const [r] = await db.select({ a: schema.fees.amount, o: schema.fees.optional }).from(schema.fees).innerJoin(schema.levels, eq(schema.levels.id, schema.fees.levelId))
      .where(and(eq(schema.fees.schoolId, zak.id), eq(schema.levels.code, code), eq(schema.fees.label, label))); return r; };
    expect(await fee('M1', 'Écolage annuel')).toMatchObject({ a: 30 });
    expect(await fee('CI', 'Écolage annuel')).toMatchObject({ a: 15 });
    expect(await fee('CM2', 'Écolage annuel')).toMatchObject({ a: 30 });
    expect(await fee('TECH-TLE', 'Écolage annuel')).toMatchObject({ a: 55 });
    expect(await fee('PRO-COU', 'Formation annuelle (programme de 3 ans)')).toMatchObject({ a: 30 });
    expect(await fee('CM2', 'Fournitures scolaires')).toMatchObject({ o: true });
    expect(await fee('CM2', 'Inscription')).toMatchObject({ o: false });
  });
  it('idempotent : un second lancement ne crée rien et ne remplace pas les modifications de l\'administrateur', async () => {
    const [zak] = await db.select().from(schema.schools).where(eq(schema.schools.code, 'ZAK'));
    const [f] = await db.select().from(schema.fees).where(and(eq(schema.fees.schoolId, zak.id), eq(schema.fees.label, 'Écolage annuel'))).limit(1);
    await db.update(schema.fees).set({ amount: 99 }).where(eq(schema.fees.id, f.id));
    const before = (await db.select().from(schema.fees)).length; const classesBefore = (await db.select().from(schema.classes)).length;
    await seedStructure();
    expect((await db.select().from(schema.fees)).length).toBe(before); expect((await db.select().from(schema.classes)).length).toBe(classesBefore);
    expect((await db.select().from(schema.fees).where(eq(schema.fees.id, f.id)))[0].amount).toBe(99);
  });
  it('le site public ne montre que les écoles actives, avec leurs horaires', async () => {
    const list = (await (await viewer()).get('/api/public/schools')).body.schools as { name: string; vitrine: { hours?: string } }[];
    expect(list.map((s) => s.name).sort()).toEqual(['ENFANTS BÉNIS de Agondokpoé', 'ENFANTS BÉNIS de Za-kpota']);
    expect(list[0].vitrine.hours).toMatch(/7h00 – 12h00/); expect(list[0].vitrine.hours).toMatch(/8h30 – 11h30/);
  });
  it('unité Pi : les montants s\'affichent en Pi, FCFA par défaut', () => {
    expect(fmtMoney(1250000)).toBe('1 250 000 FCFA'); setAccountingUnit('PI'); expect(fmtMoney(30)).toBe('30 Pi'); expect(fmtMoney(-5)).toBe('-5 Pi'); setAccountingUnit('FCFA');
  });
  it('la liste des classes suit l\'ordre des niveaux (maternelle, primaire, secondaire, technique)', async () => {
    const [zak] = await db.select().from(schema.schools).where(eq(schema.schools.code, 'ZAK'));
    await makeUser('SUPER_ADMIN', 'ordre@example.com', null);
    const ag = await login('ordre@example.com');
    const cls = (await ag.get(`/api/structure/classes?schoolId=${zak.id}`)).body.classes as { name: string; levelId: string }[];
    const lv = (await ag.get(`/api/structure/levels?schoolId=${zak.id}`)).body.levels as { id: string; code: string }[];
    const pos = new Map(lv.map((l, i) => [l.id, i]));
    const seq = cls.map((c) => pos.get(c.levelId)!);
    expect(seq).toEqual([...seq].sort((a, b) => a - b));
    expect(lv.slice(0, 9).map((l) => l.code)).toEqual(['M1', 'M2', 'CI', 'CP', 'CE1', 'CE2', 'CM1', 'CM2', '6E']);
  });
});
