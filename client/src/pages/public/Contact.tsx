import { Link } from 'react-router-dom';
import { Clock, Mail, MapPin, Navigation, Phone } from 'lucide-react';
import { Block, PageHero } from '../../components/PublicUi';
import { Button, Card, Empty, Loadable } from '../../components/ui';
import { HOURS } from '../../lib/vitrine';
import { useSchools, useUpcoming } from '../../lib/publicData';

/** Onglet « Contact » : coordonnées, horaires et carte de chaque site. */
export default function Contact() {
  const schools = useSchools(); const up = useUpcoming(); const list = schools.data?.schools ?? [];
  return (
    <>
      <PageHero image="/brand/slides/s5.webp" kicker="Contact" title="Venez nous rencontrer" text="Retrouvez chaque site, ses coordonnées, ses horaires et son plan d'accès." />
      <Block>
        <Loadable loading={schools.loading} error={schools.error} retry={schools.reload}>
          {!list.length ? <Empty>Les coordonnées seront publiées prochainement.</Empty> : (
            <div className="grid gap-6 lg:grid-cols-2">
              {list.map((s) => (
                <Card key={s.id} className="card-lift">
                  <h2 className="text-xl font-bold text-navy-800">{s.name}</h2>
                  <ul className="mt-3 space-y-2 text-slate-700">
                    {(s.address || s.city) && <li className="flex gap-2"><MapPin className="h-5 w-5 shrink-0 text-gold-600" />{[s.address, s.city].filter(Boolean).join(', ')}</li>}
                    {s.phone && <li className="flex gap-2"><Phone className="h-5 w-5 shrink-0 text-gold-600" /><a href={`tel:${s.phone}`} className="font-semibold">{s.phone}</a></li>}
                    {s.email && <li className="flex gap-2"><Mail className="h-5 w-5 shrink-0 text-gold-600" /><a href={`mailto:${s.email}`} className="font-semibold">{s.email}</a></li>}
                    <li className="flex gap-2"><Clock className="mt-0.5 h-5 w-5 shrink-0 text-gold-600" /><span className="whitespace-pre-line">{s.vitrine.hours || HOURS.map((h) => `${h.label} : ${h.value}`).join('\n')}</span></li>
                  </ul>
                  {s.latitude != null && s.longitude != null && <a className="mt-4 inline-flex items-center gap-2 rounded-xl bg-navy-800 px-4 py-2.5 font-semibold text-white" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/directions?route=%3B${s.latitude}%2C${s.longitude}`}><Navigation className="h-4 w-4" />Obtenir l'itinéraire</a>}
                  {s.latitude != null && s.longitude != null
                    ? <iframe title={`Carte — ${s.name}`} loading="lazy" className="mt-4 h-60 w-full rounded-xl ring-1 ring-slate-200" src={`https://www.openstreetmap.org/export/embed.html?bbox=${s.longitude - 0.01}%2C${s.latitude - 0.006}%2C${s.longitude + 0.01}%2C${s.latitude + 0.006}&layer=mapnik&marker=${s.latitude}%2C${s.longitude}`} />
                    : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Le plan d'accès sera ajouté par la direction.</p>}
                </Card>
              ))}
            </div>
          )}
        </Loadable>
        {!!up.data?.upcoming.length && <div className="mt-8 rounded-2xl border-2 border-dashed border-gold-500/70 bg-gold-100/50 p-5"><h2 className="font-bold text-navy-800">Nos prochains sites <span className="ml-1 rounded-full bg-gold-500 px-2 py-0.5 text-xs font-extrabold uppercase text-navy-900">À venir</span></h2><ul className="mt-3 grid gap-2 sm:grid-cols-3">{up.data.upcoming.map((n) => <li key={n} className="rounded-xl bg-white p-3 text-sm font-semibold text-navy-800 ring-1 ring-gold-500/50">{n}<span className="block text-xs font-bold uppercase text-gold-600">Ouverture à venir</span></li>)}</ul></div>}
        <div className="hero-bg mt-10 rounded-3xl p-8 text-center text-white">
          <h2 className="text-2xl font-extrabold">Une question sur l'inscription ?</h2>
          <p className="mx-auto mt-2 max-w-xl text-navy-100">Tout est expliqué étape par étape, et vous pouvez écrire à l'école depuis votre espace parent.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3"><Link to="/admission"><Button variant="gold">Comment s'inscrire</Button></Link><Link to="/connexion"><Button variant="ghost">Mon espace</Button></Link></div>
        </div>
      </Block>
    </>
  );
}
