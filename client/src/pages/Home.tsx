import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, Hammer, HeartHandshake, MapPinned, Smartphone, Wallet, GraduationCap } from 'lucide-react';
import { Button } from '../components/ui';
import HeroCarousel from '../components/HeroCarousel';
import { LevelPhoto } from './public/Levels';
import { AnnGrid } from './public/Life';
import { ORDERS } from '../lib/vitrine';
import { useAnnouncements, useGallery, useSchools } from '../lib/publicData';

/** Accueil : uniquement la vitrine (publicité et marketing). Chaque sujet détaillé a son propre onglet. */
export default function Home() {
  const schools = useSchools(); const anns = useAnnouncements(); const media = useGallery();
  const n = schools.data?.schools.length || 2;
  const news = (anns.data?.announcements ?? []).filter((a) => a.kind === 'ACTUALITE' || a.kind === 'EVENEMENT').slice(0, 3);
  const pics = (media.data?.media ?? []).filter((m) => m.kind !== 'video').slice(0, 4);
  return (
    <>
      <section className="hero-bg relative isolate overflow-hidden text-white">
        <HeroCarousel />
        <div className="absolute inset-0 bg-gradient-to-b from-navy-900/80 via-navy-900/55 to-navy-900/85 lg:bg-gradient-to-r lg:from-navy-900 lg:via-navy-900/65 lg:to-navy-900/10" aria-hidden />
        <div className="relative mx-auto flex min-h-[480px] max-w-6xl items-end px-4 pb-16 pt-8 sm:min-h-[520px] lg:min-h-[560px] lg:items-center">
          <div className="rise max-w-xl text-center lg:text-left">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-gold-400 ring-1 ring-white/20 backdrop-blur sm:text-xs">Inscriptions ouvertes · Rentrée mi-septembre</p>
            <h1 className="mt-3 text-[1.75rem] font-extrabold leading-tight drop-shadow-lg sm:text-4xl lg:text-5xl">Apprendre, <span className="text-gold-400">grandir</span>, réussir<span className="text-gold-400">.</span></h1>
            <p className="mt-2 text-sm text-navy-50 drop-shadow sm:text-base">Le Complexe scolaire <b className="text-white">Enfants Bénis</b> accompagne vos enfants de la maternelle au secondaire, du technique au métier, avec un enseignement bilingue (français–anglais) dès la maternelle.</p>
            <div className="mt-4 flex items-center justify-center gap-2 lg:justify-start">
              <Link to="/admission" className="flex-1 lg:flex-none"><Button variant="gold" size="sm" className="w-full whitespace-nowrap shadow-lg shadow-black/30">Inscrire mon enfant</Button></Link>
              <Link to="/enseignements" className="flex-1 lg:flex-none"><Button variant="ghost" size="sm" className="w-full whitespace-nowrap">Découvrir les parcours</Button></Link>
            </div>
          </div>
        </div>
      </section>

      <section aria-label="L'école en bref" className="relative z-10 mx-auto -mt-10 max-w-6xl px-4">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl bg-slate-200 shadow-xl ring-1 ring-slate-200 md:grid-cols-4">
          {[[`${n} site${n > 1 ? 's' : ''}`, `en activité${n > 1 ? '' : ''}, d'autres à venir`], ['Maternelle → Tle', 'général, technique, professionnel'], ['7 métiers', 'en formation professionnelle'], ['Sept. → Juin', "l'année scolaire officielle"]].map(([a, b]) => (
            <div key={a} className="bg-white p-4 text-center md:p-6"><p className="text-xl font-extrabold text-navy-800 md:text-2xl">{a}</p><p className="mt-0.5 text-sm text-slate-500">{b}</p></div>
          ))}
        </div>
      </section>

      <section className="py-12 md:py-16">
        <div className="mx-auto max-w-6xl px-4">
          <p className="text-sm font-bold uppercase tracking-widest text-gold-600">Nos parcours</p>
          <h2 className="mb-6 mt-1 text-2xl font-extrabold text-navy-800 md:text-3xl">Une voie pour chaque enfant</h2>
          <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-3 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 lg:grid-cols-5">
            {ORDERS.map((o) => (
              <Link key={o.slug} to={`/enseignements/${o.slug}`} className="group card-lift w-64 shrink-0 snap-start overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 md:w-auto">
                <LevelPhoto o={o} />
                <p className="flex items-center justify-between p-4 font-bold text-navy-800">En savoir plus <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></p>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-white py-12 md:py-16">
        <div className="mx-auto grid max-w-6xl gap-5 px-4 md:grid-cols-3">
          <Link to="/admission" className="hero-bg group relative overflow-hidden rounded-3xl p-7 text-white md:col-span-2">
            <img src="/brand/hero-mobile.webp" alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover opacity-25 transition duration-500 group-hover:scale-105" />
            <div className="relative"><p className="text-sm font-bold uppercase tracking-widest text-gold-400">Rentrée de mi-septembre</p><h3 className="mt-2 text-3xl font-extrabold md:text-4xl">Les inscriptions sont ouvertes</h3><p className="mt-3 max-w-lg text-navy-100">Déposez le dossier de votre enfant en ligne, joignez ses pièces et suivez la réponse de l'école depuis votre téléphone.</p><span className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gold-500 px-5 py-3 font-bold text-navy-900">Comment s'inscrire <ArrowRight className="h-5 w-5" /></span></div>
          </Link>
          <Link to="/enseignements/professionnel" className="group relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-500 to-teal-700 p-7 text-white">
            <Hammer className="absolute -bottom-6 -right-4 h-40 w-40 text-white/20" />
            <div className="relative"><p className="text-sm font-bold uppercase tracking-widest text-emerald-100">Formation professionnelle</p><h3 className="mt-2 text-2xl font-extrabold">Un métier en 3 ans</h3><p className="mt-2 text-emerald-50">Couture, maçonnerie, coiffure, joaillerie…</p><span className="mt-5 inline-flex items-center gap-1 font-bold">Voir les métiers <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" /></span></div>
          </Link>
        </div>
      </section>

      <section className="py-12 md:py-16">
        <div className="mx-auto max-w-6xl px-4">
          <p className="text-sm font-bold uppercase tracking-widest text-gold-600">Pourquoi Enfants Bénis</p>
          <h2 className="mb-6 mt-1 text-2xl font-extrabold text-navy-800 md:text-3xl">Une école proche, une école connectée</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[[HeartHandshake, 'Un cadre bienveillant', "Des classes à taille humaine et un suivi attentif de chaque élève.", '/ecole'], [GraduationCap, 'Du premier jour au métier', 'Maternelle, primaire, secondaire, technique et formation professionnelle au même endroit.', '/enseignements'], [Smartphone, 'Tout dans une application', 'Résultats, présences, messages et paiements, depuis votre téléphone.', '/admission'], [Wallet, 'Paiement en Pi', 'Réglez les frais en Pi, avec reçu et suivi clair de chaque versement.', '/admission#paiement']].map(([I, t, d, to]) => {
              const Icon = I as typeof Wallet; return (
                <Link key={t as string} to={to as string} className="card-lift rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-800 text-gold-400"><Icon className="h-6 w-6" /></span>
                  <h3 className="mt-3 font-bold text-navy-800">{t as string}</h3><p className="mt-1 text-sm text-slate-600">{d as string}</p>
                </Link>);
            })}
          </div>
        </div>
      </section>

      {(news.length > 0 || pics.length > 0) && (
        <section className="bg-white py-12 md:py-16"><div className="mx-auto max-w-6xl px-4">
          {news.length > 0 && <><div className="mb-5 flex items-end justify-between"><h2 className="text-2xl font-extrabold text-navy-800 md:text-3xl">À la une</h2><Link to="/vie-scolaire" className="font-bold text-navy-800 underline">Toute la vie de l'école</Link></div><AnnGrid items={news} empty="" /></>}
          {pics.length > 0 && <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">{pics.map((m) => <Link key={m.id} to="/vie-scolaire#galerie"><img src={m.url} alt={m.caption ?? ''} loading="lazy" className="aspect-square w-full rounded-xl object-cover" /></Link>)}</div>}
        </div></section>
      )}

      <section className="py-12 md:py-16"><div className="mx-auto max-w-6xl px-4">
        <div className="hero-bg relative overflow-hidden rounded-3xl p-8 text-center text-white md:p-12">
          <img src="/brand/logo.webp" alt="" aria-hidden className="mx-auto mb-4 h-24 w-24 rounded-full bg-white p-0.5 shadow-lg ring-2 ring-gold-400" />
          <h2 className="text-2xl font-extrabold md:text-3xl">Rejoignez la famille Enfants Bénis</h2>
          <p className="mx-auto mt-2 max-w-xl text-navy-100">Créez votre compte, ajoutez vos enfants et déposez votre demande d'inscription en ligne.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3"><Link to="/connexion"><Button variant="gold">Se connecter avec Pi</Button></Link><Link to="/contact"><Button variant="ghost"><MapPinned className="h-4 w-4" />Nous trouver</Button></Link></div>
          <p className="mt-4 flex items-center justify-center gap-2 text-sm text-navy-200"><BadgeCheck className="h-4 w-4 text-gold-400" />Les données des enfants restent privées.</p>
        </div>
      </div></section>
    </>
  );
}
