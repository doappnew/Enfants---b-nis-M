import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, closeDb, login, makeUser, PW, resetDb } from './helpers.js';

beforeAll(resetDb);
afterAll(closeDb);

describe('authentification', () => {
  it('crée un compte parent, ouvre une session et expose /me', async () => {
    const agent = (await import('supertest')).default.agent((await import('../src/app.js')).createApp());
    const r = await agent.post('/api/auth/register').send({ email: 'Mere@Example.com', password: PW, firstName: 'Awa', lastName: 'Kossou' });
    expect(r.status).toBe(201);
    expect(r.body.user.role).toBe('PARENT');
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('mere@example.com');
    expect(me.body.permissions).toEqual([]);
  });

  it('refuse un doublon d\'e-mail (insensible à la casse) et un mot de passe faible', async () => {
    const dup = await api().post('/api/auth/register').send({ email: 'MERE@example.com', password: PW, firstName: 'A', lastName: 'B' });
    expect(dup.status).toBe(409);
    const weak = await api().post('/api/auth/register').send({ email: 'x@example.com', password: 'abc', firstName: 'A', lastName: 'B' });
    expect(weak.status).toBe(400);
  });

  it('refuse l\'accès sans session', async () => {
    expect((await api().get('/api/auth/me')).status).toBe(401);
    expect((await api().get('/api/students')).status).toBe(401);
  });

  it('verrouille le compte après 5 échecs puis refuse même le bon mot de passe', async () => {
    await makeUser('SECRETAIRE', 'lock@example.com', null);
    for (let i = 0; i < 5; i++) {
      const r = await api().post('/api/auth/login').send({ email: 'lock@example.com', password: 'Mauvais123' });
      expect(r.status).toBe(401);
    }
    const r = await api().post('/api/auth/login').send({ email: 'lock@example.com', password: PW });
    expect(r.status).toBe(423);
  });

  it('déconnexion : la session est révoquée côté serveur', async () => {
    await makeUser('PARENT', 'out@example.com', null);
    const a = await login('out@example.com');
    const tokenCookie = (await a.get('/api/auth/me')).status;
    expect(tokenCookie).toBe(200);
    expect((await a.post('/api/auth/logout')).status).toBe(200);
    expect((await a.get('/api/auth/me')).status).toBe(401);
  });

  it('réinitialisation du mot de passe : jeton à usage unique, anciennes sessions révoquées', async () => {
    await makeUser('PARENT', 'reset@example.com', null);
    const old = await login('reset@example.com');
    const unknown = await api().post('/api/auth/forgot-password').send({ email: 'inconnu@example.com' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.devToken).toBeUndefined(); // pas d'énumération de comptes
    const f = await api().post('/api/auth/forgot-password').send({ email: 'reset@example.com' });
    const token = f.body.devToken as string;
    expect(token).toBeTruthy();
    expect((await api().post('/api/auth/reset-password').send({ token, password: 'Nouveau12345' })).status).toBe(200);
    expect((await api().post('/api/auth/reset-password').send({ token, password: 'Autre123456' })).status).toBe(400);
    expect((await old.get('/api/auth/me')).status).toBe(401);
    expect((await api().post('/api/auth/login').send({ email: 'reset@example.com', password: 'Nouveau12345' })).status).toBe(200);
  });

  it('rejette une origine non autorisée sur les requêtes qui modifient des données', async () => {
    const r = await api().post('/api/auth/login').set('Origin', 'https://evil.example').send({ email: 'a@b.co', password: 'x' });
    expect(r.status).toBe(403);
  });
});
