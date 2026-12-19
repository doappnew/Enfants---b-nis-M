import { useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api, errMsg, setSessionToken } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Alert, Button, Card, Field, Input } from '../components/ui';
import { Logo } from '../components/Logo';
import { t } from '../i18n';
import { piAuthenticate, usePublicConfig } from '../lib/pi';

function Frame({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="relative isolate flex min-h-[85vh] items-center justify-center overflow-hidden px-4 py-8">
      <img src="/brand/slides/s2.webp" alt="" aria-hidden className="kenburns absolute inset-0 -z-10 h-full w-full object-cover" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-navy-900/85 via-navy-900/70 to-navy-900/90" aria-hidden />
      <div className="w-full max-w-md">
        <div className="mb-5 flex justify-center rounded-2xl bg-white/95 px-4 py-2 shadow-lg backdrop-blur"><Link to="/"><Logo /></Link></div>
        <Card className="rise !p-7 shadow-xl"><h1 className="mb-5 text-2xl font-extrabold text-navy-800">{title}</h1>{children}</Card>
      </div>
    </div>
  );
}
const home = (role: string) => (['PARENT', 'ELEVE'].includes(role) ? '/parent' : role === 'ENSEIGNANT' ? '/enseignant' : '/admin');

export function Login() {
  const { me, refresh } = useAuth(); const nav = useNavigate(); const cfg = usePublicConfig();
  const [err, setErr] = useState(''); const [piBusy, setPiBusy] = useState(false);
  if (me) return <Navigate to="/" replace />;
  const piLogin = async () => {
    setErr(''); setPiBusy(true);
    try { if (!cfg) throw new Error('Chargement en cours, réessayez dans un instant.'); const accessToken = await piAuthenticate(cfg); const r = await api<{ sessionToken?: string }>('/auth/pi', { body: { accessToken } }); setSessionToken(r.sessionToken ?? null); await refresh(); nav('/'); }
    catch (x) {
      // Diagnostic (sans jeton) : aide à distinguer un refus du SDK Pi d'une erreur serveur.
      const raw = x instanceof Error ? x.message : typeof x === 'object' ? JSON.stringify(x).slice(0, 160) : String(x);
      setErr(`${errMsg(x)} [diag: ${location.origin} · sdk=${typeof window.Pi} · ${raw.slice(0, 120)}]`);
    } finally { setPiBusy(false); }
  };
  return (
    <div className="relative isolate flex min-h-screen items-center justify-center overflow-hidden px-4 py-8">
      <img src="/brand/slides/s2.webp" alt="" aria-hidden className="kenburns absolute inset-0 -z-10 h-full w-full object-cover" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-b from-navy-900/85 via-navy-900/70 to-navy-900/90" aria-hidden />
      <div className="w-full max-w-md text-center">
        <div className="mx-auto mb-6 inline-flex rounded-2xl bg-white/95 px-4 py-2 shadow-lg backdrop-blur"><Logo /></div>
        <h1 className="text-3xl font-extrabold text-white drop-shadow">Bienvenue</h1>
        <p className="mt-3 text-sm text-navy-50 drop-shadow sm:text-base">Apprendre-Grandir et Réussir, de la MATERNELLE aux cours PRIMAIRE, SECONDAIRE d'enseignement général, technique et professionnel.</p>
        <p className="mt-1 text-sm font-semibold text-gold-400 drop-shadow">Enseignement bilingue (français–anglais) dès la maternelle.</p>
        <Card className="rise mt-6 !p-6 text-left shadow-xl">
          {err && <div className="mb-3"><Alert>{err}</Alert></div>}
          <Button type="button" busy={piBusy || !cfg} variant="gold" className="w-full" onClick={piLogin}>Se connecter avec Pi</Button>
          <p className="mt-3 text-xs text-slate-500">L'accès à l'application se fait uniquement avec votre compte Pi, dans le Pi Browser. Seuls votre identifiant Pi et le nom que vous indiquerez sont utilisés. En vous connectant, vous acceptez la <Link to="/confidentialite" className="underline">politique de confidentialité</Link> et les <Link to="/conditions" className="underline">conditions d'utilisation</Link>.</p>
        </Card>
      </div>
    </div>
  );
}

/** Après la première connexion Pi : seul le nom d'état civil du parent est demandé (nécessaire au dossier scolaire). */
export function CompleteProfile() {
  const { refresh, logout } = useAuth();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setBusy(true); const f = new FormData(e.currentTarget);
    try { await api('/auth/profile', { method: 'PATCH', body: { firstName: f.get('firstName'), lastName: f.get('lastName') } }); await refresh(); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <Frame title="Bienvenue">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-600">Pour établir le dossier de votre enfant, indiquez votre nom tel qu'il figure sur vos documents. Nous ne demandons rien d'autre.</p>
        {err && <Alert>{err}</Alert>}
        <div className="grid grid-cols-2 gap-3"><Field label={t('auth.firstName')}><Input name="firstName" required autoComplete="given-name" /></Field><Field label={t('auth.lastName')}><Input name="lastName" required autoComplete="family-name" /></Field></div>
        <Button type="submit" busy={busy} className="w-full">{t('common.save')}</Button>
        <button type="button" className="w-full text-center text-sm text-slate-500 underline" onClick={() => void logout()}>Me déconnecter</button>
      </form>
    </Frame>
  );
}

export function Privacy() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-12 text-slate-700">
      <h1 className="text-3xl font-extrabold text-navy-800">Politique de confidentialité</h1>
      <Alert kind="info">Ce texte est un modèle de travail. Il doit être relu et validé par la direction (et un conseil juridique) avant la mise en production, notamment au regard de la loi béninoise sur la protection des données personnelles.</Alert>
      <h2 className="text-xl font-bold text-navy-800">Responsable du traitement</h2>
      <p>L'application « ENFANTS BÉNIS Schools » est éditée et exploitée par le promoteur du Complexe scolaire Enfants Bénis, <b>DAAVO SEHO FRANCOIS</b> (Bénin). Pour toute question sur vos données, contactez l'établissement via la page Contact.</p>
      <h2 className="text-xl font-bold text-navy-800">Données concernées</h2>
      <p>Nous traitons les informations des parents (identité, coordonnées), des élèves (identité, scolarité, présences, résultats) et des paiements, uniquement pour la gestion de la scolarité et la communication avec les familles.</p>
      <h2 className="text-xl font-bold text-navy-800">Confidentialité des dossiers d'enfants</h2>
      <p>Chaque parent ne peut consulter que les dossiers des enfants auxquels il est officiellement rattaché. Les informations personnelles des élèves ne sont jamais affichées publiquement.</p>
      <h2 className="text-xl font-bold text-navy-800">Photos et vidéos</h2>
      <p>La photo ou la vidéo d'un mineur n'est publiée que si son parent a donné une autorisation explicite, que vous pouvez modifier à tout moment depuis « Mes enfants ».</p>
      <h2 className="text-xl font-bold text-navy-800">Vos droits</h2>
      <p>Vous pouvez demander l'accès, la rectification ou la suppression de vos données en contactant l'établissement.</p>
      <h2 className="text-xl font-bold text-navy-800">Connexion et paiements Pi Network</h2>
      <p>Si vous utilisez Pi, nous recevons uniquement votre identifiant Pi et votre nom d'utilisateur Pi, ainsi que les paiements que vous effectuez (montant, identifiant de transaction). Nous ne demandons ni votre adresse de portefeuille, ni vos clés, et nous n'en avons jamais besoin.</p>
    </div>
  );
}

export function Terms() {
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-12 text-slate-700">
      <h1 className="text-3xl font-extrabold text-navy-800">Conditions d'utilisation</h1>
      <Alert kind="info">Ce texte est un modèle de travail. Il doit être relu et validé par la direction et un conseil juridique avant la mise en production.</Alert>
      <h2 className="text-xl font-bold text-navy-800">Éditeur</h2>
      <p>Cette application est éditée par le promoteur du Complexe scolaire Enfants Bénis, <b>DAAVO SEHO FRANCOIS</b> (Bénin).</p>
      <h2 className="text-xl font-bold text-navy-800">Usage</h2>
      <p>Cet espace permet aux parents de suivre la scolarité de leurs enfants, de consulter les résultats et de régler les frais de scolarité. Chaque parent ne consulte que les dossiers de ses propres enfants.</p>
      <h2 className="text-xl font-bold text-navy-800">Paiements en Pi</h2>
      <p>Le montant en Pi est affiché avant que vous ne validiez ; s'il est converti depuis une autre monnaie, c'est au taux fixé par l'établissement au moment du paiement. Un paiement n'est enregistré, et un reçu n'est émis, qu'après confirmation par le réseau Pi. Une transaction Pi est définitive : en cas d'erreur, un remboursement est traité par l'établissement, manuellement, après vérification.</p>
      <h2 className="text-xl font-bold text-navy-800">Responsabilités</h2>
      <p>L'établissement reste responsable de la gestion de la scolarité. Pi Network n'est pas partie aux relations entre les familles et l'établissement.</p>
    </div>
  );
}
