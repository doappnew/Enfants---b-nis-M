import { config } from '../config.js';
import { HttpError } from './errors.js';

/** Réponse de l'API Pi (PaymentDTO). Les champs sont ceux de la documentation officielle. */
export interface PiPayment {
  identifier: string; user_uid: string; amount: number; memo: string; metadata: Record<string, unknown> | null;
  from_address: string; to_address: string; direction: 'user_to_app' | 'app_to_user'; created_at: string; network: string;
  status: { developer_approved: boolean; transaction_verified: boolean; developer_completed: boolean; cancelled: boolean; user_cancelled: boolean };
  transaction: null | { txid: string; verified: boolean; _link?: string };
}
export interface PiUser { uid: string; username?: string }

/** Erreur renvoyée par Pi : on garde le statut HTTP pour décider (réessayer, abandonner), jamais le contenu de la clé. */
export class PiApiError extends Error {
  constructor(public status: number, public piCode: string | undefined, message: string) { super(message); }
}

const TIMEOUT_MS = 10_000;

async function call<T>(method: 'GET' | 'POST', path: string, auth: { key: true } | { bearer: string }, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if ('key' in auth) {
    if (!config.pi.apiKey) throw new HttpError(503, "Le paiement Pi n'est pas configuré sur ce serveur.", 'PI_NOT_CONFIGURED');
    headers.Authorization = `Key ${config.pi.apiKey}`;
  } else headers.Authorization = `Bearer ${auth.bearer}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${config.pi.apiBase}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    console.error(`[pi] ${method} ${path.replace(/[0-9a-f-]{16,}/gi, ':id')} → réseau indisponible ou délai dépassé`);
    throw new PiApiError(0, 'network', 'Le service Pi ne répond pas.');
  }
  const text = await res.text();
  let json: unknown = null; try { json = text ? JSON.parse(text) : null; } catch { /* corps non JSON */ }
  if (!res.ok) {
    const piCode = (json as { error?: string; error_message?: string } | null)?.error;
    // Diagnostic utile (statut + code), jamais d'en-têtes, de clé ni de jeton.
    console.error(`[pi] ${method} ${path.replace(/[0-9a-f-]{16,}/gi, ':id')} → ${res.status}${piCode ? ` ${piCode}` : ''}`);
    throw new PiApiError(res.status, piCode, `Pi a répondu ${res.status}`);
  }
  return json as T;
}

/** Vérifie un jeton d'accès : seule source de vérité sur l'identité (uid) de l'utilisateur Pi. */
export const verifyAccessToken = (accessToken: string) => call<PiUser>('GET', '/me', { bearer: accessToken });
export const getPayment = (id: string) => call<PiPayment>('GET', `/payments/${encodeURIComponent(id)}`, { key: true });
export const approvePayment = (id: string) => call<PiPayment>('POST', `/payments/${encodeURIComponent(id)}/approve`, { key: true });
export const completePayment = (id: string, txid: string) => call<PiPayment>('POST', `/payments/${encodeURIComponent(id)}/complete`, { key: true }, { txid });
export const cancelPayment = (id: string) => call<PiPayment>('POST', `/payments/${encodeURIComponent(id)}/cancel`, { key: true });

/** Montants en Pi : 7 décimales maximum, arrondi vers le haut (l'école n'est jamais lésée par l'arrondi). */
export const toPiAmount = (fcfa: number, rate: number) => Math.ceil((fcfa / rate) * 1e7 - 1e-6) / 1e7;
export const samePiAmount = (a: number, b: number | string) => Math.round(a * 1e7) === Math.round(Number(b) * 1e7);
