import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import crypto from 'node:crypto';

/** Faux serveur Pi : même contrat que l'API officielle (clé « Key », jeton « Bearer », PaymentDTO). Permet de tester sans réseau ni argent. */
export function startPiMock(apiKey = 'test-key') {
  const tokens = new Map<string, { uid: string; username?: string }>();
  const payments = new Map<string, any>();
  const calls: string[] = [];
  const fail = new Map<string, number>(); // « complete » → statut à renvoyer la prochaine fois
  let down = false;
  const app = express(); app.use(express.json());
  app.use((req, res, next) => {
    calls.push(`${req.method} ${req.path}`);
    if (down) return res.status(503).json({ error: 'unavailable' });
    if (req.path === '/v2/me') return next();
    if (req.headers.authorization !== `Key ${apiKey}`) return res.status(401).json({ error: 'unauthorized' });
    next();
  });
  app.get('/v2/me', (req, res) => {
    const t = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
    const u = tokens.get(t); if (!u) return res.status(401).json({ error: 'unauthorized' }); res.json({ ...u, credentials: { scopes: ['username', 'payments'] } });
  });
  app.get('/v2/payments/:id', (req, res) => { const p = payments.get(req.params.id); p ? res.json(p) : res.status(404).json({ error: 'payment_not_found' }); });
  app.post('/v2/payments/:id/approve', (req, res) => {
    const p = payments.get(req.params.id); if (!p) return res.status(404).json({ error: 'payment_not_found' });
    if (fail.has('approve')) return res.status(fail.get('approve')!).json({ error: 'boom' });
    p.status.developer_approved = true; res.json(p);
  });
  app.post('/v2/payments/:id/complete', (req, res) => {
    const p = payments.get(req.params.id); if (!p) return res.status(404).json({ error: 'payment_not_found' });
    if (fail.has('complete')) { const s = fail.get('complete')!; fail.delete('complete'); return res.status(s).json({ error: 'boom' }); }
    if (!p.transaction || p.transaction.txid !== req.body.txid) return res.status(400).json({ error: 'transaction_not_found' });
    p.status.developer_completed = true; p.status.transaction_verified = true; p.transaction.verified = true; res.json(p);
  });
  app.post('/v2/payments/:id/cancel', (req, res) => { const p = payments.get(req.params.id); if (!p) return res.status(404).json({ error: 'payment_not_found' }); p.status.cancelled = true; res.json(p); });

  let server: Server;
  const ready = new Promise<string>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v2`)); });
  return {
    ready, calls, apiKey,
    close: () => new Promise<void>((r) => server.close(() => r())),
    addUser: (token: string, uid: string, username = 'pioneer') => tokens.set(token, { uid, username }),
    setDown: (v: boolean) => { down = v; },
    failNext: (op: 'complete' | 'approve', status: number) => fail.set(op, status),
    clearFail: () => fail.clear(),
    /** Ce que fait le SDK dans le Pi Browser quand le client appelle createPayment. */
    createPayment: (o: { uid: string; amount: number; metadata?: Record<string, unknown> | null; network?: string; direction?: string; toAddress?: string }) => {
      const id = crypto.randomUUID().replace(/-/g, '');
      payments.set(id, { identifier: id, user_uid: o.uid, amount: o.amount, memo: 'test', metadata: o.metadata === undefined ? {} : o.metadata, from_address: 'GUSER', to_address: o.toAddress ?? 'GAPPWALLET',
        direction: o.direction ?? 'user_to_app', created_at: new Date().toISOString(), network: o.network ?? 'Pi Network',
        status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false }, transaction: null });
      return id;
    },
    /** L'utilisateur signe : une transaction apparaît sur la blockchain. */
    submitTx: (id: string) => { const txid = `tx${crypto.randomBytes(12).toString('hex')}`; payments.get(id).transaction = { txid, verified: false }; return txid; },
    userCancel: (id: string) => { payments.get(id).status.user_cancelled = true; },
    get: (id: string) => payments.get(id),
  };
}
