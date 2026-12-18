import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { db, schema } from '../src/db/index.js';
import { app, closeDb, login, makeClass, makeEnrolledStudent, makeSchool, makeTeacher, makeUser, resetDb } from './helpers.js';

/** Parcourt toutes les routes réellement montées par l'application (aucune liste écrite à la main : une nouvelle route est auditée automatiquement). */
type R = { method: string; path: string };
function listRoutes(): R[] {
  const out: R[] = [];
  const prefixOf = (re: RegExp) => re.source.replace('^\\/?(?=\\/|$)', '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/^\^/, '').replace(/\\\//g, '/').replace(/\$$/, '');
  const walk = (stack: any[], prefix: string) => {
    for (const l of stack) {
      if (l.route) for (const m of Object.keys(l.route.methods)) out.push({ method: m.toUpperCase(), path: (prefix + l.route.path).replace(/\/$/, '') || '/' });
      else if (l.name === 'router' && l.handle?.stack) walk(l.handle.stack, prefix + prefixOf(l.regexp));
    }
  };
  walk((app as any)._router.stack, ''); return out;
}
const UUID = '00000000-0000-4000-8000-000000000001';
const fill = (p: string) => p.replace(/:[A-Za-z]+/g, UUID);
const routes = listRoutes().filter((r) => r.path.startsWith('/api') || r.path === '/validation-key.txt');

// Routes volontairement publiques (le reste exige une session).
const PUBLIC = [/^\/api\/(health|ready)$/, /^\/api\/public\//, /^\/api\/auth\/(login|register|forgot-password|reset-password|pi|logout)$/, /^\/validation-key\.txt$/];
// Préfixes accessibles à un parent connecté (tout le reste lui est interdit).
const PARENT_OK = [/^\/api\/(auth|public|family|notifications|messages)\b/, /^\/api\/shop\/(catalog|orders|library|files)/, /^\/api\/students\/mine/, /^\/api\/applications\/mine/, /^\/api\/applications$/, /^\/api\/documents\//, /^\/api\/pi\//, /^\/api\/health/, /^\/api\/schools$/, /^\/api\/pedagogy\/calendar$/];

let parent: Awaited<ReturnType<typeof login>>, teacher: Awaited<ReturnType<typeof login>>, comptable: Awaited<ReturnType<typeof login>>, adminB: Awaited<ReturnType<typeof login>>;
beforeAll(async () => {
  await resetDb();
  const A = await makeSchool('SEC'); const B = await makeSchool('SEB'); const c = await makeClass(A.school.id, A.year.id, 'CM2', 'CM2 A');
  await makeUser('PARENT', 'par@example.com', null); await makeUser('COMPTABLE', 'cpt@example.com', A.school.id); await makeUser('ADMINISTRATEUR', 'admb@example.com', B.school.id); await makeTeacher('ens@example.com', A.school.id);
  await makeEnrolledStudent({ schoolId: A.school.id, yearId: A.year.id, classId: c.cls.id, parentEmail: 'par@example.com', firstName: 'Zoe' });
  [parent, teacher, comptable, adminB] = await Promise.all(['par', 'ens', 'cpt', 'admb'].map((e) => login(`${e}@example.com`)));
});
afterAll(async () => { await closeDb(); });

const call = (a: { get: Function; post: Function; put: Function; patch: Function; delete: Function } | typeof request, r: R) => {
  const ag = (a === request ? request(app) : a) as any; const m = r.method.toLowerCase();
  return m === 'get' ? ag.get(fill(r.path)) : ag[m](fill(r.path)).send({});
};

describe('audit automatique des routes', () => {
  it('énumère un nombre cohérent de routes', () => { expect(routes.length).toBeGreaterThan(150); });

  it('sans session : toute route non publique répond 401', async () => {
    const bad: string[] = [];
    for (const r of routes.filter((r) => !PUBLIC.some((p) => p.test(r.path)))) {
      const res = await request(app)[r.method.toLowerCase() as 'get'](fill(r.path)).send(r.method === 'GET' ? undefined : {});
      if (res.status !== 401) bad.push(`${r.method} ${r.path} → ${res.status}`);
    }
    expect(bad).toEqual([]);
  });

  it('un parent ne peut utiliser aucune route du personnel (jamais 2xx)', async () => {
    const bad: string[] = [];
    for (const r of routes.filter((r) => !PUBLIC.some((p) => p.test(r.path)) && !PARENT_OK.some((p) => p.test(r.path)))) {
      const res = await call(parent, r); if (res.status < 400) bad.push(`${r.method} ${r.path} → ${res.status}`);
    }
    expect(bad).toEqual([]);
  });

  it('aucune route ne répond 500 avec des identifiants ou corps invalides (parent, enseignant, comptable, admin)', async () => {
    const bad: string[] = [];
    for (const [name, ag] of [['parent', parent], ['enseignant', teacher], ['comptable', comptable], ['admin autre école', adminB]] as const) {
      for (const r of routes.filter((r) => !PUBLIC.some((p) => p.test(r.path)) && !/logout|\/me$/.test(r.path))) {
        const res = await (r.method === 'GET' ? (ag as any).get(r.path.replace(/:[A-Za-z]+/g, 'pas-un-uuid')) : (ag as any)[r.method.toLowerCase()](r.path.replace(/:[A-Za-z]+/g, 'pas-un-uuid')).send({ x: 'y'.repeat(50), amount: -1, schoolId: 'bad' }));
        if (res.status >= 500) bad.push(`${name}: ${r.method} ${r.path} → ${res.status}`);
      }
    }
    expect(bad).toEqual([]);
  }, 120000);

  it('un enseignant ne dispose d\'aucune route financière ni d\'administration (jamais 2xx)', async () => {
    const bad: string[] = [];
    for (const r of routes.filter((r) => /^\/api\/(finance|pi\/settings|exports\/finance|users|admin|schools|structure)/.test(r.path) && r.method !== 'GET' || /^\/api\/(finance|exports\/finance|admin)/.test(r.path))) {
      const res = await call(teacher, r); if (res.status < 400) bad.push(`${r.method} ${r.path} → ${res.status}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('en-têtes et configuration', () => {
  it('en-têtes de sécurité, pas de fuite de technologie ni de trace', async () => {
    const r = await request(app).get('/api/public/schools');
    expect(r.headers['x-powered-by']).toBeUndefined(); expect(r.headers['x-content-type-options']).toBe('nosniff'); expect(r.headers['strict-transport-security']).toBeDefined();
    expect(r.headers['content-security-policy']).toBeUndefined(); expect(r.headers['cross-origin-opener-policy']).toBeUndefined(); expect(r.headers['cross-origin-resource-policy']).toBeUndefined(); // volontaire : voir app.ts
    const e = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(e.status).toBeLessThan(500); expect(JSON.stringify(e.body)).not.toMatch(/at .*\.ts|node_modules|SyntaxError/);
  });
  it('cookie de session : HttpOnly + SameSite, jamais le jeton dans le corps', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: 'par@example.com', password: 'Motdepasse123' });
    const c = ([] as string[]).concat(r.headers['set-cookie'] ?? []).join(';'); expect(c).toMatch(/eb_token=/); expect(c).toMatch(/HttpOnly/i); expect(c).toMatch(/SameSite=(Lax|Strict)/i);
    expect(JSON.stringify(r.body)).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./);
  });
  it('origine étrangère refusée sur les écritures (CSRF)', async () => {
    expect((await request(app).post('/api/auth/login').set('Origin', 'https://evil.example').send({ email: 'par@example.com', password: 'Motdepasse123' })).status).toBe(403);
  });
  it('requête trop volumineuse refusée', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: 'a@example.com', password: 'x'.repeat(2 * 1024 * 1024) }); expect(r.status).toBe(413);
  });
  it('mots de passe et jetons jamais dans le journal d\'audit', async () => {
    const all = JSON.stringify(await db.select().from(schema.auditLogs)); expect(all).not.toMatch(/Motdepasse123|password_hash|eyJ[A-Za-z0-9_-]{10,}\./);
    void eq;
  });
});
