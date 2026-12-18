import type { ReactNode } from 'react';
import { BookOpen } from 'lucide-react';
import { fmtMoney } from '../lib/api';
import { kindLabel, type ShopProduct } from '../lib/shop';

const TONE: Record<string, string> = {
  MATERNEL: 'from-rose-500 to-orange-400', PRIMAIRE: 'from-sky-600 to-cyan-400', SECONDAIRE_GENERAL: 'from-navy-800 to-navy-600', TECHNIQUE_PROFESSIONNEL: 'from-emerald-700 to-emerald-500',
};
/** Un livre : couverture colorée selon le cycle, titre, prix, action. */
export function Book({ p, action }: { p: ShopProduct; action?: ReactNode }) {
  return (
    <article className="flex w-40 shrink-0 snap-start flex-col sm:w-44">
      <div className={`relative flex aspect-[3/4] flex-col justify-between overflow-hidden rounded-r-xl rounded-l-sm bg-gradient-to-br p-3 text-white shadow-lg shadow-slate-400/40 ${TONE[p.order ?? ''] ?? 'from-gold-600 to-gold-400'}`}>
        <span className="absolute inset-y-0 left-0 w-2.5 bg-black/25" aria-hidden />
        <span className="ml-2 text-[10px] font-bold uppercase tracking-widest text-white/80">{kindLabel(p.kind)}</span>
        <div className="ml-2"><BookOpen className="mb-1 h-6 w-6 text-white/70" /><p className="text-base font-extrabold leading-tight">{p.title.replace(/ \(exemple\)$/i, '')}</p>{/exemple\)$/i.test(p.title) && <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-white/75">Exemple</p>}</div>
        <span className="ml-2 inline-block self-start rounded-full bg-white/95 px-2.5 py-0.5 text-sm font-extrabold text-navy-800">{fmtMoney(p.price)}</span>
      </div>
      {p.description && <p className="mt-2 line-clamp-2 text-xs text-slate-500">{p.description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </article>
  );
}

/** Étagère : rangée de livres d'un niveau, défilement horizontal. */
export function Shelf({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-7">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-extrabold text-navy-800"><span className="h-5 w-1.5 rounded bg-gold-500" />{title}</h2>
      <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-4">{children}</div>
      <div className="-mt-1 h-2 rounded-full bg-gradient-to-b from-amber-800/30 to-transparent" aria-hidden />
    </section>
  );
}
/** Regroupe par niveau, dans l'ordre pédagogique (M1 → Tle) ; les documents « tous niveaux » en premier. */
export function groupByLevel<T extends ShopProduct>(items: T[], order: string[]): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const p of items) { const k = p.levelName ?? 'Tous niveaux'; (m.get(k) ?? m.set(k, []).get(k)!).push(p); }
  const rank = (k: string, arr: T[]) => (arr[0].levelCode ? order.indexOf(arr[0].levelCode) + 1 : 0);
  return [...m.entries()].sort((a, b) => rank(a[0], a[1]) - rank(b[0], b[1]));
}
export const LEVEL_ORDER = ['M1', 'M2', 'CI', 'CP', 'CE1', 'CE2', 'CM1', 'CM2', '6E', '5E', '4E', '3E', '2NDE', '1ERE', 'TLE', 'TECH-1A', 'TECH-2A'];
