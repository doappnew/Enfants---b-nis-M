import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setSessionToken } from './api';

export interface Me {
  user: { id: string; email: string | null; firstName: string; lastName: string; role: string; schoolId: string | null; piUsername?: string | null; needsProfile?: boolean };
  permissions: string[];
  schools: { id: string; name: string; code: string }[];
}
interface Ctx {
  me: Me | null; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void>;
  can: (perm: string) => boolean; isStaff: boolean; space: 'parent' | 'teacher' | 'admin' | null;
}
const AuthCtx = createContext<Ctx>(null as never);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try { setMe(await api<Me>('/auth/me')); } catch { setMe(null); } finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const h = () => setMe(null);
    window.addEventListener('eb:unauthorized', h);
    return () => window.removeEventListener('eb:unauthorized', h);
  }, []);
  const logout = async () => { try { await api('/auth/logout', { method: 'POST' }); } finally { setSessionToken(null); setMe(null); } };
  const can = (p: string) => !!me?.permissions.includes(p);
  const isStaff = !!me && !['PARENT', 'ELEVE'].includes(me.user.role);
  const space = !me ? null : ['PARENT', 'ELEVE'].includes(me.user.role) ? 'parent' : me.user.role === 'ENSEIGNANT' ? 'teacher' : 'admin';
  return <AuthCtx.Provider value={{ me, loading, refresh, logout, can, isStaff, space }}>{children}</AuthCtx.Provider>;
}

export const SPACE_HOME = { parent: '/parent', teacher: '/enseignant', admin: '/admin' } as const;
