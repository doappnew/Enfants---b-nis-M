import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { api } from '../lib/api';
import { SPACE_HOME, useAuth } from '../lib/auth';

/** Vrai quand on fait défiler vers le bas : la barre d'onglets se cache ; elle réapparaît dès qu'on remonte, en haut de page ou en bas de page. */
export function useHideOnScroll() {
  const [hidden, setHidden] = useState(false);
  const last = useRef(0);
  const { pathname } = useLocation();
  useEffect(() => { setHidden(false); last.current = window.scrollY; }, [pathname]);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY, d = y - last.current;
        const nearEnd = window.innerHeight + y >= document.documentElement.scrollHeight - 24;
        if (y < 60 || nearEnd || d < -6) setHidden(false); else if (d > 8) setHidden(true);
        if (Math.abs(d) > 6) last.current = y;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return hidden;
}

function useUnread() {
  const { me } = useAuth(); const { pathname } = useLocation();
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!me) { setN(0); return; }
    let live = true;
    const load = () => api<{ unread: number }>('/notifications').then((r) => live && setN(r.unread ?? 0)).catch(() => undefined);
    load(); const id = setInterval(load, 60000);
    return () => { live = false; clearInterval(id); };
  }, [me, pathname]);
  return n;
}

/** Cloche de notifications + identifiant de la personne connectée (nom d'utilisateur Pi, sinon prénom). */
export function UserBell() {
  const { me, space, logout } = useAuth(); const unread = useUnread(); const nav = useNavigate(); const loc = useLocation();
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { setOpen(false); }, [loc.pathname]);
  useEffect(() => {
    if (!open) return; const off = (e: MouseEvent | TouchEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', off); document.addEventListener('touchstart', off); return () => { document.removeEventListener('mousedown', off); document.removeEventListener('touchstart', off); };
  }, [open]);
  if (!me || !space) return null;
  const name = me.user.piUsername ? `@${me.user.piUsername}` : me.user.firstName || 'Mon compte';
  const inSpace = loc.pathname.startsWith(SPACE_HOME[space]);
  const item = 'block w-full rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-navy-800 hover:bg-slate-100';
  return (
    <div className="flex items-center gap-1.5">
      <Link to={`${SPACE_HOME[space]}/notifications`} className="relative rounded-full p-2 text-navy-800 ring-1 ring-slate-200" aria-label={unread ? `Notifications, ${unread} non lues` : 'Notifications'}>
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white">{unread > 9 ? '9+' : unread}</span>}
      </Link>
      <div className="relative" ref={box}>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" className="max-w-[7.5rem] truncate rounded-full bg-navy-800 px-3 py-1.5 text-xs font-bold text-white" title={name}>{name} ▾</button>
        {open && <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-slate-200">
          <Link role="menuitem" to={SPACE_HOME[space]} className={item}>{space === 'admin' ? "Espace d'administration" : space === 'teacher' ? 'Espace enseignant' : 'Mon espace parent'}</Link>
          {inSpace && <Link role="menuitem" to="/" className={item}>Explorer l'école (site)</Link>}
          <button role="menuitem" type="button" className={`${item} text-red-700`} onClick={async () => { setOpen(false); await logout(); nav('/'); }}>Se déconnecter</button>
        </div>}
      </div>
    </div>
  );
}
