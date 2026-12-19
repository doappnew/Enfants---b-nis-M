import { Fragment, StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import './index.css';
import { AuthProvider, SPACE_HOME, useAuth } from './lib/auth';
import { SchoolProvider } from './lib/school';
import { AdminLayout, ParentLayout, PublicLayout, TeacherLayout } from './components/Layouts';
import { Spinner, Alert } from './components/ui';
import { Logo } from './components/Logo';
import Home from './pages/Home';
import School from './pages/public/School';
import { LevelDetail, LevelsIndex } from './pages/public/Levels';
import Admission from './pages/public/Admission';
import Life from './pages/public/Life';
import Contact from './pages/public/Contact';
import Shop from './pages/public/Shop';
import { ParentLibrary } from './pages/parent/Shop';
import { Discounts, GradesOverview, Moratoriums, Parents, ReportsHub, SettingsHub, Teachers } from './pages/admin/Directory';
import { LibraryAdmin } from './pages/admin/Shop';
import { CompleteProfile, Login, Privacy, Terms } from './pages/Auth';
import { ApplicationDetail, Applications, Children, NewApplication, ParentHome } from './pages/parent/Parent';
import { AdminApplications, Audit, Classes, Dashboard, News, Notifications, Schools, Students, UsersPage, Years } from './pages/admin/Admin';
import { TeacherCalendar, TeacherClass, TeacherHome } from './pages/teacher/Teacher';
import { FinanceCash, FinanceDashboard, FinanceFees, FinanceInvoice, FinanceInvoices } from './pages/admin/Finance';
import { AttendanceAdmin, CalendarAdmin, Periods, Reports, Subjects } from './pages/admin/Pedagogy';
import { loadConfig } from './lib/pi';
import { Messages } from './pages/Messages';
import { Network } from './pages/admin/Admin';
import { Broadcast, Gallery } from './pages/admin/Content';
import { CalendarPanel } from './components/Pedago';
import { PageTitle } from './components/ui';
import { t, useLang } from './i18n';
import { LangSwitch } from './components/LangSwitch';

/** Remonte en haut à chaque changement de page et gère les ancres (#paiement, #galerie…). */
function ScrollManager() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) { const el = document.getElementById(hash.slice(1)); if (el) { el.scrollIntoView({ behavior: 'smooth' }); return; } }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

function Guard({ space, children }: { space: 'parent' | 'teacher' | 'admin'; children: React.ReactNode }) {
  const { me, loading, space: mine } = useAuth(); const loc = useLocation();
  if (loading) return <Spinner />;
  if (!me || !mine) return <Navigate to="/connexion" state={{ from: loc.pathname }} replace />;
  if (mine !== space) return <Navigate to={SPACE_HOME[mine]} replace />;
  if (me.user.needsProfile) return <CompleteProfile />;
  return <>{children}</>;
}
/** Redirige vers la première page autorisée de l'administration (ex. un comptable n'a pas « Inscriptions »). */
function Perm({ perm, children }: { perm: string; children: React.ReactNode }) {
  const { can } = useAuth();
  return can(perm) ? <>{children}</> : <div className="p-4"><Alert>{t('err.forbidden')}</Alert></div>;
}
/** Sans connexion Pi, aucune page de l'application n'est accessible : on revient à la page de bienvenue. */
function Gate({ children }: { children: React.ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to="/connexion" replace />;
  return <>{children}</>;
}
/** Pages légales : seules pages lisibles sans connexion (exigées par le Developer Portal), sans menu de l'application. */
function LegalLayout() {
  return (
    <div className="min-h-screen bg-white">
      <div className="border-b border-slate-200 bg-white px-4 py-3"><span className="mx-auto flex max-w-3xl items-center justify-between"><Logo compact /><Link to="/connexion" className="text-sm font-semibold text-navy-800 underline">{t('legal.back')}</Link><LangSwitch /></span></div>
      <Outlet />
    </div>
  );
}
/** Quand la langue change, les pages sont recréées pour afficher les nouveaux textes. */
function Localized({ children }: { children: React.ReactNode }) {
  const lang = useLang();
  return <Fragment key={lang}>{children}</Fragment>;
}
const P = (perm: string, el: React.ReactNode) => <Perm perm={perm}>{el}</Perm>;

function AdminIndex() {
  const { can } = useAuth();
  return can('students.read') ? <Dashboard /> : <Navigate to={can('parents.read') ? '/admin/parents' : '/admin/notifications'} replace />;
}

const mount = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ScrollManager />
        <Localized><Routes>
          <Route path="connexion" element={<Login />} />
          <Route element={<LegalLayout />}>
            <Route path="confidentialite" element={<Privacy />} />
            <Route path="conditions" element={<Terms />} />
          </Route>
          <Route element={<Gate><PublicLayout /></Gate>}>
            <Route index element={<Home />} />
            <Route path="ecole" element={<School />} />
            <Route path="enseignements" element={<LevelsIndex />} />
            <Route path="enseignements/:slug" element={<LevelDetail />} />
            <Route path="admission" element={<Admission />} />
            <Route path="vie-scolaire" element={<Life />} />
            <Route path="bibliotheque" element={<Shop />} />
            <Route path="contact" element={<Contact />} />
            <Route path="inscription" element={<Navigate to="/connexion" replace />} />
            <Route path="mot-de-passe-oublie" element={<Navigate to="/connexion" replace />} />
            <Route path="reinitialiser" element={<Navigate to="/connexion" replace />} />
          </Route>
          <Route path="parent" element={<Guard space="parent"><ParentLayout /></Guard>}>
            <Route index element={<ParentHome />} />
            <Route path="enfants" element={<Children />} />
            <Route path="inscriptions" element={<Applications />} />
            <Route path="inscriptions/nouvelle" element={<NewApplication />} />
            <Route path="inscriptions/:id" element={<ApplicationDetail />} />
            <Route path="bibliotheque" element={<ParentLibrary />} />
            <Route path="calendrier" element={<><PageTitle title="Calendrier scolaire" /><CalendarPanel /></>} />
            <Route path="messages" element={<Messages />} />
            <Route path="notifications" element={<Notifications />} />
          </Route>
          <Route path="enseignant" element={<Guard space="teacher"><TeacherLayout /></Guard>}>
            <Route index element={<TeacherHome />} />
            <Route path="classe/:classId" element={<TeacherClass />} />
            <Route path="calendrier" element={<TeacherCalendar />} />
            <Route path="messages" element={<Messages />} />
            <Route path="notifications" element={<Notifications />} />
          </Route>
          <Route path="admin" element={<Guard space="admin"><SchoolProvider><AdminLayout /></SchoolProvider></Guard>}>
            <Route index element={<AdminIndex />} />
            <Route path="inscriptions" element={P('applications.review', <AdminApplications />)} />
            <Route path="eleves" element={P('students.read', <Students />)} />
            <Route path="classes" element={P('structure.manage', <Classes />)} />
            <Route path="annees" element={P('structure.manage', <Years />)} />
            <Route path="matieres" element={P('structure.manage', <Subjects />)} />
            <Route path="periodes" element={P('structure.manage', <Periods />)} />
            <Route path="bulletins" element={P('grades.validate', <Reports />)} />
            <Route path="presences" element={P('attendance.write', <AttendanceAdmin />)} />
            <Route path="calendrier" element={<CalendarAdmin />} />
            <Route path="finances" element={P('finance.read', <FinanceDashboard />)} />
            <Route path="factures" element={P('finance.read', <FinanceInvoices />)} />
            <Route path="factures/:id" element={P('finance.read', <FinanceInvoice />)} />
            <Route path="caisse" element={P('finance.read', <FinanceCash />)} />
            <Route path="frais" element={P('finance.read', <FinanceFees />)} />
            <Route path="etablissements" element={<Schools />} />
            <Route path="utilisateurs" element={P('users.manage', <UsersPage />)} />
            <Route path="actualites" element={P('content.manage', <><News /><Broadcast /></>)} />
            <Route path="parents" element={P('parents.read', <Parents />)} />
            <Route path="enseignants" element={P('teachers.manage', <Teachers />)} />
            <Route path="remises" element={P('finance.read', <Discounts />)} />
            <Route path="moratoires" element={P('finance.read', <Moratoriums />)} />
            <Route path="notes" element={P('grades.validate', <GradesOverview />)} />
            <Route path="rapports" element={P('reports.read', <ReportsHub />)} />
            <Route path="parametres" element={<SettingsHub />} />
            <Route path="reseau" element={P('students.read', <Network />)} />
            <Route path="bibliotheque" element={P('content.manage', <LibraryAdmin />)} />
            <Route path="galerie" element={P('content.manage', <Gallery />)} />
            <Route path="messages" element={P('messages.send', <Messages />)} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="audit" element={P('audit.read', <Audit />)} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes></Localized>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);

// Les montants dépendent de l'unité (FCFA / Pi) : on la charge avant le premier affichage ; en cas d'échec on affiche quand même.
loadConfig().catch(() => undefined).finally(mount);
