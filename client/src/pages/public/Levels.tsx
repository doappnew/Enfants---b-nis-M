import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, Clock, Users, Target, Wallet } from 'lucide-react';
import { Block, FeeTable, PageHero } from '../../components/PublicUi';
import { Button, Loadable } from '../../components/ui';
import { ORDERS, orderBySlug, HOURS, type Order } from '../../lib/vitrine';
import { useFees } from '../../lib/publicData';

export function LevelPhoto({ o, tall = false }: { o: Order; tall?: boolean }) {
  const [ok, setOk] = useState(true); const I = o.icon;
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br ${o.tone} ${tall ? 'h-56 md:h-72' : 'h-44'}`}>
      {ok && <img src={`/brand/levels/${o.slug}.webp`} alt={o.title} loading="lazy" onError={() => setOk(false)} className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105" />}
      {!ok && <><div className="dots absolute inset-0" /><I className="absolute -bottom-6 -right-4 h-40 w-40 text-white/25" /></>}
      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
      <span className="absolute left-4 top-4 inline-flex items-center gap-2 rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-navy-800 shadow"><I className="h-4 w-4" />{o.tag}</span>
      <h3 className="absolute bottom-3 left-4 right-4 text-xl font-extrabold text-white drop-shadow md:text-2xl">{o.title}</h3>
    </div>
  );
}

/** Onglet « Enseignements » : les cinq voies, chacune ouvre sa page détaillée. */
export function LevelsIndex() {
  return (
    <>
      <PageHero image="/brand/slides/s4.webp" kicker="Enseignements" title="De la maternelle au métier : cinq parcours" text="Choisissez un parcours pour découvrir ses niveaux, ses horaires, son organisation et ses frais." />
      <Block>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {ORDERS.map((o) => (
            <Link key={o.slug} to={`/enseignements/${o.slug}`} className="group card-lift overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
              <LevelPhoto o={o} />
              <div className="p-5">
                <p className="text-slate-600">{o.short}</p>
                <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><Clock className="h-4 w-4 text-gold-600" />{o.hours}</p>
                <p className="mt-3 inline-flex items-center gap-1 font-bold text-navy-800">Découvrir <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></p>
              </div>
            </Link>
          ))}
        </div>
        <div className="mt-10 rounded-2xl bg-navy-50 p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold text-navy-800"><Clock className="h-5 w-5 text-gold-600" />Horaires</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">{HOURS.map((h) => <li key={h.label}><b className="text-navy-800">{h.label} :</b> {h.value}</li>)}</ul>
        </div>
      </Block>
    </>
  );
}

/** Page détaillée d'un parcours : niveaux, objectifs, horaires, administration, frais. */
export function LevelDetail() {
  const { slug } = useParams(); const o = orderBySlug(slug);
  const fees = useFees();
  if (!o) return <Navigate to="/enseignements" replace />;
  const I = o.icon;
  return (
    <>
      <PageHero kicker={o.tag} title={o.title} text={o.long} back={['/enseignements', 'Tous les enseignements']} />
      <Block>
        <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200"><LevelPhoto o={o} tall /></div>
            <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
              <h2 className="flex items-center gap-2 text-xl font-bold text-navy-800"><I className="h-5 w-5 text-gold-600" />{o.levelsTitle}</h2>
              <ul className="mt-4 grid gap-2 sm:grid-cols-2">{o.levels.map((l) => <li key={l} className="rounded-xl bg-navy-50 px-4 py-3 font-semibold text-navy-800">{l}</li>)}</ul>
            </section>
            <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
              <h2 className="flex items-center gap-2 text-xl font-bold text-navy-800"><Target className="h-5 w-5 text-gold-600" />Ce que vous y trouvez</h2>
              <ul className="mt-3 space-y-2">{o.goals.map((g) => <li key={g} className="flex gap-2 text-slate-700"><span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-gold-500" />{g}</li>)}</ul>
            </section>
          </div>
          <aside className="space-y-4">
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"><h3 className="flex items-center gap-2 font-bold text-navy-800"><Clock className="h-5 w-5 text-gold-600" />Horaires</h3><p className="mt-2 text-lg font-semibold text-slate-700">{o.hours}</p><p className="text-sm text-slate-500">Tous les jours ouvrables, de la mi-septembre à la fin juin.</p></div>
            <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"><h3 className="flex items-center gap-2 font-bold text-navy-800"><Users className="h-5 w-5 text-gold-600" />Administration</h3><ul className="mt-2 space-y-1 text-slate-700">{o.admin.map((a) => <li key={a}>• {a}</li>)}</ul></div>
            <div className="hero-bg rounded-2xl p-5 text-white"><h3 className="font-bold">Inscrire votre enfant</h3><p className="mt-1 text-sm text-navy-100">Découvrez les informations à préparer, puis déposez votre demande en ligne.</p>
              <div className="mt-4 flex flex-wrap gap-2"><Link to="/admission"><Button variant="gold" size="sm">Comment s'inscrire</Button></Link><Link to="/connexion"><Button variant="ghost" size="sm">Se connecter avec Pi</Button></Link></div></div>
          </aside>
        </div>
      </Block>
      <Block tint kicker="Tarifs" title={`Frais — ${o.title}`}>
        <Loadable loading={fees.loading} error={fees.error} retry={fees.reload}>
          <div className="mb-3 flex items-center gap-2 text-slate-600"><Wallet className="h-5 w-5 text-gold-600" />{fees.data?.school ? `Barème ${fees.data.year?.label ?? ''} — ${fees.data.school.name}` : 'Barème'}</div>
          <FeeTable fees={fees.data?.fees ?? []} filter={(f) => f.order === o.feeOrder && (!o.feePrefix || f.level.startsWith(o.feePrefix))} />
        </Loadable>
      </Block>
      <Block title="Autres parcours">
        <div className="flex flex-wrap gap-2">{ORDERS.filter((x) => x.slug !== o.slug).map((x) => <Link key={x.slug} to={`/enseignements/${x.slug}`} className="rounded-full bg-white px-4 py-2 font-semibold text-navy-800 ring-1 ring-slate-300 hover:bg-navy-50">{x.title}</Link>)}</div>
      </Block>
    </>
  );
}
