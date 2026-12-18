import { useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api, errMsg, fmtDate } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../lib/auth';
import { SchoolSelect, useSchool } from '../../lib/school';
import { Alert, Button, Card, Empty, Field, Input, Loadable, PageTitle, Select } from '../../components/ui';
import { AttendancePanel, CalendarPanel, ClassPicker, ReportsPanel } from '../../components/Pedago';
import { t } from '../../i18n';

const Table = ({ head, children }: { head: string[]; children: React.ReactNode }) => (
  <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"><table className="w-full min-w-[520px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{head.map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{children}</tbody></table></div>
);
const Td = ({ children, className = '' }: { children?: React.ReactNode; className?: string }) => <td className={`px-4 py-3 ${className}`}>{children}</td>;

/* ───────── Matières, enseignants, coefficients ───────── */
export function Subjects() {
  const { schoolId } = useSchool();
  const subs = useAsync(() => api<{ subjects: { id: string; name: string }[] }>(`/pedagogy/subjects?schoolId=${schoolId}`), [schoolId]);
  const teachers = useAsync(() => api<{ teachers: { id: string; firstName: string; lastName: string; active: boolean }[] }>(`/pedagogy/teachers?schoolId=${schoolId}`), [schoolId]);
  const classes = useAsync(() => api<{ classes: { id: string; name: string; mainTeacherId: string | null }[] }>(`/structure/classes?schoolId=${schoolId}`), [schoolId]);
  const [classId, setClassId] = useState(''); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const cur = classes.data?.classes.find((c) => c.id === classId) ?? classes.data?.classes[0];
  const items = useAsync(() => (cur ? api<{ items: { id: string; subjectId: string; name: string; coefficient: number; teacherId: string | null }[] }>(`/pedagogy/classes/${cur.id}/subjects`) : Promise.resolve({ items: [] })), [cur?.id]);
  const addSubject = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setErr(''); const form = e.currentTarget; try { await api('/pedagogy/subjects', { body: { schoolId, name: new FormData(form).get('name') } }); form.reset(); subs.reload(); } catch (x) { setErr(errMsg(x)); } };
  const assign = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setErr(''); setMsg(''); const f = new FormData(e.currentTarget); try { await api(`/pedagogy/classes/${cur!.id}/subjects`, { method: 'PUT', body: { subjectId: f.get('subjectId'), teacherId: f.get('teacherId') || null, coefficient: Number(String(f.get('coef')).replace(',', '.')) } }); items.reload(); setMsg('Affectation enregistrée.'); } catch (x) { setErr(errMsg(x)); } };
  const remove = async (id: string) => { setErr(''); try { await api(`/pedagogy/class-subjects/${id}`, { method: 'DELETE' }); items.reload(); } catch (x) { setErr(errMsg(x)); } };
  const setMain = async (teacherId: string) => { setErr(''); try { await api(`/pedagogy/classes/${cur!.id}/main-teacher`, { method: 'PUT', body: { teacherId: teacherId || null } }); classes.reload(); setMsg('Professeur principal enregistré.'); } catch (x) { setErr(errMsg(x)); } };
  const tn = (id: string | null) => { const x = teachers.data?.teachers.find((tt) => tt.id === id); return x ? `${x.lastName} ${x.firstName}` : '—'; };
  return (
    <>
      <PageTitle title="Matières et enseignants" sub="Les enseignants sont créés dans « Utilisateurs » (rôle Enseignant)." action={<SchoolSelect />} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}{msg && <div className="mb-4"><Alert kind="success">{msg}</Alert></div>}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card><h2 className="mb-3 font-bold text-navy-800">Matières de l'établissement</h2>
          <form onSubmit={addSubject} className="mb-3 flex gap-2"><Input name="name" required placeholder="ex. Mathématiques" aria-label="Nouvelle matière" /><Button type="submit"><Plus className="h-4 w-4" /></Button></form>
          <Loadable loading={subs.loading} error={subs.error} retry={subs.reload}>{subs.data?.subjects.length ? <ul className="space-y-1">{subs.data.subjects.map((s) => <li key={s.id} className="rounded-lg bg-slate-50 px-3 py-2">{s.name}</li>)}</ul> : <Empty />}</Loadable></Card>
        <div className="space-y-5 lg:col-span-2">
          <Loadable loading={classes.loading} error={classes.error} retry={classes.reload}>{!cur ? <Empty>Créez d'abord une classe.</Empty> : <>
            <div className="grid gap-3 sm:grid-cols-2"><Field label="Classe"><Select value={cur.id} onChange={(e) => setClassId(e.target.value)}>{classes.data!.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <Field label="Professeur principal"><Select value={cur.mainTeacherId ?? ''} onChange={(e) => setMain(e.target.value)}><option value="">Aucun</option>{teachers.data?.teachers.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.lastName} {x.firstName}</option>)}</Select></Field></div>
            <Card><h3 className="mb-3 font-bold text-navy-800">Affecter une matière à la classe</h3>
              <form onSubmit={assign} className="grid gap-3 sm:grid-cols-4 sm:items-end"><Field label="Matière"><Select name="subjectId" required defaultValue=""><option value="" disabled>Choisir…</option>{subs.data?.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
                <Field label="Enseignant"><Select name="teacherId" defaultValue=""><option value="">À définir</option>{teachers.data?.teachers.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.lastName} {x.firstName}</option>)}</Select></Field>
                <Field label="Coefficient"><Input name="coef" type="number" min={0.25} step={0.25} defaultValue={1} required /></Field><Button type="submit">Enregistrer</Button></form>
              <p className="mt-2 text-xs text-slate-500">Réenregistrer une matière déjà affectée met à jour son enseignant et son coefficient.</p></Card>
            <Loadable loading={items.loading} error={items.error} retry={items.reload}>{!items.data?.items.length ? <Empty>Aucune matière affectée à cette classe.</Empty> :
              <Table head={['Matière', 'Coefficient', 'Enseignant', '']}>{items.data.items.map((i) => <tr key={i.id}><Td className="font-semibold">{i.name}</Td><Td>{i.coefficient}</Td><Td>{tn(i.teacherId)}</Td><Td><button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => remove(i.id)} aria-label="Retirer"><Trash2 className="h-4 w-4" /></button></Td></tr>)}</Table>}</Loadable></>}</Loadable>
        </div>
      </div>
    </>
  );
}

/* ───────── Périodes et règles de calcul ───────── */
const KIND_LABEL: Record<string, string> = { INTERROGATION: 'Interrogation', DEVOIR: 'Devoir', COMPOSITION: 'Composition', EXAMEN: 'Examen' };
export function Periods() {
  const { schoolId } = useSchool();
  const yrs = useAsync(() => api<{ schoolYears: { id: string; label: string; current: boolean }[] }>(`/structure/school-years?schoolId=${schoolId}`), [schoolId]);
  const [yearId, setYearId] = useState(''); const year = yearId || yrs.data?.schoolYears.find((y) => y.current)?.id || yrs.data?.schoolYears[0]?.id || '';
  const per = useAsync(() => (year ? api<{ periods: { id: string; code: string; label: string; startDate: string; endDate: string }[] }>(`/pedagogy/periods?schoolYearId=${year}`) : Promise.resolve({ periods: [] })), [year]);
  const rules = useAsync(() => api<{ rules: { id: string; name: string; levelId: string | null; order: string | null; config: { scale: number; passMark: number } }[]; builtIn: { scale: number; passMark: number; decimals: number; rankEnabled: boolean; kindWeights: Record<string, number>; appreciations: { min: number; label: string }[] } }>(`/pedagogy/grading-rules?schoolId=${schoolId}`), [schoolId]);
  const lv = useAsync(() => api<{ levels: { id: string; name: string }[] }>(`/structure/levels?schoolId=${schoolId}`), [schoolId]);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const addP = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setErr(''); const form = e.currentTarget; const f = new FormData(form); try { await api('/pedagogy/periods', { body: { schoolYearId: year, code: f.get('code'), label: f.get('label'), startDate: f.get('start'), endDate: f.get('end'), position: (per.data?.periods.length ?? 0) + 1 } }); form.reset(); per.reload(); } catch (x) { setErr(errMsg(x)); } };
  const delP = async (id: string) => { setErr(''); try { await api(`/pedagogy/periods/${id}`, { method: 'DELETE' }); per.reload(); } catch (x) { setErr(errMsg(x)); } };
  const saveRule = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setMsg(''); const f = new FormData(e.currentTarget); const b = rules.data!.builtIn; const num = (k: string) => Number(String(f.get(k)).replace(',', '.'));
    const scope = String(f.get('scope')); const appr = String(f.get('appr')).split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [m, ...r] = l.split(':'); return { min: Number(m.replace(',', '.')), label: r.join(':').trim() }; });
    if (appr.some((a) => Number.isNaN(a.min) || !a.label)) return setErr('Appréciations : une ligne par seuil, au format « 14: Très bien ».');
    try { await api('/pedagogy/grading-rules', { method: 'PUT', body: { schoolId, name: f.get('name'), levelId: scope.startsWith('L:') ? scope.slice(2) : null, order: scope.startsWith('O:') ? scope.slice(2) : null, config: { scale: num('scale'), passMark: num('pass'), decimals: b.decimals, rankEnabled: f.get('rank') === 'on', kindWeights: Object.fromEntries(Object.keys(KIND_LABEL).map((k) => [k, num(`w_${k}`)])), appreciations: appr } } }); setMsg('Règle enregistrée.'); rules.reload(); } catch (x) { setErr(errMsg(x)); }
  };
  const delR = async (id: string) => { try { await api(`/pedagogy/grading-rules/${id}`, { method: 'DELETE' }); rules.reload(); } catch (x) { setErr(errMsg(x)); } };
  const b = rules.data?.builtIn;
  const scopeLabel = (r: { levelId: string | null; order: string | null }) => r.levelId ? `Niveau : ${lv.data?.levels.find((l) => l.id === r.levelId)?.name ?? ''}` : r.order ? `Ordre : ${t(`order.${r.order}`)}` : 'Par défaut (établissement)';
  return (
    <>
      <PageTitle title="Périodes et règles de calcul" action={<SchoolSelect />} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}{msg && <div className="mb-4"><Alert kind="success">{msg}</Alert></div>}
      <Loadable loading={yrs.loading} error={yrs.error} retry={yrs.reload}>{!yrs.data?.schoolYears.length ? <Alert kind="info">Créez d'abord une année scolaire.</Alert> : <div className="space-y-6">
        <section><h2 className="mb-3 text-xl font-bold text-navy-800">Périodes scolaires</h2>
          <div className="mb-3 max-w-xs"><Select aria-label="Année" value={year} onChange={(e) => setYearId(e.target.value)}>{yrs.data.schoolYears.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</Select></div>
          <Card className="mb-3"><form onSubmit={addP} className="grid gap-3 sm:grid-cols-5 sm:items-end"><Field label="Code" hint="T1, T2, S1…"><Input name="code" required maxLength={20} /></Field><Field label="Libellé"><Input name="label" required placeholder="1er trimestre" /></Field><Field label="Début"><Input name="start" type="date" required /></Field><Field label="Fin"><Input name="end" type="date" required /></Field><Button type="submit"><Plus className="h-4 w-4" />Ajouter</Button></form></Card>
          <Loadable loading={per.loading} error={per.error} retry={per.reload}>{!per.data?.periods.length ? <Empty>Aucune période configurée.</Empty> : <Table head={['Code', 'Libellé', 'Du', 'Au', '']}>{per.data.periods.map((p) => <tr key={p.id}><Td className="font-mono">{p.code}</Td><Td className="font-semibold">{p.label}</Td><Td>{fmtDate(p.startDate)}</Td><Td>{fmtDate(p.endDate)}</Td><Td><button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => delP(p.id)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button></Td></tr>)}</Table>}</Loadable></section>
        <section><h2 className="mb-1 text-xl font-bold text-navy-800">Règles de calcul des moyennes</h2>
          <p className="mb-3 text-slate-600">Une règle peut s'appliquer à un niveau, à un ordre d'enseignement ou à tout l'établissement (priorité : niveau, puis ordre, puis défaut). Sans règle, le barème par défaut est /{b?.scale}, passage à {b?.passMark}.</p>
          {!!rules.data?.rules.length && <div className="mb-4"><Table head={['Portée', 'Nom', 'Barème', 'Passage', '']}>{rules.data.rules.map((r) => <tr key={r.id}><Td>{scopeLabel(r)}</Td><Td className="font-semibold">{r.name}</Td><Td>/{r.config.scale}</Td><Td>{r.config.passMark}</Td><Td><button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => delR(r.id)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button></Td></tr>)}</Table></div>}
          {b && <Card><h3 className="mb-3 font-bold text-navy-800">Créer ou modifier une règle</h3><form onSubmit={saveRule} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-4"><Field label="S'applique à"><Select name="scope" defaultValue=""><option value="">Tout l'établissement</option>{['MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL'].map((o) => <option key={o} value={`O:${o}`}>Ordre : {t(`order.${o}`)}</option>)}{lv.data?.levels.map((l) => <option key={l.id} value={`L:${l.id}`}>Niveau : {l.name}</option>)}</Select></Field>
              <Field label="Nom"><Input name="name" required defaultValue="Règle standard" /></Field><Field label="Barème (moyenne sur…)"><Input name="scale" type="number" min={1} defaultValue={b.scale} required /></Field><Field label="Moyenne de passage"><Input name="pass" type="number" step="0.5" min={0} defaultValue={b.passMark} required /></Field></div>
            <div><p className="mb-1.5 text-sm font-semibold text-slate-700">Poids de chaque type d'évaluation</p><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{Object.entries(KIND_LABEL).map(([k, l]) => <Field key={k} label={l}><Input name={`w_${k}`} type="number" step="0.5" min={0} defaultValue={b.kindWeights[k] ?? 1} required /></Field>)}</div></div>
            <Field label="Appréciations (une par ligne, « moyenne minimale: libellé »)"><textarea name="appr" rows={6} className="w-full rounded-xl border border-slate-300 px-4 py-3" defaultValue={b.appreciations.map((a) => `${a.min}: ${a.label}`).join('\n')} /></Field>
            <label className="flex items-center gap-2"><input type="checkbox" name="rank" defaultChecked className="h-5 w-5" />Afficher le rang sur le bulletin</label><Button type="submit">{t('common.save')}</Button></form></Card>}</section>
      </div>}</Loadable>
    </>
  );
}

export const Reports = () => { const { can } = useAuth(); return <><PageTitle title="Bulletins" sub="Calcul, validation, publication et réouverture." /><ClassPicker>{(c) => <ReportsPanel cls={c} canValidate={can('grades.validate')} />}</ClassPicker></>; };
export const AttendanceAdmin = () => <><PageTitle title="Présences" /><ClassPicker>{(c) => <AttendancePanel classId={c.classId} />}</ClassPicker></>;
export function CalendarAdmin() { const { schoolId } = useSchool(); const { can } = useAuth(); return <><PageTitle title="Calendrier scolaire" action={<SchoolSelect />} /><CalendarPanel schoolId={schoolId} canManage={can('calendar.manage')} /></>; }
