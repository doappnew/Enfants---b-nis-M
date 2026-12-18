import { Link } from 'react-router-dom';
import { Building, Calculator, CalendarDays, Clock, GraduationCap, HeartHandshake, Landmark, MapPin, ShieldCheck, Sparkles, UserCog } from 'lucide-react';
import { Block, PageHero } from '../../components/PublicUi';
import { Card, Loadable } from '../../components/ui';
import { DEFAULT_VALUES, HOURS, MISSION, OPERATING, ORDERS } from '../../lib/vitrine';
import { useSchools, useUpcoming } from '../../lib/publicData';

/** Onglet « L'école » : mission, valeurs, organisation, fonctionnement et sites. */
export default function School() {
  const schools = useSchools(); const up = useUpcoming();
  const list = schools.data?.schools ?? []; const main = list[0];
  return (
    <>
      <PageHero image="/brand/slides/s1.webp" kicker="L'école" title="Un complexe scolaire au service de la communauté" text={MISSION} />
      <Block title="Notre établissement">
        <div className="grid gap-6 md:grid-cols-3">
          <Card className="md:col-span-2">
            <p className="whitespace-pre-line text-slate-700">{main?.vitrine.history || "Le Complexe scolaire Enfants Bénis accompagne les élèves de la maternelle aux cours primaire, secondaire d'enseignement général ou technique et professionnel. L'école forme en anglais, c'est-à-dire en bilingue (français–anglais), dès la maternelle. Il compte aujourd'hui deux sites en activité et prépare l'ouverture de trois autres."}</p>
            {main?.vitrine.infrastructure && <><h3 className="mb-2 mt-5 font-bold text-navy-800">Infrastructures</h3><p className="whitespace-pre-line text-slate-700">{main.vitrine.infrastructure}</p></>}
            <div className="mt-5 flex flex-wrap gap-2">{ORDERS.map((o) => <Link key={o.slug} to={`/enseignements/${o.slug}`} className="rounded-full bg-navy-50 px-3 py-1.5 text-sm font-semibold text-navy-800 hover:bg-gold-100">{o.title}</Link>)}</div>
          </Card>
          <Card>
            <h3 className="mb-2 flex items-center gap-2 text-lg font-bold text-navy-800"><HeartHandshake className="h-5 w-5 text-gold-600" />Vision et valeurs</h3>
            {main?.vitrine.vision && <p className="mb-3 whitespace-pre-line text-slate-700">{main.vitrine.vision}</p>}
            <ul className="flex flex-wrap gap-2">{(main?.vitrine.values ? main.vitrine.values.split('\n').filter(Boolean) : DEFAULT_VALUES).map((v) => <li key={v} className="rounded-full bg-gold-100 px-3 py-1 text-sm font-semibold text-navy-800">{v}</li>)}</ul>
          </Card>
        </div>
      </Block>

      <Block kicker="Au quotidien" title="Des enseignants proches de chaque enfant">
        <div className="grid grid-cols-3 gap-3 md:gap-5">
          {[['write', "Un accompagnement attentif à l'écrit"], ['wb', 'Apprendre au tableau, ensemble'], ['board', "Des enseignants qui donnent le goût d'apprendre"]].map(([k, c]) => (
            <figure key={k} className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"><img src={`/brand/daily-${k}.webp`} alt={c} loading="lazy" className="aspect-square w-full object-cover" /><figcaption className="p-3 text-xs font-semibold text-navy-800 md:text-sm">{c}</figcaption></figure>
          ))}
        </div>
      </Block>

      <Block tint kicker="Fonctionnement" title="Jours, calendrier et horaires">
        <div className="grid gap-6 md:grid-cols-2">
          <Card><h3 className="flex items-center gap-2 font-bold text-navy-800"><CalendarDays className="h-5 w-5 text-gold-600" />Calendrier de l'année</h3>
            <ul className="mt-3 space-y-2 text-slate-700">{OPERATING.map((x) => <li key={x} className="flex gap-2"><Sparkles className="mt-1 h-4 w-4 shrink-0 text-gold-600" />{x}</li>)}</ul></Card>
          <Card><h3 className="flex items-center gap-2 font-bold text-navy-800"><Clock className="h-5 w-5 text-gold-600" />Horaires de classe</h3>
            <dl className="mt-3 space-y-3">{HOURS.map((h) => <div key={h.label} className="rounded-xl bg-navy-50 p-4"><dt className="text-sm font-semibold text-slate-500">{h.label}</dt><dd className="text-lg font-bold text-navy-800">{h.value}</dd></div>)}</dl></Card>
        </div>
      </Block>

      <Block kicker="Organisation" title="Une administration claire à chaque niveau">
        <div className="grid gap-4 md:grid-cols-3">
          {[[Landmark, 'Direction', "Pilote l'établissement, valide les bulletins, veille au bon fonctionnement de l'école et représente l'école au devant des structures administratives."], [GraduationCap, 'Censorat', "Le Censorat (ou Direction des études) établit les emplois du temps, recrute les enseignants, attribue les cours et assure l'effectivité des cours aux apprenants."], [ShieldCheck, 'Surveillance', "Le surveillant veille à la discipline et à la sécurité des apprenants dans l'enceinte de l'école."], [UserCog, 'Secrétariat', "Accueille et assure les correspondances avec les familles, examine les dossiers d'inscription, tient les listes de classes."], [Calculator, 'Bureau comptable', 'Facture, encaisse, délivre les reçus et suit la situation financière de chaque élève.']].map(([I, t, d]) => {
            const Icon = I as typeof Landmark; return <Card key={t as string} className="card-lift"><span className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-800 text-gold-400"><Icon className="h-6 w-6" /></span><h3 className="mt-3 text-lg font-bold text-navy-800">{t as string}</h3><p className="mt-1 text-slate-600">{d as string}</p></Card>;
          })}
        </div>
        <p className="mt-3 text-sm text-slate-500">Cette organisation vaut pour la maternelle et le primaire (secrétariat administratif) comme pour le secondaire général, technique et professionnel.</p>
      </Block>

      <Block tint kicker="Nos sites" title="Où nous trouver">
        <Loadable loading={schools.loading} error={schools.error} retry={schools.reload}>
          <div className="grid gap-4 md:grid-cols-2">
            {list.map((s) => <Card key={s.id} className="card-lift"><h3 className="flex items-center gap-2 text-lg font-bold text-navy-800"><Building className="h-5 w-5 text-gold-600" />{s.name}</h3>{(s.address || s.city) && <p className="mt-2 flex gap-2 text-slate-600"><MapPin className="h-5 w-5 shrink-0" />{[s.address, s.city].filter(Boolean).join(', ')}</p>}</Card>)}
            {!list.length && <p className="text-slate-500">Les sites seront affichés prochainement.</p>}
          </div>
          {!!up.data?.upcoming.length && <div className="mt-5 rounded-2xl border-2 border-dashed border-gold-500/70 bg-gold-100/50 p-5"><h3 className="font-bold text-navy-800">Prochaines ouvertures <span className="ml-1 rounded-full bg-gold-500 px-2 py-0.5 text-xs font-extrabold uppercase text-navy-900">À venir</span></h3><ul className="mt-2 flex flex-wrap gap-2">{up.data.upcoming.map((n) => <li key={n} className="rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-navy-800 ring-1 ring-gold-500/50">{n} <span className="text-xs font-bold uppercase text-gold-600">· à venir</span></li>)}</ul></div>}
          <p className="mt-4"><Link to="/contact" className="font-bold text-navy-800 underline">Coordonnées et plans d'accès</Link></p>
        </Loadable>
      </Block>
    </>
  );
}
