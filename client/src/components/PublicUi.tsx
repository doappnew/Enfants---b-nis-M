import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { fmtMoney, unitName } from '../lib/api';
import { KIND_LABEL, KIND_ORDER } from '../lib/vitrine';

export function PageHero({ kicker, title, text, back, children, image }: { kicker: string; title: string; text?: string; back?: [string, string]; children?: ReactNode; image?: string }) {
  return (
    <section className="hero-bg relative isolate overflow-hidden text-white">
      {image ? <><img src={image} alt="" aria-hidden className="kenburns absolute inset-0 -z-10 h-full w-full object-cover" /><div className="absolute inset-0 -z-10 bg-gradient-to-t from-navy-900/95 via-navy-900/55 to-navy-900/10 lg:bg-gradient-to-r lg:from-navy-900/90 lg:via-navy-900/55 lg:to-transparent" aria-hidden /></> : <div className="dots absolute inset-0 opacity-60" aria-hidden />}
      <div className={`relative mx-auto max-w-6xl px-4 ${image ? 'flex min-h-[260px] flex-col justify-end py-8 md:min-h-[340px] md:py-12' : 'py-9 md:py-14'}`}>
        {back && <Link to={back[0]} className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-gold-400"><ChevronLeft className="h-4 w-4" />{back[1]}</Link>}
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-gold-400">{kicker}</p>
        <h1 className="mt-2 max-w-3xl text-3xl font-extrabold leading-tight sm:text-4xl md:text-5xl">{title}</h1>
        {text && <p className="mt-4 max-w-2xl text-lg text-navy-100">{text}</p>}
        {children && <div className="mt-6">{children}</div>}
      </div>
    </section>
  );
}
export function Block({ title, kicker, children, tint, id }: { title?: string; kicker?: string; children: ReactNode; tint?: boolean; id?: string }) {
  return (
    <section id={id} className={`scroll-mt-20 py-10 md:py-14 ${tint ? 'bg-white' : ''}`}>
      <div className="mx-auto max-w-6xl px-4">
        {kicker && <p className="text-sm font-bold uppercase tracking-widest text-gold-600">{kicker}</p>}
        {title && <h2 className="mb-6 mt-1 text-2xl font-extrabold text-navy-800 md:text-3xl">{title}</h2>}
        {children}
      </div>
    </section>
  );
}

export interface FeeRow { order: string; level: string; position: number; label: string; kind: string; amount: number; optional: boolean }
/** Tableau des frais publié par l'administration : une ligne par niveau, une colonne par type de frais. */
export function FeeTable({ fees, filter }: { fees: FeeRow[]; filter?: (f: FeeRow) => boolean }) {
  const rows = fees.filter((f) => !filter || filter(f));
  if (!rows.length) return <p className="rounded-xl bg-slate-50 p-5 text-center text-slate-500">Les tarifs seront publiés prochainement par la direction.</p>;
  const kinds = [...new Set(rows.map((r) => r.kind))].sort((a, b) => { const r = (k: string) => (KIND_ORDER.includes(k) ? KIND_ORDER.indexOf(k) : 99); return r(a) - r(b) || a.localeCompare(b); });
  const levels = [...new Map(rows.map((r) => [r.level, r.position])).entries()].sort((a, b) => a[1] - b[1]).map(([l]) => l);
  const cell = (lvl: string, k: string) => rows.find((r) => r.level === lvl && r.kind === k);
  const label = (k: string) => KIND_LABEL[k] ?? rows.find((r) => r.kind === k)?.label ?? k;
  return (
    <div>
      <div className="overflow-x-auto rounded-2xl ring-1 ring-slate-200">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="bg-navy-800 text-white"><tr><th className="px-4 py-3 font-semibold">Niveau</th>{kinds.map((k) => <th key={k} className="px-4 py-3 text-right font-semibold">{label(k)}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {levels.map((l) => (
              <tr key={l} className="hover:bg-navy-50/50"><td className="px-4 py-3 font-semibold text-navy-800">{l.replace(/^(Technique|Formation pro) — /, '')}</td>
                {kinds.map((k) => { const c = cell(l, k); return <td key={k} className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{c ? <>{fmtMoney(c.amount)}{c.optional && <span className="ml-1 text-xs text-slate-500">(facultatif)</span>}</> : <span className="text-slate-300">—</span>}</td>; })}</tr>
            ))}
          </tbody>
        </table>
      </div>
      {unitName() === 'Pi' && <p className="mt-2 text-xs text-slate-500">Phase de test : montants indicatifs exprimés en Pi. La direction publie les montants définitifs.</p>}
    </div>
  );
}
