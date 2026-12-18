/** Fonctions pures de comptabilité (FCFA, entiers). Aucune dépendance base de données : entièrement testables. */

export type EntryKind = 'DEBIT' | 'CREDIT' | 'REMISE' | 'REMBOURSEMENT' | 'CORRECTION';

/** Effet d'une écriture sur la dette de l'élève : + augmente ce qu'il doit, − le diminue. CORRECTION est déjà signée. */
export function signed(kind: EntryKind | string, amount: number): number {
  switch (kind) {
    case 'DEBIT': case 'REMBOURSEMENT': return amount;
    case 'CREDIT': case 'REMISE': return -amount;
    case 'CORRECTION': return amount;
    default: throw new Error(`Type d'écriture inconnu : ${kind}`);
  }
}
export const balanceOf = (entries: { kind: string; amount: number }[]) => entries.reduce((s, e) => s + signed(e.kind, e.amount), 0);

/** Remise en pourcentage : arrondie à l'entier inférieur (jamais au détriment de l'école par arrondi). */
export const percentAmount = (base: number, pct: number) => Math.floor((base * pct) / 100);

/** Formatage manuel (espace simple) : les polices PDF standard n'ont pas l'espace fine insécable de Intl. */
let UNIT: 'FCFA' | 'PI' = 'FCFA';
export const setAccountingUnit = (u: 'FCFA' | 'PI') => { UNIT = u; };
export const unitName = () => (UNIT === 'PI' ? 'Pi' : 'FCFA');
export const unitWords = () => (UNIT === 'PI' ? 'Pi' : 'francs CFA');
export function fmtMoney(n: number): string {
  const neg = n < 0; const s = String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${neg ? '-' : ''}${s} ${unitName()}`;
}

/* ─── Montant en lettres (orthographe française, réforme de 1990 non appliquée : traits d'union classiques évités) ─── */
const U = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const T = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
function below100(n: number): string {
  if (n < 17) return U[n];
  if (n < 20) return `dix-${U[n - 10]}`;
  if (n < 70) { const t = Math.floor(n / 10), u = n % 10; return u === 0 ? T[t] : u === 1 ? `${T[t]} et un` : `${T[t]}-${U[u]}`; }
  if (n < 80) { const r = n - 60; return r === 11 ? 'soixante et onze' : `soixante-${below100(r)}`; }
  if (n === 80) return 'quatre-vingts';
  return `quatre-vingt-${below100(n - 80)}`;
}
function below1000(n: number, final: boolean): string {
  const h = Math.floor(n / 100), r = n % 100;
  const hundreds = h === 0 ? '' : h === 1 ? 'cent' : `${U[h]} cent${r === 0 && final ? 's' : ''}`;
  if (r === 0) return hundreds;
  const rest = r === 80 && !final ? 'quatre-vingt' : below100(r);
  return hundreds ? `${hundreds} ${rest}` : rest;
}
export function amountInWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999_999) throw new Error('Montant hors limites.');
  if (n === 0) return 'zéro';
  const parts: string[] = [];
  const bn = Math.floor(n / 1_000_000_000), mn = Math.floor((n % 1_000_000_000) / 1_000_000), th = Math.floor((n % 1_000_000) / 1000), rest = n % 1000;
  if (bn) parts.push(`${bn === 1 ? 'un' : below1000(bn, false)} milliard${bn > 1 ? 's' : ''}`);
  if (mn) parts.push(`${mn === 1 ? 'un' : below1000(mn, false)} million${mn > 1 ? 's' : ''}`);
  if (th) parts.push(th === 1 ? 'mille' : `${below1000(th, false)} mille`);
  if (rest) parts.push(below1000(rest, true));
  return parts.join(' ');
}

/* ─── Retards de paiement ─── */
export interface InstallmentInfo { id: string; dueDate: string; amount: number }
export interface MoratoriumInfo { planId: string | null; newDueDate: string; status: string }
export interface OverdueInput {
  total: number; outstanding: number; dueDate: string | null;
  installments: InstallmentInfo[]; moratoriums: MoratoriumInfo[]; today: string; // YYYY-MM-DD
}
export interface OverdueResult { overdue: number; effectiveDueDate: string | null; installments: (InstallmentInfo & { effectiveDate: string })[] }

const maxDate = (a: string, b: string) => (a >= b ? a : b);
/**
 * Montant en retard à la date `today`.
 * - Avec échéancier : somme des échéances échues (moratoire pris en compte) moins ce qui a déjà été réglé ou remisé.
 * - Sans échéancier : tout le solde si la date limite (prolongée par un moratoire actif) est dépassée.
 */
export function overdueInfo(i: OverdueInput): OverdueResult {
  const active = i.moratoriums.filter((m) => m.status === 'ACTIF');
  const settled = i.total - i.outstanding;
  if (i.installments.length) {
    const inst = [...i.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((p) => {
      const ext = active.filter((m) => m.planId === p.id).map((m) => m.newDueDate);
      return { ...p, effectiveDate: ext.reduce(maxDate, p.dueDate) };
    });
    const dueByNow = inst.filter((p) => p.effectiveDate < i.today).reduce((s, p) => s + p.amount, 0);
    const next = inst.find((p) => p.effectiveDate >= i.today)?.effectiveDate ?? null;
    return { overdue: Math.max(0, Math.min(i.outstanding, dueByNow - settled)), effectiveDueDate: next, installments: inst };
  }
  if (!i.dueDate) return { overdue: 0, effectiveDueDate: null, installments: [] };
  const eff = active.filter((m) => m.planId === null).map((m) => m.newDueDate).reduce(maxDate, i.dueDate);
  return { overdue: eff < i.today && i.outstanding > 0 ? i.outstanding : 0, effectiveDueDate: eff, installments: [] };
}

/** Date du jour au Bénin (UTC+1, sans heure d'été). */
export const todayBenin = (now = new Date()) => new Date(now.getTime() + 3600_000).toISOString().slice(0, 10);

/** Protection contre l'injection de formules dans Excel/LibreOffice à l'export CSV. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: unknown[][]) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n');
