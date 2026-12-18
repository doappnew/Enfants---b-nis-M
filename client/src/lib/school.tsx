import { createContext, useContext, useState, type ReactNode } from 'react';
import { useAuth } from './auth';
import { Select } from '../components/ui';

const Ctx = createContext<{ schoolId: string; setSchoolId: (s: string) => void }>({ schoolId: '', setSchoolId: () => {} });
export const useSchool = () => useContext(Ctx);

/** École active dans l'administration. Les écoles proposées sont celles autorisées par le serveur. */
export function SchoolProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [id, setId] = useState('');
  const schools = me?.schools ?? [];
  const schoolId = schools.some((s) => s.id === id) ? id : (me?.user.schoolId && schools.some((s) => s.id === me.user.schoolId) ? me.user.schoolId : schools[0]?.id ?? '');
  return <Ctx.Provider value={{ schoolId, setSchoolId: setId }}>{children}</Ctx.Provider>;
}
export function SchoolSelect() {
  const { me } = useAuth(); const { schoolId, setSchoolId } = useSchool();
  if (!me || me.schools.length < 2) return null;
  return <div className="w-full max-w-xs"><Select aria-label="Établissement" value={schoolId} onChange={(e) => setSchoolId(e.target.value)}>{me.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></div>;
}
