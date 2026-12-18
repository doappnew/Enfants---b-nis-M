export const EDU_ORDERS: [string, string][] = [['MATERNEL', 'Maternel'], ['PRIMAIRE', 'Primaire'], ['SECONDAIRE_GENERAL', 'Secondaire général'], ['TECHNIQUE_PROFESSIONNEL', 'Technique et professionnel']];
export const orderLabel = (o?: string | null) => EDU_ORDERS.find(([k]) => k === o)?.[1] ?? '';
