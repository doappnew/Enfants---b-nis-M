import { and, eq } from 'drizzle-orm';
import { db, pool, schema } from './index.js';
import { PERMISSIONS } from '../lib/permissions.js';
import { SCHEDULE_TEXT, SERIES, seedDefaultLevels } from '../lib/structure.js';

/**
 * Charge la structure réelle d'ENFANTS BÉNIS Schools : 5 sites (2 en activité, 3 à venir), niveaux, classes par série/filière
 * et un barème de TARIFS DE TEST EN PI (estimations). Les vrais montants sont saisis ensuite par l'administrateur (menu « Barème des frais »).
 * Idempotent : ne modifie jamais un tarif ou un réglage déjà présent. Aucune donnée d'élève ou de parent.
 */
export const SITES = [
  { code: 'ZAK', name: 'ENFANTS BÉNIS de Za-kpota', city: 'Za-kpota', active: true },
  { code: 'AGO', name: 'ENFANTS BÉNIS de Agondokpoé', city: 'Agondokpoé', active: true },
  { code: 'ZKE', name: 'ENFANTS BÉNIS de Za-Kékéré', city: 'Za-Kékéré', active: false },
  { code: 'DJO', name: 'ENFANTS BÉNIS de Djoyitin', city: 'Djoyitin', active: false },
  { code: 'KOG', name: 'ENFANTS BÉNIS de Koguédé', city: 'Koguédé', active: false },
];

type Fee = { label: string; kind: 'INSCRIPTION' | 'UNIFORME' | 'FOURNITURES' | 'SCOLARITE'; amount: number; optional?: boolean };
/** Estimations de test : montant d'origine en FCFA ÷ 2 000, arrondi à l'entier supérieur (ex. 60 000 FCFA → 30 Pi). Aucune valeur contractuelle. */
const pi = (fcfa: number) => Math.ceil(fcfa / 2000);
const fixed = (insc: number, unif: number, four: number, fourOptional = true): Fee[] => [
  { label: 'Inscription', kind: 'INSCRIPTION', amount: pi(insc) }, { label: 'Uniforme', kind: 'UNIFORME', amount: pi(unif) },
  { label: 'Fournitures scolaires', kind: 'FOURNITURES', amount: pi(four), optional: fourOptional },
];
// Écolage d'origine (FCFA) → Pi de test. Terminale générale : la source indique 10 000 (probable coquille) : 90 000 retenus pour le test.
const TUITION: Record<string, number> = { M1: 60000, M2: 60000, CI: 30000, CP: 40000, CE1: 45000, CE2: 50000, CM1: 55000, CM2: 60000,
  '6E': 60000, '5E': 65000, '4E': 70000, '3E': 80000, '2NDE': 80000, '1ERE': 85000, TLE: 90000,
  'TECH-1A': 60000, 'TECH-2A': 65000, 'TECH-3A': 70000, 'TECH-2NDE': 85000, 'TECH-1ERE': 90000, 'TECH-TLE': 110000 };
const feesFor = (code: string, order: string): Fee[] => {
  if (code.startsWith('PRO-')) return [{ label: 'Inscription', kind: 'INSCRIPTION', amount: pi(3000) }, { label: 'Uniforme', kind: 'UNIFORME', amount: pi(15000) },
    { label: "Fournitures d'apprentissage", kind: 'FOURNITURES', amount: pi(20000) }, { label: 'Formation annuelle (programme de 3 ans)', kind: 'SCOLARITE', amount: pi(60000) }];
  const base = order === 'MATERNEL' ? fixed(2000, 5000, 20000, false) : order === 'PRIMAIRE' ? fixed(2500, 5000, 15000) : code.startsWith('TECH-') ? fixed(3000, 5000, 25000) : fixed(3000, 5000, 20000);
  return [...base, { label: 'Écolage annuel', kind: 'SCOLARITE', amount: pi(TUITION[code]) }];
};

export async function seedStructure() {
  await db.insert(schema.permissions).values(Object.entries(PERMISSIONS).map(([code, label]) => ({ code, label }))).onConflictDoNothing();
  const report: string[] = [];
  for (const site of SITES) {
    let [school] = await db.select().from(schema.schools).where(eq(schema.schools.code, site.code));
    if (!school) {
      [school] = await db.insert(schema.schools).values({ code: site.code, name: site.name, city: site.city, active: site.active, piEnabled: site.active,
        settings: { vitrine: { hours: SCHEDULE_TEXT } } }).returning();
      report.push(`école créée : ${site.name}${site.active ? '' : ' (à venir, inactive)'}`);
    }
    await seedDefaultLevels(school.id);
    let [year] = await db.select().from(schema.schoolYears).where(and(eq(schema.schoolYears.schoolId, school.id), eq(schema.schoolYears.label, '2026-2027')));
    if (!year) [year] = await db.insert(schema.schoolYears).values({ schoolId: school.id, label: '2026-2027', startDate: '2026-09-15', endDate: '2027-06-30', current: true }).returning();
    const levels = await db.select().from(schema.levels).where(eq(schema.levels.schoolId, school.id));
    const fees: (typeof schema.fees.$inferInsert)[] = []; const classes: (typeof schema.classes.$inferInsert)[] = [];
    for (const l of levels) {
      if (!(l.code in TUITION) && !l.code.startsWith('PRO-')) continue;
      for (const f of feesFor(l.code, l.order)) fees.push({ schoolId: school.id, schoolYearId: year.id, levelId: l.id, ...f, optional: f.optional ?? false });
      const series = SERIES[l.code];
      if (series) for (const s of series) classes.push({ schoolId: school.id, schoolYearId: year.id, levelId: l.id, name: `${l.code === 'TLE' ? 'Tle' : l.name.replace('Technique — ', 'Tech. ')} ${s}`, series: s });
      else classes.push({ schoolId: school.id, schoolYearId: year.id, levelId: l.id, name: l.name.replace('Formation pro — ', '') });
    }
    const f = await db.insert(schema.fees).values(fees).onConflictDoNothing().returning({ id: schema.fees.id });
    const c = await db.insert(schema.classes).values(classes).onConflictDoNothing().returning({ id: schema.classes.id });
    report.push(`${site.code} : ${levels.length} niveaux, ${c.length} classes et ${f.length} frais ajoutés`);
  }
  return report;
}
import { fileURLToPath } from 'node:url';
import path from 'node:path';
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  seedStructure().then((r) => { console.log(r.join('\n')); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
