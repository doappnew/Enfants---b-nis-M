import { fr, type Key } from './fr';
const dictionaries: Record<string, Partial<Record<Key, string>>> = { fr };
let locale = 'fr';
export const setLocale = (l: string) => { locale = dictionaries[l] ? l : 'fr'; };
export const t = (key: Key | string): string => (dictionaries[locale] as Record<string, string>)[key] ?? (fr as Record<string, string>)[key] ?? key;
