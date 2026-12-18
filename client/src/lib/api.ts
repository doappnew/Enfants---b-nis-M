import { t } from '../i18n';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

/** Jeton de session (connexion Pi) : le cookie peut être refusé quand le Pi Browser affiche l'application dans un cadre pinet.com. */
let memToken: string | null = null;
const TK = 'eb_session';
export const getSessionToken = () => { try { return memToken ?? localStorage.getItem(TK); } catch { return memToken; } };
export const setSessionToken = (t: string | null) => { memToken = t; try { t ? localStorage.setItem(TK, t) : localStorage.removeItem(TK); } catch { /* stockage indisponible : on garde la mémoire */ } };

type Opts = { method?: string; body?: unknown; form?: FormData };

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
      credentials: 'include',
      headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(getSessionToken() ? { Authorization: `Bearer ${getSessionToken()}` } : {}) },
      body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    });
  } catch {
    throw new ApiError(0, t('err.network'), 'NETWORK');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('eb:unauthorized'));
    throw new ApiError(res.status, data.error ?? t('err.generic'), data.code);
  }
  return data as T;
}

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : t('err.generic'));
export const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');

/** Unité des montants (FCFA, ou PI pendant la phase de test où les tarifs sont saisis directement en Pi). Renseignée au démarrage depuis /public/config. */
let UNIT: 'FCFA' | 'PI' = 'FCFA';
export const setUnit = (u: 'FCFA' | 'PI') => { UNIT = u; };
export const unitName = () => (UNIT === 'PI' ? 'Pi' : 'FCFA');
export const fmtMoney = (n: number) => `${n < 0 ? '-' : ''}${String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')}\u00A0${unitName()}`;
export const fmtDay = (d?: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '—');
