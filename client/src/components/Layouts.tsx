import { useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, Banknote, Coins, Receipt, Wallet, BookOpenCheck, CalendarCheck, ClipboardCheck, FileBadge, Library, Bell, Building2, CalendarDays, ClipboardList, FileText, GraduationCap, Home, LayoutDashboard, Layers, LogOut, Menu, Newspaper, ScrollText, ShieldCheck, Users, X, Baby, Mail, Images, LayoutGrid, School, Route, UserRound, Phone } from 'lucide-react';
import { Logo } from './Logo';
import { SPACE_HOME, useAuth } from '../lib/auth';
import { t } from '../i18n';
import { Button } from './ui';
import { UserBell, useHideOnScroll } from './Chrome';
import { LangSwitch } from './LangSwitch';

/** Site public : en-tête sur ordinateur, barre d'onglets en bas sur téléphone. */
export function PublicLayout() {
  const { me, space } = useAuth(); const hide = useHideOnScroll(); const dest = space ? SPACE_HOME[space] : '/'; const isStaff = space !== 'parent';
  const loc = useLocation();
  const links: [string, string][] = [['/ecole', t('nav.about')], ['/enseignements', t('nav.levels')], ['/admission', 'Admission'], ['/bibliotheque', 'Bibliothèque'], ['/vie-scolaire', 'Vie scolaire'], ['/contact', t('nav.contact')]];
  const tabs: [string, string, ReactNode][] = [
    ['/', t('nav.home'), <Home key="h" className="h-5 w-5" />], ['/ecole', t('nav.about'), <School key="e" className="h-5 w-5" />],
    ['/enseignements', 'Cours', <Route key="p" className="h-5 w-5" />], ['/admission', 'Admission', <FileText key="a" className="h-5 w-5" />],
    ['/bibliotheque', 'Bibliothèque', <BookOpen key="b" className="h-5 w-5" />],
  ];
  const is = (to: string) => (to === '/' ? loc.pathname === '/' : loc.pathname === to || loc.pathname.startsWith(to + '/'));
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-1.5 lg:py-2.5">
          <Link to="/" aria-label="Accueil"><Logo compact /></Link>
          <nav className="hidden items-center gap-6 lg:flex" aria-label="Navigation principale">
            {links.map(([h, l]) => <NavLink key={h} to={h} className={({ isActive }) => `border-b-2 py-1 font-semibold transition ${isActive ? 'border-gold-500 text-navy-800' : 'border-transparent text-slate-600 hover:text-navy-700'}`}>{l}</NavLink>)}
          </nav>
          <div className="flex items-center gap-2">
            <LangSwitch />
            {me ? <><UserBell /><Link to={dest} className="hidden lg:block"><Button size="sm">{isStaff ? t('nav.admin') : t('nav.parentSpace')}</Button></Link></> : <>
              <Link to="/connexion" className="hidden font-semibold text-navy-800 sm:block">{t('nav.login')}</Link>
              <Link to="/connexion" className="rounded-full bg-navy-800 px-3 py-1.5 text-xs font-bold text-white sm:hidden">{t('nav.login')}</Link>
              </>}
          </div>
        </div>
      </header>
      <main className="flex-1 pb-14 md:pb-0"><Outlet /></main>
      <footer className="bg-navy-900 pb-24 pt-10 text-sm text-navy-200 md:pb-10">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 md:grid-cols-3">
          <div><Logo light /><p className="mt-3 max-w-xs">Apprendre-Grandir et Réussir, de la MATERNELLE aux cours PRIMAIRE, SECONDAIRE d'enseignement général, technique et professionnel.</p></div>
          <ul className="grid grid-cols-2 gap-2">{links.map(([h, l]) => <li key={h}><Link className="hover:text-white" to={h}>{l}</Link></li>)}<li><Link className="hover:text-white" to="/connexion">Connexion</Link></li></ul>
          <p>© {new Date().getFullYear()} ENFANTS BÉNIS Schools — Bénin<br /><Link className="underline" to="/confidentialite">Politique de confidentialité</Link> · <Link className="underline" to="/conditions">Conditions</Link></p>
        </div>
      </footer>
      <nav aria-label="Onglets" className={`tabbar safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur transition-transform duration-300 md:hidden ${hide ? 'translate-y-full' : ''}`}>
        <ul className="grid grid-cols-5">
          {tabs.map(([to, label, icon]) => {
            const active = is(to);
            return <li key={to}><Link to={to} className={`flex flex-col items-center gap-0 py-1 text-[10px] font-semibold ${active ? 'text-navy-800' : 'text-slate-500'}`}>
              <span className={`rounded-full px-3 py-0.5 transition ${active ? 'bg-gold-100 text-navy-800' : ''}`}>{icon}</span>{label}</Link></li>;
          })}
        </ul>
      </nav>
    </div>
  );
}

type Item = { to: string; label: string; icon: ReactNode; end?: boolean; perm?: string; group?: string; tab?: boolean };

/** Espace connecté : menu latéral groupé (ordinateur) + onglets du bas et menu « Plus » (téléphone). */
function Shell({ items, title, children }: { items: Item[]; title: string; children?: ReactNode }) {
  const { me, logout, can, space } = useAuth();
  const nav = useNavigate(); const hide = useHideOnScroll();
  const [open, setOpen] = useState(false);
  const visible = items.filter((i) => !i.perm || can(i.perm));
  const tabs = visible.filter((i) => i.tab).slice(0, 4);
  const groups = visible.reduce<Record<string, Item[]>>((a, i) => { (a[i.group ?? ''] ??= []).push(i); return a; }, {});
  const link = (i: Item, onClick?: () => void) => (
    <NavLink key={i.to} to={i.to} end={i.end} onClick={onClick} className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium transition ${isActive ? 'bg-gold-500 text-navy-900 shadow' : 'text-navy-100 hover:bg-white/10'}`}>
      {i.icon}{i.label}
    </NavLink>
  );
  const bar = (onClick?: () => void) => (
    <nav aria-label={title} className="space-y-5">
      {Object.entries(groups).map(([g, list]) => (
        <div key={g}>
          {g && <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-[0.18em] text-gold-400/90">{g}</p>}
          <div className="space-y-0.5">{list.map((i) => link(i, onClick))}</div>
        </div>
      ))}
    </nav>
  );
  const initials = `${me?.user.firstName?.[0] ?? ''}${me?.user.lastName?.[0] ?? ''}`.toUpperCase() || '?';
  const out = async () => { await logout(); nav('/'); };
  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-72 shrink-0 flex-col bg-gradient-to-b from-navy-900 to-navy-800 p-4 lg:flex">
        <Link to="/" className="mb-6 block"><Logo light /></Link>
        <div className="flex-1 overflow-y-auto pr-1">{bar()}</div>
        <div className="mt-4 flex items-center gap-3 rounded-2xl bg-white/10 p-3 text-white">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gold-500 font-bold text-navy-900">{initials}</span>
          <span className="min-w-0 flex-1 text-sm leading-tight"><b className="block truncate">{me?.user.firstName} {me?.user.lastName}</b><span className="text-navy-200">{t(`role.${me?.user.role}`)}</span></span>
          <button onClick={out} className="rounded-lg p-2 hover:bg-white/10" aria-label={t('nav.logout')}><LogOut className="h-5 w-5" /></button>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200/80 bg-white/90 px-3 py-1.5 backdrop-blur-md lg:px-4 lg:py-2.5">
          <Link to="/" className="lg:hidden" aria-label="Accueil"><Logo compact /></Link>
          <span className="hidden text-lg font-bold text-navy-800 lg:block">{title}</span>
          <UserBell />
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-4 pb-20 sm:p-6 lg:pb-6">{children ?? <Outlet />}</main>
      </div>

      <nav aria-label="Onglets" className={`tabbar safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur transition-transform duration-300 lg:hidden ${hide ? 'translate-y-full' : ''}`}>
        <ul className="grid" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
          {tabs.map((i) => (
            <li key={i.to}><NavLink to={i.to} end={i.end} className={({ isActive }) => `flex flex-col items-center gap-0 py-1 text-[10px] font-semibold ${isActive ? 'text-navy-800' : 'text-slate-500'}`}>
              {({ isActive }) => <><span className={`rounded-full px-3 py-0.5 transition ${isActive ? 'bg-gold-100' : ''}`}>{i.icon}</span>{i.label.split(' ')[0]}</>}
            </NavLink></li>
          ))}
          <li><button onClick={() => setOpen(true)} className="flex w-full flex-col items-center gap-0.5 py-1 text-[10px] font-semibold text-slate-500"><span className="px-3 py-0.5"><LayoutGrid className="h-5 w-5" /></span>Plus</button></li>
        </ul>
      </nav>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-gradient-to-b from-navy-800 to-navy-900 p-4 pb-8">
            <div className="mb-4 flex items-center justify-between"><Logo light compact /><button onClick={() => setOpen(false)} className="rounded-full bg-white/10 p-2 text-white" aria-label="Fermer"><X /></button></div>
            {bar(() => setOpen(false))}
            <button onClick={out} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-white/10 py-3 font-semibold text-white"><LogOut className="h-5 w-5" />{t('nav.logout')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

const ic = 'h-5 w-5 shrink-0';
export const AdminLayout = () => (
  <Shell title="Administration" items={[
    { group: 'Pilotage', to: '/admin', label: 'Tableau de bord', icon: <LayoutDashboard className={ic} />, end: true, perm: 'students.read', tab: true },
    { group: 'Pilotage', to: '/admin/reseau', label: 'Vue réseau', icon: <Building2 className={ic} />, perm: 'students.read' },
    { group: 'Scolarité', to: '/admin/inscriptions', label: 'Inscriptions', icon: <ClipboardList className={ic} />, perm: 'applications.review', tab: true },
    { group: 'Scolarité', to: '/admin/eleves', label: 'Élèves', icon: <GraduationCap className={ic} />, perm: 'students.read', tab: true },
    { group: 'Scolarité', to: '/admin/parents', label: 'Parents', icon: <Users className={ic} />, perm: 'parents.read' },
    { group: 'Scolarité', to: '/admin/enseignants', label: 'Enseignants', icon: <GraduationCap className={ic} />, perm: 'teachers.manage' },
    { group: 'Scolarité', to: '/admin/notes', label: 'Notes', icon: <ClipboardList className={ic} />, perm: 'grades.validate' },
    { group: 'Scolarité', to: '/admin/classes', label: 'Classes et niveaux', icon: <Layers className={ic} />, perm: 'structure.manage' },
    { group: 'Scolarité', to: '/admin/annees', label: 'Années scolaires', icon: <CalendarDays className={ic} />, perm: 'structure.manage' },
    { group: 'Scolarité', to: '/admin/matieres', label: 'Matières et enseignants', icon: <Library className={ic} />, perm: 'structure.manage' },
    { group: 'Scolarité', to: '/admin/periodes', label: 'Périodes et calcul', icon: <BookOpenCheck className={ic} />, perm: 'structure.manage' },
    { group: 'Scolarité', to: '/admin/bulletins', label: 'Bulletins', icon: <FileBadge className={ic} />, perm: 'grades.validate' },
    { group: 'Scolarité', to: '/admin/presences', label: 'Présences', icon: <ClipboardCheck className={ic} />, perm: 'attendance.write' },
    { group: 'Scolarité', to: '/admin/calendrier', label: 'Calendrier', icon: <CalendarCheck className={ic} /> },
    { group: 'Finances', to: '/admin/finances', label: 'Finances', icon: <Wallet className={ic} />, perm: 'finance.read', tab: true },
    { group: 'Finances', to: '/admin/factures', label: 'Factures', icon: <Receipt className={ic} />, perm: 'finance.read' },
    { group: 'Finances', to: '/admin/remises', label: 'Remises', icon: <Coins className={ic} />, perm: 'finance.read' },
    { group: 'Finances', to: '/admin/moratoires', label: 'Moratoires', icon: <CalendarDays className={ic} />, perm: 'finance.read' },
    { group: 'Finances', to: '/admin/caisse', label: 'Caisse', icon: <Banknote className={ic} />, perm: 'finance.read' },
    { group: 'Finances', to: '/admin/frais', label: 'Barème des frais', icon: <Coins className={ic} />, perm: 'finance.read' },
    { group: 'Communication', to: '/admin/actualites', label: 'Actualités', icon: <Newspaper className={ic} />, perm: 'content.manage' },
    { group: 'Communication', to: '/admin/bibliotheque', label: 'Bibliothèque', icon: <BookOpen className={ic} />, perm: 'content.manage' },
    { group: 'Communication', to: '/admin/galerie', label: 'Galerie', icon: <Images className={ic} />, perm: 'content.manage' },
    { group: 'Communication', to: '/admin/messages', label: 'Messages', icon: <Mail className={ic} />, perm: 'messages.send', tab: true },
    { group: 'Communication', to: '/admin/notifications', label: 'Notifications', icon: <Bell className={ic} />, tab: true },
    { group: 'Administration', to: '/admin/rapports', label: 'Rapports', icon: <FileText className={ic} />, perm: 'reports.read' },
    { group: 'Administration', to: '/admin/parametres', label: 'Paramètres', icon: <ShieldCheck className={ic} /> },
    { group: 'Administration', to: '/admin/etablissements', label: 'Établissements', icon: <School className={ic} /> },
    { group: 'Administration', to: '/admin/utilisateurs', label: 'Utilisateurs', icon: <Users className={ic} />, perm: 'users.manage' },
    { group: 'Administration', to: '/admin/audit', label: "Journal d'audit", icon: <ScrollText className={ic} />, perm: 'audit.read' },
  ]} />
);
export const TeacherLayout = () => (
  <Shell title="Espace enseignant" items={[
    { to: '/enseignant', label: 'Mes classes', icon: <GraduationCap className={ic} />, end: true, tab: true },
    { to: '/enseignant/calendrier', label: 'Calendrier', icon: <CalendarCheck className={ic} />, tab: true },
    { to: '/enseignant/messages', label: 'Messages', icon: <Mail className={ic} />, tab: true },
    { to: '/enseignant/notifications', label: 'Notifications', icon: <Bell className={ic} />, tab: true },
  ]} />
);
export const ParentLayout = () => (
  <Shell title="Espace parent" items={[
    { to: '/parent', label: 'Accueil', icon: <Home className={ic} />, end: true, tab: true },
    { to: '/parent/enfants', label: 'Mes enfants', icon: <Baby className={ic} />, tab: true },
    { to: '/parent/inscriptions', label: 'Inscriptions', icon: <FileText className={ic} /> },
    { to: '/parent/messages', label: 'Messages', icon: <Mail className={ic} />, tab: true },
    { to: '/parent/bibliotheque', label: 'Bibliothèque', icon: <BookOpen className={ic} />, tab: true },
    { to: '/parent/calendrier', label: 'Calendrier', icon: <CalendarCheck className={ic} /> },
    { to: '/parent/notifications', label: 'Notifications', icon: <Bell className={ic} /> },
  ]} />
);
export { ShieldCheck };
