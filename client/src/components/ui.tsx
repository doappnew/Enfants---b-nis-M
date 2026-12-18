import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { t } from '../i18n';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'gold' | 'ghost' | 'danger' | 'success'; busy?: boolean; size?: 'md' | 'sm' };
export function Button({ variant = 'primary', busy, size = 'md', className = '', children, disabled, ...p }: BtnProps) {
  const v = {
    primary: 'bg-navy-800 text-white hover:bg-navy-700',
    gold: 'bg-gold-500 text-navy-900 hover:bg-gold-400',
    success: 'bg-success-500 text-white hover:bg-success-700',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'bg-white text-navy-800 ring-1 ring-slate-300 hover:bg-slate-50',
  }[variant];
  const s = size === 'sm' ? 'px-3 py-1.5 text-sm' : 'px-5 py-3 text-base';
  return (
    <button {...p} disabled={disabled || busy} className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl font-semibold transition disabled:opacity-60 ${s} ${v} ${className}`}>
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{children}
    </button>
  );
}

const field = 'w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-base text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-200';
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>((p, r) => <input ref={r} {...p} className={`${field} ${p.className ?? ''}`} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>((p, r) => <select ref={r} {...p} className={`${field} ${p.className ?? ''}`} />);
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>((p, r) => <textarea ref={r} rows={4} {...p} className={`${field} ${p.className ?? ''}`} />);

export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) =>
  <div className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200 ${className}`}>{children}</div>;

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children: ReactNode }) {
  const c = { error: 'bg-red-50 text-red-800 ring-red-200', success: 'bg-success-50 text-success-700 ring-green-200', info: 'bg-navy-50 text-navy-800 ring-navy-100' }[kind];
  const Icon = kind === 'success' ? CheckCircle2 : AlertTriangle;
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-xl px-4 py-3 text-sm ring-1 ${c}`}><Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden /><div>{children}</div></div>;
}

export function Spinner({ label }: { label?: string }) {
  return <div className="flex items-center justify-center gap-3 p-10 text-slate-500" role="status"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />{label ?? t('common.loading')}</div>;
}
export function Loadable({ loading, error, retry, children }: { loading: boolean; error: string | null; retry: () => void; children: ReactNode }) {
  if (loading) return <Spinner />;
  if (error) return <div className="space-y-3 p-4"><Alert>{error}</Alert><Button variant="ghost" onClick={retry}>{t('common.retry')}</Button></div>;
  return <>{children}</>;
}
export const Empty = ({ children }: { children?: ReactNode }) => <p className="rounded-xl bg-slate-50 p-6 text-center text-slate-500">{children ?? t('common.none')}</p>;

const tone: Record<string, string> = {
  BROUILLON: 'bg-slate-100 text-slate-700', EN_ATTENTE: 'bg-amber-100 text-amber-800', EN_COURS_EXAMEN: 'bg-navy-100 text-navy-800',
  DOCUMENTS_REQUIS: 'bg-orange-100 text-orange-800', ACCEPTE: 'bg-success-50 text-success-700', REFUSE: 'bg-red-100 text-red-700',
  FINALISEE: 'bg-success-500 text-white', ACTIF: 'bg-success-50 text-success-700', PROSPECT: 'bg-slate-100 text-slate-700',
  TRANSFERE: 'bg-amber-100 text-amber-800', ARCHIVE: 'bg-slate-200 text-slate-700',
  EMISE: 'bg-navy-100 text-navy-800', PARTIELLE: 'bg-amber-100 text-amber-800', PAYEE: 'bg-success-500 text-white', ANNULEE: 'bg-slate-200 text-slate-600',
  CONFIRME: 'bg-success-50 text-success-700', REMBOURSE: 'bg-red-100 text-red-700', RETARD: 'bg-red-100 text-red-700',
};
export const Badge = ({ code, label }: { code: string; label?: string }) =>
  <span className={`inline-block rounded-full px-3 py-1 text-xs font-semibold ${tone[code] ?? 'bg-slate-100 text-slate-700'}`}>{label ?? t(`status.${code}`)}</span>;

export function PageTitle({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="hero-bg relative mb-6 overflow-hidden rounded-2xl p-4 text-white shadow-md sm:p-6">
      <div className="dots absolute inset-0 opacity-50" aria-hidden /><div className="absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-gold-500 via-gold-400 to-transparent" aria-hidden />
      <div className="relative flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><h1 className="text-xl font-extrabold sm:text-3xl">{title}</h1>{sub && <p className="mt-1 max-w-2xl text-sm text-navy-100 sm:text-base">{sub}</p>}</div>
        {action && <div className="text-navy-900">{action}</div>}
      </div>
    </div>
  );
}
