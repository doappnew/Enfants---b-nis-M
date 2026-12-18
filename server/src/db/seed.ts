import { sql } from 'drizzle-orm';
import { db, pool, schema } from './index.js';
import { PERMISSIONS } from '../lib/permissions.js';
import { seedStructure } from './seedStructure.js';
import { seedLibrary } from './seedLibrary.js';

/** Idempotent : peut être relancé sans créer de doublons. Ne crée AUCUNE donnée fictive d'élève ou de parent. */
export async function seed() {
  await db.insert(schema.permissions).values(Object.entries(PERMISSIONS).map(([code, label]) => ({ code, label }))).onConflictDoNothing();

  // Écoles, niveaux, classes et tarifs initiaux : voir seedStructure.ts (modifiables ensuite par l'administrateur).
  for (const line of await seedStructure()) console.log(line);
  for (const line of await seedLibrary()) console.log(line);

  // Premier Super administrateur : identifié par son nom d'utilisateur Pi uniquement (ni e-mail ni mot de passe).
  // À sa première connexion avec Pi, le compte est lié à son identité Pi vérifiée.
  const piUser = (process.env.SEED_ADMIN_PI_USERNAME ?? '').trim();
  if (piUser) {
    if (!/^[A-Za-z0-9_.-]{3,40}$/.test(piUser)) throw new Error('SEED_ADMIN_PI_USERNAME invalide (3 à 40 caractères : lettres, chiffres, _ . -).');
    const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.piUsername}) = ${piUser.toLowerCase()}`);
    if (!exists) {
      await db.insert(schema.users).values({ piUsername: piUser, firstName: 'Super', lastName: 'Administrateur', role: 'SUPER_ADMIN' });
      console.log(`Super administrateur créé pour le compte Pi « ${piUser} » : il devient actif à sa première connexion avec Pi.`);
    }
  } else {
    const [any] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`${schema.users.role} = 'SUPER_ADMIN'`).limit(1);
    if (!any) throw new Error("Définissez SEED_ADMIN_PI_USERNAME (nom d'utilisateur Pi de l'administrateur principal) pour créer le Super administrateur.");
  }
}
import { fileURLToPath } from 'node:url';
import path from 'node:path';
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  seed().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
