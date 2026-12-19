import { useSyncExternalStore } from 'react';
import { fr, type Key } from './fr';
import { en } from './en';

export type Lang = 'fr' | 'en';
const dictionaries: Record<Lang, Record<string, string>> = { fr: fr as Record<string, string>, en };
const read = (): Lang => { try { const v = localStorage.getItem('eb_lang'); if (v === 'en' || v === 'fr') return v; } catch { /* ignore */ } return 'fr'; };
let locale: Lang = read();
const listeners = new Set<() => void>();
if (typeof document !== 'undefined') document.documentElement.lang = locale;

export const getLocale = () => locale;
export const setLocale = (l: Lang) => {
  locale = l === 'en' ? 'en' : 'fr';
  try { localStorage.setItem('eb_lang', locale); } catch { /* ignore */ }
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
  listeners.forEach((f) => f());
};
/** Re-rend l'interface quand la langue change. */
export const useLang = (): Lang => useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, getLocale);
export const t = (key: Key | string): string => dictionaries[locale][key] ?? (fr as Record<string, string>)[key] ?? key;
