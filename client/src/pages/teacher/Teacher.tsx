import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BookOpen, CalendarCheck, FileBadge, Users } from 'lucide-react';
import { AttendancePanel, CalendarPanel, GradesPanel, ReportsPanel, StudentsPanel, useMyClasses, type MyClass } from '../../components/Pedago';
import { Card, Empty, Loadable, PageTitle } from '../../components/ui';
import { useAuth } from '../../lib/auth';

export function TeacherHome() {
  const { me } = useAuth(); const cl = useMyClasses();
  return (
    <>
      <PageTitle title={`Bonjour ${me?.user.firstName}`} sub="Vos classes de l'année en cours." />
      <Loadable loading={cl.loading} error={cl.error} retry={cl.reload}>
        {!cl.data?.classes.length ? <Empty>Aucune classe ne vous est encore affectée. Contactez l'administration.</Empty> : (
          <div className="grid gap-4 md:grid-cols-2">{cl.data.classes.map((c) => (
            <Link key={c.classId} to={`/enseignant/classe/${c.classId}`} className="block"><Card className="rise transition hover:ring-navy-200">
              <div className="flex items-start justify-between gap-2"><div><h2 className="text-xl font-extrabold text-navy-800">{c.className}</h2><p className="text-sm text-slate-600">{c.levelName} · {c.year}</p></div>
                {c.isMain && <span className="rounded-full bg-gold-100 px-3 py-1 text-xs font-bold text-navy-800">Professeur principal</span>}</div>
              <p className="mt-3 text-sm text-slate-700">{c.subjects.length ? c.subjects.map((s) => s.name).join(' · ') : 'Aucune matière affectée'}</p></Card></Link>))}</div>)}
      </Loadable>
    </>
  );
}

const TABS = [['notes', 'Notes', BookOpen], ['presences', 'Présences', CalendarCheck], ['eleves', 'Élèves', Users], ['bulletins', 'Bulletins', FileBadge]] as const;
export function TeacherClass() {
  const { classId } = useParams(); const cl = useMyClasses(); const [tab, setTab] = useState<(typeof TABS)[number][0]>('notes');
  const c: MyClass | undefined = cl.data?.classes.find((x) => x.classId === classId);
  return (
    <>
      <Link to="/enseignant" className="mb-3 inline-block text-sm text-navy-700 underline">← Mes classes</Link>
      <Loadable loading={cl.loading} error={cl.error} retry={cl.reload}>
        {!c ? <Empty>Classe introuvable.</Empty> : <>
          <PageTitle title={c.className} sub={`${c.levelName} · ${c.year}`} />
          <div className="mb-5 flex gap-2 overflow-x-auto pb-1" role="tablist">{TABS.filter(([k]) => k !== 'bulletins' || c.isMain).map(([k, l, I]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 font-semibold ring-1 ${tab === k ? 'bg-navy-800 text-white ring-navy-800' : 'bg-white text-navy-800 ring-slate-300'}`}><I className="h-4 w-4" />{l}</button>))}</div>
          {tab === 'notes' && <GradesPanel cls={c} />}
          {tab === 'presences' && <AttendancePanel classId={c.classId} />}
          {tab === 'eleves' && <StudentsPanel classId={c.classId} />}
          {tab === 'bulletins' && <ReportsPanel cls={c} canValidate={false} />}
        </>}
      </Loadable>
    </>
  );
}
export const TeacherCalendar = () => { const { me } = useAuth(); return <><PageTitle title="Calendrier scolaire" /><CalendarPanel schoolId={me?.user.schoolId ?? undefined} /></>; };
