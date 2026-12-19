import { setLocale, t, useLang } from '../i18n';

/** Choix de la langue : français ou anglais. */
export function LangSwitch({ light = false, className = '' }: { light?: boolean; className?: string }) {
  const lang = useLang();
  const pill = (l: 'fr' | 'en', label: string) => (
    <button type="button" onClick={() => setLocale(l)} aria-pressed={lang === l} aria-label={`${t('lang.label')} : ${label}`}
      className={`rounded-full px-3 py-1 text-xs font-bold transition ${lang === l ? 'bg-gold-400 text-navy-900 shadow' : light ? 'text-white/85 hover:bg-white/15' : 'text-navy-800 hover:bg-navy-50'}`}>{l.toUpperCase()}</button>
  );
  return <span role="group" aria-label={t('lang.label')} className={`inline-flex items-center gap-0.5 rounded-full p-0.5 ${light ? 'bg-white/10 ring-1 ring-white/25 backdrop-blur' : 'bg-white ring-1 ring-slate-200'} ${className}`}>{pill('fr', 'Français')}{pill('en', 'English')}</span>;
}
