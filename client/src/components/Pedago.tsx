import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, Lock, Plus, Save, Trash2 } from 'lucide-react';
import { api, errMsg, fmtDate } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { Alert, Badge, Button, Card, Empty, Field, Input, Loadable, Select, Textarea } from './ui';
import { t } from '../i18n';

export interface MyClass { classId: string; yearId: string; schoolId: string; className: string; levelName: string; year: string; isMain: boolean; subjects: { classSubjectId: string; name: string; coefficient: number; mine: boolean }[] }
export const useMyClasses = () => useAsync(() => api<{ classes: MyClass[] }>('/teaching/my-classes'));
interface Period { id: string; code: string; label: string }
export const usePeriods = (yearId?: string) => useAsync(() => (yearId ? api<{ periods: Period[] }>(`/pedagogy/periods?schoolYearId=${yearId}`) : Promise.resolve({ periods: [] as Period[] })), [yearId]);

const today = () => new Date().toISOString().slice(0, 10);
const Table = ({ head, children }: { head: string[]; children: React.ReactNode }) => (
  <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"><table className="w-full min-w-[480px] text-left text-sm">
    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{head.map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{children}</tbody></table></div>
);

/** Choix de la classe (pour l'administration, qui peut intervenir sur toutes les classes de l'établissement). */
export function ClassPicker({ children }: { children: (c: MyClass) => React.ReactNode }) {
  const cl = useMyClasses(); const [id, setId] = useState('');
  const list = cl.data?.classes ?? []; const cur = list.find((c) => c.classId === id) ?? list[0];
  return (
    <Loadable loading={cl.loading} error={cl.error} retry={cl.reload}>
      {!list.length ? <Empty>Aucune classe disponible. Créez des classes pour l'année en cours.</Empty> : <div className="space-y-5">
        <div className="max-w-sm"><Select aria-label="Classe" value={cur?.classId} onChange={(e) => setId(e.target.value)}>{list.map((c) => <option key={c.classId} value={c.classId}>{c.className} — {c.levelName} ({c.year})</option>)}</Select></div>
        {cur && <div key={cur.classId}>{children(cur)}</div>}
      </div>}
    </Loadable>
  );
}

/* ───────── Saisie des notes ───────── */
interface Assessment { id: string; title: string; kind: string; period: string; maxScore: number; weight: number; date: string | null }
const KINDS: Record<string, string> = { INTERROGATION: 'Interrogation', DEVOIR: 'Devoir', COMPOSITION: 'Composition', EXAMEN: 'Examen' };

export function GradesPanel({ cls }: { cls: MyClass }) {
  const [csId, setCsId] = useState(cls.subjects[0]?.classSubjectId ?? '');
  const periods = usePeriods(cls.yearId);
  const [period, setPeriod] = useState('');
  const per = period || periods.data?.periods[0]?.code || '';
  const asm = useAsync(() => (csId && per ? api<{ assessments: Assessment[] }>(`/teaching/assessments?classSubjectId=${csId}&period=${per}`) : Promise.resolve({ assessments: [] as Assessment[] })), [csId, per]);
  const [open, setOpen] = useState<string | null>(null); const [err, setErr] = useState('');
  if (!cls.subjects.length) return <Empty>Vous n'avez aucune matière affectée dans cette classe.</Empty>;
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); const form = e.currentTarget; const f = new FormData(form);
    try { const r = await api<{ assessment: { id: string } }>('/teaching/assessments', { body: { classSubjectId: csId, period: per, title: f.get('title'), kind: f.get('kind'), maxScore: Number(f.get('max')), weight: Number(f.get('weight')), date: f.get('date') || undefined } }); form.reset(); asm.reload(); setOpen(r.assessment.id); }
    catch (x) { setErr(errMsg(x)); }
  };
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Matière"><Select value={csId} onChange={(e) => { setCsId(e.target.value); setOpen(null); }}>{cls.subjects.map((s) => <option key={s.classSubjectId} value={s.classSubjectId}>{s.name} (coef. {s.coefficient})</option>)}</Select></Field>
        <Field label="Période"><Select value={per} onChange={(e) => { setPeriod(e.target.value); setOpen(null); }}>{periods.data?.periods.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</Select></Field>
      </div>
      {!periods.data?.periods.length && !periods.loading && <Alert kind="info">Aucune période configurée pour cette année : demandez à l'administration d'en créer.</Alert>}
      {err && <Alert>{err}</Alert>}
      {per && <Card><h3 className="mb-3 font-bold text-navy-800">Nouvelle évaluation</h3>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-6 sm:items-end">
          <div className="sm:col-span-2"><Field label="Intitulé"><Input name="title" required placeholder="Devoir n°1" /></Field></div>
          <Field label="Type"><Select name="kind" defaultValue="DEVOIR">{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Sur"><Input name="max" type="number" min={1} defaultValue={20} required /></Field>
          <Field label="Poids"><Input name="weight" type="number" min={0.1} step={0.1} defaultValue={1} required /></Field>
          <Button type="submit"><Plus className="h-4 w-4" />Créer</Button></form></Card>}
      <Loadable loading={asm.loading} error={asm.error} retry={asm.reload}>
        {!asm.data?.assessments.length ? <Empty>Aucune évaluation pour cette période.</Empty> : <div className="space-y-3">
          {asm.data.assessments.map((a) => <div key={a.id}>
            <button onClick={() => setOpen(open === a.id ? null : a.id)} className="flex w-full items-center justify-between gap-2 rounded-xl bg-white p-4 text-left ring-1 ring-slate-200 hover:bg-slate-50" aria-expanded={open === a.id}>
              <span><b className="text-navy-800">{a.title}</b> <span className="text-sm text-slate-500">· {KINDS[a.kind]} · sur {a.maxScore} · poids {a.weight}</span></span><span className="text-sm font-semibold text-navy-700">{open === a.id ? 'Fermer' : 'Saisir les notes'}</span></button>
            {open === a.id && <GradeSheet id={a.id} onDeleted={() => { setOpen(null); asm.reload(); }} />}
          </div>)}
        </div>}
      </Loadable>
    </div>
  );
}

function GradeSheet({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const g = useAsync(() => api<{ assessment: Assessment; locked: boolean; grades: { enrollmentId: string; firstName: string; lastName: string; score: number | null; comment: string | null }[] }>(`/teaching/assessments/${id}/grades`), [id]);
  const [vals, setVals] = useState<Record<string, string>>({}); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (g.data) setVals(Object.fromEntries(g.data.grades.map((r) => [r.enrollmentId, r.score === null ? '' : String(r.score)]))); }, [g.data]);
  const max = g.data?.assessment.maxScore ?? 20;
  const save = async () => {
    setErr(''); setMsg('');
    const grades = Object.entries(vals).map(([enrollmentId, v]) => ({ enrollmentId, score: v.trim() === '' ? null : Number(v.replace(',', '.')) }));
    if (grades.some((x) => x.score !== null && (Number.isNaN(x.score) || x.score < 0 || x.score > max))) return setErr(`Chaque note doit être comprise entre 0 et ${max}.`);
    setBusy(true); try { await api(`/teaching/assessments/${id}/grades`, { method: 'PUT', body: { grades } }); setMsg('Notes enregistrées.'); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  const del = async () => { if (!confirm('Supprimer cette évaluation et ses notes ?')) return; try { await api(`/teaching/assessments/${id}`, { method: 'DELETE' }); onDeleted(); } catch (x) { setErr(errMsg(x)); } };
  return (
    <Card className="mt-2 !p-4"><Loadable loading={g.loading} error={g.error} retry={g.reload}>{g.data && <>
      {g.data.locked && <div className="mb-3"><Alert kind="info"><Lock className="mr-1 inline h-4 w-4" />Bulletins validés : les notes de cette période sont verrouillées.</Alert></div>}
      <div className="divide-y divide-slate-100">{g.data.grades.map((r) => (
        <label key={r.enrollmentId} className="flex items-center justify-between gap-3 py-2"><span className="font-medium">{r.lastName} {r.firstName}</span>
          <span className="flex items-center gap-2"><Input className="!w-24 text-right" inputMode="decimal" disabled={g.data!.locked} value={vals[r.enrollmentId] ?? ''} onChange={(e) => setVals({ ...vals, [r.enrollmentId]: e.target.value })} placeholder="abs." aria-label={`Note de ${r.firstName} ${r.lastName}`} /><span className="text-sm text-slate-500">/ {max}</span></span></label>))}</div>
      <p className="mt-2 text-xs text-slate-500">Laissez vide pour un élève absent à l'évaluation : sa note n'entre pas dans la moyenne.</p>
      {err && <div className="mt-3"><Alert>{err}</Alert></div>}{msg && <div className="mt-3"><Alert kind="success">{msg}</Alert></div>}
      {!g.data.locked && <div className="mt-4 flex gap-2"><Button busy={busy} onClick={save}><Save className="h-4 w-4" />Enregistrer</Button><Button variant="ghost" onClick={del}><Trash2 className="h-4 w-4" />Supprimer l'évaluation</Button></div>}</>}</Loadable></Card>
  );
}

/* ───────── Présences ───────── */
const ST: [string, string, string][] = [['PRESENT', 'Présent', 'bg-success-500 text-white'], ['ABSENT', 'Absent', 'bg-red-600 text-white'], ['RETARD', 'En retard', 'bg-amber-500 text-white'], ['ABSENCE_JUSTIFIEE', 'Justifiée', 'bg-navy-600 text-white']];
export function AttendancePanel({ classId }: { classId: string }) {
  const [date, setDate] = useState(today());
  const r = useAsync(() => api<{ records: { enrollmentId: string; firstName: string; lastName: string; status: string | null }[] }>(`/teaching/attendance?classId=${classId}&date=${date}`), [classId, date]);
  const [st, setSt] = useState<Record<string, string>>({}); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (r.data) setSt(Object.fromEntries(r.data.records.map((x) => [x.enrollmentId, x.status ?? 'PRESENT']))); setMsg(''); }, [r.data]);
  const save = async () => { setErr(''); setMsg(''); setBusy(true); try { const x = await api<{ notified: number }>('/teaching/attendance', { method: 'PUT', body: { classId, date, records: Object.entries(st).map(([enrollmentId, status]) => ({ enrollmentId, status })) } }); setMsg(`Présences enregistrées.${x.notified ? ` ${x.notified} parent(s) prévenu(s).` : ''}`); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const from = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const stats = useAsync(() => api<{ students: { enrollmentId: string; name: string; PRESENT: number; ABSENT: number; RETARD: number; ABSENCE_JUSTIFIEE: number }[]; attendanceRate: number | null }>(`/teaching/attendance/stats?classId=${classId}&from=${from}&to=${today()}`), [classId, msg]);
  return (
    <div className="space-y-6">
      <div className="max-w-xs"><Field label="Date"><Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></Field></div>
      <Loadable loading={r.loading} error={r.error} retry={r.reload}>
        {!r.data?.records.length ? <Empty>Aucun élève dans cette classe.</Empty> : <Card className="!p-4">
          <div className="divide-y divide-slate-100">{r.data.records.map((x) => (
            <div key={x.enrollmentId} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="font-medium">{x.lastName} {x.firstName}</span>
              <div className="flex gap-1" role="group" aria-label={`Présence de ${x.firstName}`}>{ST.map(([k, l, on]) => <button key={k} onClick={() => setSt({ ...st, [x.enrollmentId]: k })} aria-pressed={st[x.enrollmentId] === k} className={`min-h-[40px] rounded-lg px-3 text-xs font-semibold ring-1 ring-slate-300 ${st[x.enrollmentId] === k ? on + ' ring-0' : 'bg-white text-slate-700'}`}>{l}</button>)}</div></div>))}</div>
          {err && <div className="mt-3"><Alert>{err}</Alert></div>}{msg && <div className="mt-3"><Alert kind="success">{msg}</Alert></div>}
          <Button className="mt-4" busy={busy} onClick={save}><Save className="h-4 w-4" />Enregistrer les présences</Button></Card>}
      </Loadable>
      <div><h3 className="mb-2 font-bold text-navy-800">Statistiques — 30 derniers jours{stats.data?.attendanceRate != null && ` · taux de présence ${stats.data.attendanceRate} %`}</h3>
        {stats.data && !stats.data.students.length ? <Empty /> : stats.data && <Table head={['Élève', 'Présences', 'Absences', 'Retards', 'Justifiées']}>{stats.data.students.map((s) => <tr key={s.enrollmentId}><td className="px-4 py-2 font-medium">{s.name}</td><td className="px-4 py-2">{s.PRESENT}</td><td className="px-4 py-2">{s.ABSENT}</td><td className="px-4 py-2">{s.RETARD}</td><td className="px-4 py-2">{s.ABSENCE_JUSTIFIEE}</td></tr>)}</Table>}</div>
    </div>
  );
}

/* ───────── Élèves et observations ───────── */
export function StudentsPanel({ classId }: { classId: string }) {
  const r = useAsync(() => api<{ students: { enrollmentId: string; firstName: string; lastName: string; matricule: string | null }[] }>(`/teaching/classes/${classId}/roster`), [classId]);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <Loadable loading={r.loading} error={r.error} retry={r.reload}>
      {!r.data?.students.length ? <Empty>Aucun élève dans cette classe.</Empty> : <div className="space-y-2">{r.data.students.map((s) => <div key={s.enrollmentId}>
        <button onClick={() => setSel(sel === s.enrollmentId ? null : s.enrollmentId)} className="flex w-full items-center justify-between rounded-xl bg-white p-3 text-left ring-1 ring-slate-200 hover:bg-slate-50"><span><b>{s.lastName} {s.firstName}</b> <span className="text-xs text-slate-500">{s.matricule}</span></span><span className="text-sm font-semibold text-navy-700">Observations</span></button>
        {sel === s.enrollmentId && <Observations enrollmentId={s.enrollmentId} />}</div>)}</div>}
    </Loadable>
  );
}
function Observations({ enrollmentId }: { enrollmentId: string }) {
  const o = useAsync(() => api<{ observations: { id: string; text: string; visibleToParent: boolean; createdAt: string; author: string }[] }>(`/teaching/observations?enrollmentId=${enrollmentId}`), [enrollmentId]);
  const [err, setErr] = useState('');
  const add = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setErr(''); const form = e.currentTarget; const f = new FormData(form); try { await api('/teaching/observations', { body: { enrollmentId, text: f.get('text'), visibleToParent: f.get('visible') === 'on' } }); form.reset(); o.reload(); } catch (x) { setErr(errMsg(x)); } };
  return (
    <Card className="mt-2 !p-4 space-y-3">
      {o.data?.observations.map((x) => <div key={x.id} className="rounded-lg bg-slate-50 p-3 text-sm"><p>{x.text}</p><p className="mt-1 text-xs text-slate-500">{x.author} · {fmtDate(x.createdAt)} · {x.visibleToParent ? 'visible par le parent' : 'interne'}</p></div>)}
      <form onSubmit={add} className="space-y-2">{err && <Alert>{err}</Alert>}<Textarea name="text" required minLength={2} rows={2} placeholder="Nouvelle observation…" aria-label="Observation" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="visible" defaultChecked className="h-5 w-5" />Visible par le parent</label><Button type="submit" size="sm">Ajouter</Button></form>
    </Card>
  );
}

/* ───────── Bulletins ───────── */
const CARD: Record<string, string> = { NON_GENERE: 'Non généré', BROUILLON: 'Brouillon', VALIDE: 'Validé', PUBLIE: 'Publié' };
export function ReportsPanel({ cls, canValidate }: { cls: MyClass; canValidate: boolean }) {
  const periods = usePeriods(cls.yearId); const [period, setPeriod] = useState(''); const per = period || periods.data?.periods[0]?.code || '';
  const l = useAsync(() => (per ? api<{ cards: { id: string | null; enrollmentId: string; firstName: string; lastName: string; status: string; average: number | null; rank: number | null; councilDecision: string | null }[] }>(`/reports?classId=${cls.classId}&period=${per}`) : Promise.resolve({ cards: [] })), [cls.classId, per]);
  const [dec, setDec] = useState<Record<string, string>>({}); const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (l.data) setDec(Object.fromEntries(l.data.cards.filter((c) => c.id).map((c) => [c.id!, c.councilDecision ?? '']))); }, [l.data]);
  const status = useMemo(() => { const s = new Set(l.data?.cards.map((c) => c.status)); return s.size === 1 ? [...s][0] : s.size ? 'MIXTE' : ''; }, [l.data]);
  const act = async (path: string, body: object, ok: string) => { setErr(''); setMsg(''); setBusy(true); try { const r = await api<Record<string, number>>(path, { body: { classId: cls.classId, period: per, ...body } }); setMsg(typeof r.created === 'number' ? `${ok} (${r.created} créé(s), ${r.updated} mis à jour, ${r.skipped} ignoré(s)).` : ok); await l.reload(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); } };
  const saveDec = async (id: string) => { setErr(''); try { await api(`/reports/${id}`, { method: 'PATCH', body: { councilDecision: dec[id] ?? '' } }); setMsg('Décision enregistrée.'); l.reload(); } catch (x) { setErr(errMsg(x)); } };
  const editable = status === 'BROUILLON' || status === 'NON_GENERE' || status === 'MIXTE';
  return (
    <div className="space-y-4">
      <div className="max-w-xs"><Field label="Période"><Select value={per} onChange={(e) => setPeriod(e.target.value)}>{periods.data?.periods.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}</Select></Field></div>
      {err && <Alert>{err}</Alert>}{msg && <Alert kind="success">{msg}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button busy={busy} onClick={() => act('/reports/generate', {}, 'Moyennes calculées')}>Calculer les moyennes</Button>
        {canValidate && <><Button variant="success" busy={busy} onClick={() => act('/reports/validate', {}, 'Bulletins validés et verrouillés')}>Valider</Button>
          <Button variant="gold" busy={busy} onClick={() => confirm('Publier les bulletins ? Les parents seront notifiés.') && act('/reports/publish', {}, 'Bulletins publiés')}>Publier aux parents</Button>
          <Button variant="ghost" busy={busy} onClick={() => { const reason = prompt('Motif de la réouverture (obligatoire) :'); if (reason) act('/reports/reopen', { reason }, 'Bulletins rouverts'); }}>Rouvrir</Button></>}
      </div>
      <Loadable loading={l.loading} error={l.error} retry={l.reload}>
        {!l.data?.cards.length ? <Empty>Aucun élève.</Empty> : <Table head={['Rang', 'Élève', 'Moyenne', 'Décision du conseil de classe', 'Statut', '']}>
          {[...l.data.cards].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)).map((c) => <tr key={c.enrollmentId}>
            <td className="px-4 py-2">{c.rank ?? '—'}</td><td className="px-4 py-2 font-medium">{c.lastName} {c.firstName}</td><td className="px-4 py-2 font-bold">{c.average ?? '—'}</td>
            <td className="px-4 py-2">{c.id && c.status === 'BROUILLON' ? <div className="flex gap-1"><Input value={dec[c.id] ?? ''} onChange={(e) => setDec({ ...dec, [c.id!]: e.target.value })} placeholder="ex. Admis en classe supérieure" aria-label="Décision" /><Button size="sm" variant="ghost" onClick={() => saveDec(c.id!)}>OK</Button></div> : c.councilDecision ?? '—'}</td>
            <td className="px-4 py-2"><Badge code={c.status === 'PUBLIE' ? 'FINALISEE' : c.status === 'VALIDE' ? 'ACCEPTE' : 'EN_ATTENTE'} label={CARD[c.status]} /></td>
            <td className="px-4 py-2">{c.id && <a className="inline-flex items-center gap-1 text-navy-700 underline" href={`/api/reports/${c.id}/pdf`} target="_blank" rel="noreferrer"><Download className="h-4 w-4" />PDF</a>}</td></tr>)}</Table>}
      </Loadable>
      {editable && <p className="text-sm text-slate-500">L'aperçu PDF d'un bulletin non validé est marqué « provisoire ». La validation exige une décision du conseil de classe pour chaque élève.</p>}
    </div>
  );
}

/* ───────── Calendrier ───────── */
const EV: Record<string, string> = { COURS: 'Cours', EXAMEN: 'Examen', REUNION: 'Réunion', VACANCES: 'Vacances', FERIE: 'Jour férié', EVENEMENT: 'Événement' };
export function CalendarPanel({ schoolId, canManage }: { schoolId?: string; canManage?: boolean }) {
  const ev = useAsync(() => api<{ events: { id: string; title: string; kind: string; description: string | null; startsAt: string; endsAt: string | null; classId: string | null }[] }>(`/pedagogy/calendar${schoolId ? `?schoolId=${schoolId}` : ''}`), [schoolId]);
  const [err, setErr] = useState('');
  const add = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setErr(''); const form = e.currentTarget; const f = new FormData(form); try { await api('/pedagogy/calendar', { body: { schoolId, title: f.get('title'), kind: f.get('kind'), startsAt: new Date(String(f.get('start'))).toISOString(), endsAt: f.get('end') ? new Date(String(f.get('end'))).toISOString() : undefined, description: f.get('desc') || undefined } }); form.reset(); ev.reload(); } catch (x) { setErr(errMsg(x)); } };
  const del = async (id: string) => { try { await api(`/pedagogy/calendar/${id}`, { method: 'DELETE' }); ev.reload(); } catch (x) { setErr(errMsg(x)); } };
  const now = Date.now();
  return (
    <div className="space-y-5">
      {canManage && schoolId && <Card><form onSubmit={add} className="grid gap-3 sm:grid-cols-5 sm:items-end">
        <div className="sm:col-span-2"><Field label="Titre"><Input name="title" required /></Field></div><Field label="Type"><Select name="kind" defaultValue="EVENEMENT">{Object.entries(EV).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Début"><Input name="start" type="datetime-local" required /></Field><Field label="Fin (facultatif)"><Input name="end" type="datetime-local" /></Field>
        <div className="sm:col-span-4"><Field label="Détails"><Input name="desc" /></Field></div><Button type="submit"><Plus className="h-4 w-4" />Ajouter</Button></form></Card>}
      {err && <Alert>{err}</Alert>}
      <Loadable loading={ev.loading} error={ev.error} retry={ev.reload}>{!ev.data?.events.length ? <Empty>Aucun événement au calendrier.</Empty> :
        <div className="space-y-2">{ev.data.events.map((e) => <Card key={e.id} className={`!p-4 ${new Date(e.startsAt).getTime() < now ? 'opacity-60' : ''}`}><div className="flex flex-wrap items-start justify-between gap-2">
          <div><b className="text-navy-800">{e.title}</b> <span className="ml-1 rounded-full bg-gold-100 px-2 py-0.5 text-xs font-semibold text-navy-800">{EV[e.kind]}</span>
            <p className="text-sm text-slate-600">{new Date(e.startsAt).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' })}{e.endsAt && ` → ${new Date(e.endsAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`}</p>{e.description && <p className="mt-1 text-slate-700">{e.description}</p>}</div>
          {canManage && <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => del(e.id)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button>}</div></Card>)}</div>}
      </Loadable>
    </div>
  );
}
export { t };
