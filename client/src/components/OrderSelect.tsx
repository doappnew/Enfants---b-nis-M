import { EDU_ORDERS } from '../lib/orders';
import { Field, Select } from './ui';
/** Filtre « ordre d'enseignement » commun aux listes de l'administration. */
export function OrderSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Field label="Ordre d'enseignement"><Select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Tous</option>{EDU_ORDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>;
}
