import bcrypt from 'bcryptjs';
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

  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@enfantsbenis.example').toLowerCase();
  const [exists] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.email}) = ${email}`);
  if (!exists) {
    const pwd = process.env.SEED_ADMIN_PASSWORD;
    if (!pwd) throw new Error('Définissez SEED_ADMIN_PASSWORD pour créer le Super administrateur.');
    await db.insert(schema.users).values({ email, passwordHash: await bcrypt.hash(pwd, 12), firstName: 'Super', lastName: 'Administrateur', role: 'SUPER_ADMIN' });
    console.log(`Super administrateur créé : ${email} — changez le mot de passe dès la première connexion.`);
  }
}
import { fileURLToPath } from 'node:url';
import path from 'node:path';
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  seed().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
