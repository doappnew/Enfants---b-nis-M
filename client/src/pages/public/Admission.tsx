import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronDown, FileText, IdCard, ListChecks, Wallet } from 'lucide-react';
import { Block, FeeTable, PageHero } from '../../components/PublicUi';
import { Button, Loadable } from '../../components/ui';
import { BEFORE_YOU_START, FAQ, ORDERS, PAYMENT_POINTS, STEPS } from '../../lib/vitrine';
import { useFees } from '../../lib/publicData';

/** Onglet « Admission » : comment inscrire un enfant, ce qu'il faut préparer, les frais, le paiement. */
export default function Admission() {
  const fees = useFees();
  const [tab, setTab] = useState(ORDERS[1].slug);
  const o = ORDERS.find((x) => x.slug === tab)!;
  return (
    <>
      <PageHero image="/brand/slides/s2.webp" kicker="Admission" title="Inscrire votre enfant, pas à pas" text="Tout se fait depuis l'application : vous préparez quelques informations, vous déposez la demande, l'école vous répond.">
        <div className="flex flex-wrap gap-3"><Link to="/connexion"><Button variant="gold">Commencer avec mon compte Pi</Button></Link></div>
      </PageHero>

      <Block kicker="Le parcours" title="Cinq étapes">
        <ol className="grid gap-4 md:grid-cols-5">
          {STEPS.map((s, i) => (
            <li key={s.title} className="relative rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gold-500 font-extrabold text-navy-900">{i + 1}</span>
              <h3 className="mt-3 font-bold text-navy-800">{s.title}</h3><p className="mt-1 text-sm text-slate-600">{s.text}</p>
            </li>
          ))}
        </ol>
      </Block>

      <Block tint kicker="Avant de commencer" title="Ce qu'il faut préparer">
        <div className="grid gap-5 md:grid-cols-3">
          <div className="rounded-2xl bg-white p-6 ring-1 ring-slate-200"><h3 className="flex items-center gap-2 font-bold text-navy-800"><IdCard className="h-5 w-5 text-gold-600" />Sur l'enfant</h3>
            <ul className="mt-3 space-y-2">{BEFORE_YOU_START.child.map((x) => <li key={x} className="flex gap-2 text-slate-700"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-500" />{x}</li>)}</ul></div>
          <div className="rounded-2xl bg-white p-6 ring-1 ring-slate-200"><h3 className="flex items-center gap-2 font-bold text-navy-800"><ListChecks className="h-5 w-5 text-gold-600" />Sur votre demande</h3>
            <ul className="mt-3 space-y-2">{BEFORE_YOU_START.request.map((x) => <li key={x} className="flex gap-2 text-slate-700"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-500" />{x}</li>)}</ul></div>
          <div className="rounded-2xl bg-white p-6 ring-1 ring-slate-200"><h3 className="flex items-center gap-2 font-bold text-navy-800"><FileText className="h-5 w-5 text-gold-600" />Les pièces à joindre</h3>
            <ul className="mt-3 space-y-2">{BEFORE_YOU_START.documents.map(([d, n]) => <li key={d} className="flex gap-2 text-slate-700"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-500" /><span><b>{d}</b><span className="text-sm text-slate-500"> — {n}</span></span></li>)}</ul>
            <p className="mt-3 text-xs text-slate-500">PDF, JPG ou PNG, 5 Mo maximum par fichier. Le secrétariat peut demander une pièce complémentaire.</p></div>
        </div>
      </Block>

      <Block kicker="Tarifs" title="Frais d'inscription et de scolarité">
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Parcours">
          {ORDERS.map((x) => <button key={x.slug} role="tab" aria-selected={tab === x.slug} onClick={() => setTab(x.slug)} className={`rounded-full px-4 py-2 text-sm font-bold transition ${tab === x.slug ? 'bg-navy-800 text-white' : 'bg-white text-navy-800 ring-1 ring-slate-300 hover:bg-navy-50'}`}>{x.title}</button>)}
        </div>
        <Loadable loading={fees.loading} error={fees.error} retry={fees.reload}>
          <FeeTable fees={fees.data?.fees ?? []} filter={(f) => f.order === o.feeOrder && (!o.feePrefix || f.level.startsWith(o.feePrefix))} />
        </Loadable>
        <p className="mt-3 text-sm text-slate-600">Les fournitures sont facultatives. L'uniforme et l'inscription sont facturés à l'admission.</p>
      </Block>

      <Block tint id="paiement" kicker="Paiement" title="Régler les frais, simplement">
        <div className="grid gap-6 md:grid-cols-[1.2fr_1fr]">
          <ul className="space-y-3">{PAYMENT_POINTS.map((x) => <li key={x} className="flex gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200"><Wallet className="mt-0.5 h-5 w-5 shrink-0 text-gold-600" /><span className="text-slate-700">{x}</span></li>)}</ul>
          <div className="hero-bg self-start rounded-2xl p-6 text-white"><h3 className="text-xl font-extrabold">Prêt à commencer ?</h3><p className="mt-2 text-navy-100">Connectez-vous avec votre compte Pi, ajoutez votre enfant et envoyez votre demande.</p><Link to="/connexion" className="mt-5 inline-block"><Button variant="gold">Se connecter avec Pi</Button></Link></div>
        </div>
      </Block>

      <Block kicker="Questions fréquentes" title="Vous vous demandez…">
        <div className="space-y-3">{FAQ.map(([q, a]) => (
          <details key={q} className="group rounded-2xl bg-white p-5 ring-1 ring-slate-200 open:shadow-sm"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-bold text-navy-800">{q}<ChevronDown className="h-5 w-5 shrink-0 transition group-open:rotate-180" /></summary><p className="mt-3 text-slate-600">{a}</p></details>
        ))}</div>
      </Block>
    </>
  );
}
