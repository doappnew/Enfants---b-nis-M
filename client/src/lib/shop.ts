export interface ShopProduct { id: string; kind: string; title: string; description: string | null; price: number; levelCode: string | null; levelName: string | null; order: string | null; sizeBytes: number }
export const SHOP_KINDS: [string, string][] = [['COURS', 'Cours'], ['GUIDE', 'Guide'], ['EXERCICES', 'Exercices'], ['ANNALES', 'Annales'], ['AUTRE', 'Autre']];
export const kindLabel = (k: string) => SHOP_KINDS.find(([c]) => c === k)?.[1] ?? k;
export const ORDER_TABS: [string, string][] = [['MATERNEL', 'Maternelle'], ['PRIMAIRE', 'Primaire'], ['SECONDAIRE_GENERAL', 'Secondaire'], ['TECHNIQUE_PROFESSIONNEL', 'Technique et pro']];
export const fmtSize = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(n / 1024))} Ko`);
