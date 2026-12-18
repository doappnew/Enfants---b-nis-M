import { sql } from 'drizzle-orm';
import { db, schema, type DB } from '../db/index.js';

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

type Order = 'MATERNEL' | 'PRIMAIRE' | 'SECONDAIRE_GENERAL' | 'TECHNIQUE_PROFESSIONNEL';
/** Structure réelle d'ENFANTS BÉNIS Schools (maternel, primaire, secondaire général, technique, formation professionnelle). Modifiable par l'administrateur. */
export const DEFAULT_LEVELS: { order: Order; code: string; name: string }[] = [
  { order: 'MATERNEL', code: 'M1', name: 'Maternelle 1' },
  { order: 'MATERNEL', code: 'M2', name: 'Maternelle 2' },
  ...['CI', 'CP', 'CE1', 'CE2', 'CM1', 'CM2'].map((c) => ({ order: 'PRIMAIRE' as Order, code: c, name: c })),
  { order: 'SECONDAIRE_GENERAL', code: '6E', name: '6ème' },
  { order: 'SECONDAIRE_GENERAL', code: '5E', name: '5ème' },
  { order: 'SECONDAIRE_GENERAL', code: '4E', name: '4ème' },
  { order: 'SECONDAIRE_GENERAL', code: '3E', name: '3ème' },
  { order: 'SECONDAIRE_GENERAL', code: '2NDE', name: 'Seconde' },
  { order: 'SECONDAIRE_GENERAL', code: '1ERE', name: 'Première' },
  { order: 'SECONDAIRE_GENERAL', code: 'TLE', name: 'Terminale' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'TECH-1A', name: 'Technique — 1ère année' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'TECH-2A', name: 'Technique — 2ème année' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'TECH-3A', name: 'Technique — 3ème année' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'TECH-2NDE', name: 'Technique — Seconde' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'TECH-1ERE', name: 'Technique — Première' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'TECH-TLE', name: 'Technique — Terminale' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'PRO-MAC', name: 'Formation pro — Maçonnerie (3 ans)' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'PRO-COU', name: 'Formation pro — Couture homme et femme (3 ans)' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'PRO-BRO', name: 'Formation pro — Broderie (3 ans)' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'PRO-COI', name: 'Formation pro — Coiffure homme et dame (3 ans)' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'PRO-CMET', name: 'Formation pro — Construction métallique' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'PRO-TIS', name: 'Formation pro — Tissage et tricotage' },
  { order: 'TECHNIQUE_PROFESSIONNEL', code: 'PRO-JOA', name: 'Formation pro — Joaillerie' },
];

/** Séries / filières proposées par niveau : une classe est créée par série. */
export const SERIES: Record<string, string[]> = {
  '2NDE': ['A', 'B', 'C', 'D'], '1ERE': ['A', 'B', 'C', 'D'], TLE: ['A', 'B', 'C', 'D'],
  'TECH-1A': ['Comptabilité', 'Secrétariat'], 'TECH-2A': ['Comptabilité', 'Secrétariat'], 'TECH-3A': ['Comptabilité', 'Secrétariat'],
  'TECH-2NDE': ['Comptabilité', 'Secrétariat', 'Métiers de la mode et vêtements', 'Génie civil'],
  'TECH-1ERE': ['Comptabilité', 'Secrétariat', 'Métiers de la mode et vêtements', 'Génie civil'],
};

/** Horaires de l'école (texte public, modifiable par l'administrateur dans « Établissements »). */
export const SCHEDULE_TEXT = [
  'Ouvert tous les jours ouvrables (hors jours fériés), de la rentrée officielle à fin juin.',
  'Calendrier : mi-septembre à fin juin (9 mois), aligné sur le calendrier scolaire officiel.',
  'Primaire et secondaire : 7h00 – 12h00 le matin, 14h30 – 17h00 l\'après-midi.',
  'Maternelle : 8h30 – 11h30 le matin, 15h00 – 17h00 l\'après-midi.',
].join('\n');

export async function seedDefaultLevels(schoolId: string, client: DB | Tx = db) {
  await client.insert(schema.levels).values(
    DEFAULT_LEVELS.map((l, i) => ({ schoolId, position: i, ...l })),
  ).onConflictDoNothing();
}

/** Génère un matricule unique et séquentiel (verrou consultatif pour éviter les doublons). */
export async function nextMatricule(tx: Tx, school: { id: string; code: string }, yearLabel: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'matricule:' + school.id}))`);
  const prefix = `EB-${school.code}-${yearLabel.slice(0, 4)}-`;
  const r = await tx.execute<{ n: number }>(sql`
    select coalesce(max(substring(matricule from '[0-9]+$')::int), 0) as n
    from students where matricule like ${prefix + '%'}`);
  const n = Number(r.rows[0]?.n ?? 0) + 1;
  return prefix + String(n).padStart(5, '0');
}
