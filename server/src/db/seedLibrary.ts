import { isNull } from 'drizzle-orm';
import { db, schema } from './index.js';
import { DEFAULT_LEVELS } from '../lib/structure.js';
import { config } from '../config.js';

const PRICE = (code: string) => (['M1', 'M2'].includes(code) ? 2 : ['CI', 'CP', 'CE1', 'CE2', 'CM1', 'CM2'].includes(code) ? 3 : ['6E', '5E', '4E', '3E'].includes(code) ? 5 : 7);
const LABEL = (code: string) => (code === 'TLE' ? 'Tle' : code === '2NDE' ? '2nde' : code === '1ERE' ? '1ère' : code.replace(/^(\d)E$/, '$1e'));

/** Guides d'EXEMPLE (un par niveau général) pour tester l'achat en Pi. Idempotent. L'administrateur les remplace par les vrais guides. */
export async function seedLibrary() {
  const rows = DEFAULT_LEVELS.filter((l) => l.order !== 'TECHNIQUE_PROFESSIONNEL').map((l) => ({
    schoolId: null, levelCode: l.code, kind: 'GUIDE', title: `Guide ${LABEL(l.code)} (exemple)`,
    description: `Exemple de guide d'accompagnement pour ${l.name}. Prix indicatif pour tester le paiement en Pi : l'administrateur publiera les guides réels.`,
    price: PRICE(l.code), storageKey: `sample-${l.code}`, fileName: `guide-${l.code.toLowerCase()}-exemple.pdf`, sizeBytes: 2048,
  }));
  const have = new Set((await db.select({ k: schema.shopProducts.storageKey }).from(schema.shopProducts)).map((r) => r.k));
  const fresh = rows.filter((r) => !have.has(r.storageKey));
  if (fresh.length) await db.insert(schema.shopProducts).values(fresh);
  // Phase de test : le paiement Pi est activé pour les établissements qui n'ont jamais été configurés (taux 1 = montants saisis directement en Pi).
  if (config.accountingUnit === 'PI') await db.update(schema.schools).set({ piEnabled: true, piRateFcfa: 1 }).where(isNull(schema.schools.piRateFcfa));
  return [`Bibliothèque : ${fresh.length} guide(s) d'exemple ajouté(s).`];
}
