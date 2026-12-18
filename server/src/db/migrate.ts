import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './index.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export async function runMigrations() {
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), 'db/migrations') });
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  runMigrations().then(() => { console.log('Migrations appliquées.'); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
