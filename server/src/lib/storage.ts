import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { HttpError } from './errors.js';

/**
 * Stockage des fichiers (documents des dossiers, galerie, bibliothèque).
 * - Production : Supabase Storage, seau PRIVÉ « eb-files » (SUPABASE_URL + SUPABASE_SERVICE_KEY, côté serveur uniquement).
 * - Développement/tests : disque local (STORAGE_DIR). Un fichier absent du disque est cherché dans Supabase.
 * Les fichiers ne sont jamais servis directement : toujours via l'API, après contrôle d'accès.
 */
const url = process.env.SUPABASE_URL?.replace(/\/$/, '');
const key = process.env.SUPABASE_SERVICE_KEY;
const BUCKET = 'eb-files';
export const remoteStorage = !!(url && key);
const headers = () => ({ Authorization: `Bearer ${key}`, apikey: key! });
const local = (folder: string, name: string) => path.join(path.resolve(config.storageDir, folder), path.basename(name));
const remotePath = (folder: string, name: string) => `${url}/storage/v1/object/${BUCKET}/${folder}/${path.basename(name)}`;

/** À appeler une fois le fichier téléversé (multer) validé : le pousse vers Supabase puis supprime la copie locale. */
export async function persist(folder: string, name: string, contentType = 'application/octet-stream') {
  if (!remoteStorage) return;
  const file = local(folder, name);
  const res = await fetch(remotePath(folder, name), { method: 'POST', headers: { ...headers(), 'Content-Type': contentType, 'x-upsert': 'true' }, body: await fs.promises.readFile(file) });
  if (!res.ok) throw new HttpError(502, "Enregistrement du fichier impossible pour le moment. Réessayez.", 'STORAGE');
  await fs.promises.unlink(file).catch(() => undefined);
}
export async function readStored(folder: string, name: string): Promise<Buffer | null> {
  try { return await fs.promises.readFile(local(folder, name)); } catch { /* pas en local */ }
  if (!remoteStorage) return null;
  const res = await fetch(remotePath(folder, name), { headers: headers() });
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}
export async function removeStored(folder: string, name: string) {
  await fs.promises.unlink(local(folder, name)).catch(() => undefined);
  if (remoteStorage) await fetch(remotePath(folder, name), { method: 'DELETE', headers: headers() }).catch(() => undefined);
}
