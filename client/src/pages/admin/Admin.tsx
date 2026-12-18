import { useState, type FormEvent } from 'react';
import { Download, Plus, Search } from 'lucide-react';
import { ExportLinks } from './Content';
import { FUNCTION_GROUPS, roleOfFunction } from '../../lib/functions';
import { api, fmtMoney, errMsg, fmtDate } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../lib/auth';
import { SchoolSelect, useSchool } from '../../lib/school';
import { Alert, Badge, Button, Card, Empty, Field, Input, Loadable, PageTitle, Select, Textarea } from '../../components/ui';
import { t } from '../../i18n';
import { OrderSelect } from '../../components/OrderSelect';

const Table = ({ head, children }: { head: string[]; children: React.ReactNode }) => (
  <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"><table className="w-full min-w-[560px] text-left text-sm">
    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{head.map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead>
    <tbody className="divide-y divide-slate-100">{children}</tbody></table></div>
);
const Td = ({ children, className = '' }: { children?: React.ReactNode; className?: string }) => <td className={`px-4 py-3 ${className}`}>{children}</td>;

/* ───────── Tableau de bord ───────── */
interface Stats { students: number; parents: number; teachers: number; pendingApplications: number; newApplications30d: number; byOrder: { order: string; n: number }[]; byClass: { classId: string; name: string; capacity: number; n: number }[]; applications: Record<string, number> }
interface Fin { billed: number; collected: number; outstanding: number; overdueInvoices: number }
interface NetRow { id: string; code: string; name: string; city: string | null; active: boolean; students: number; classes: number; teachers: number; pendingApplications: number; finance: Fin | null }

/** Vue d'ensemble du réseau : une ligne par établissement accessible, avec totaux. */
export function Network() {
  const n = useAsync(() => api<{ schools: NetRow[]; totals: (Omit<NetRow, 'id' | 'code' | 'name' | 'city' | 'active'>) | null; finance: boolean }>('/admin/network'), []);
  const d = n.data;
  return (
    <>
      <PageTitle title="Vue d'ensemble du réseau" sub="Tous les établissements auxquels votre compte donne accès." />
      <Loadable loading={n.loading} error={n.error} retry={n.reload}>{d && <>
        {d.totals && <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">{[['Élèves inscrits', d.totals.students], ['Classes', d.totals.classes], ['Enseignants', d.totals.teachers], ['Dossiers en attente', d.totals.pendingApplications]].map(([l, v]) => <Card key={l as string}><p className="text-sm font-semibold text-slate-500">{l}</p><p className="text-3xl font-extrabold text-navy-800">{v}</p></Card>)}</div>}
        <Table head={['Établissement', 'Élèves', 'Classes', 'Enseignants', 'En attente', ...(d.finance ? ['Facturé', 'Encaissé', 'Reste', 'Retards'] : [])]}>{d.schools.map((s) => <tr key={s.id} className={s.active ? '' : 'opacity-60'}><Td className="font-semibold">{s.name}{!s.active && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-normal">à venir</span>}</Td><Td>{s.students}</Td><Td>{s.classes}</Td><Td>{s.teachers}</Td><Td>{s.pendingApplications}</Td>{s.finance && <><Td>{fmtMoney(s.finance.billed)}</Td><Td>{fmtMoney(s.finance.collected)}</Td><Td>{fmtMoney(s.finance.outstanding)}</Td><Td>{s.finance.overdueInvoices}</Td></>}</tr>)}</Table>
      </>}</Loadable>
    </>
  );
}

export function Dashboard() {
  const { schoolId } = useSchool();
  const s = useAsync(() => api<Stats>(`/admin/stats?schoolId=${schoolId}`), [schoolId]);
  const net = useAsync(() => api<{ schools: { id: string; finance: Fin | null }[] }>('/admin/network').catch(() => ({ schools: [] })), []);
  const fin = net.data?.schools.find((x) => x.id === schoolId)?.finance ?? null;
  const d = s.data; const max = Math.max(1, ...(d?.byOrder.map((o) => o.n) ?? [1]));
  const kpi = (label: string, v: number | undefined, tone = 'text-navy-800') => <Card><p className="text-sm font-semibold text-slate-500">{label}</p><p className={`mt-1 text-3xl font-extrabold ${tone}`}>{v ?? '—'}</p></Card>;
  return (
    <>
      <PageTitle title="Tableau de bord" action={<SchoolSelect />} />
      <Loadable loading={s.loading} error={s.error} retry={s.reload}>{d && <div className="space-y-5">
        <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">{kpi('Élèves inscrits', d.students)}{kpi('Parents', d.parents)}{kpi('Enseignants', d.teachers)}{kpi('Dossiers en attente', d.pendingApplications, 'text-gold-600')}</div>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card><h3 className="mb-4 font-bold text-navy-800">Effectif par ordre d'enseignement</h3>
            {d.byOrder.length ? <div className="space-y-3">{d.byOrder.map((o) => <div key={o.order}><div className="mb-1 flex justify-between text-sm"><span>{t(`order.${o.order}`)}</span><b>{o.n}</b></div><div className="h-3 rounded-full bg-slate-100"><div className="h-3 rounded-full bg-navy-600 transition-all" style={{ width: `${(o.n / max) * 100}%` }} /></div></div>)}</div> : <Empty>Aucun élève inscrit pour le moment.</Empty>}</Card>
          <Card><h3 className="mb-4 font-bold text-navy-800">Effectif par classe</h3>
            {d.byClass.length ? <div className="space-y-3">{d.byClass.map((c) => <div key={c.classId}><div className="mb-1 flex justify-between text-sm"><span>{c.name}</span><b>{c.n} / {c.capacity}</b></div><div className="h-3 rounded-full bg-slate-100"><div className={`h-3 rounded-full ${c.n >= c.capacity ? 'bg-red-500' : 'bg-success-500'}`} style={{ width: `${Math.min(100, (c.n / c.capacity) * 100)}%` }} /></div></div>)}</div> : <Empty>Aucune classe créée.</Empty>}</Card>
        </div>
        <Card><h3 className="mb-2 font-bold text-navy-800">Inscriptions</h3><p className="text-slate-600">{d.newApplications30d} nouvelle(s) demande(s) sur les 30 derniers jours.</p>
          <div className="mt-3 flex flex-wrap gap-2">{Object.entries(d.applications).map(([k, n]) => <span key={k} className="flex items-center gap-2 rounded-full bg-slate-50 px-3 py-1 text-sm ring-1 ring-slate-200"><Badge code={k} />{n}</span>)}</div></Card>
        {fin && <Card><h3 className="mb-3 font-bold text-navy-800">Finances de l'année en cours</h3><div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[['Facturé', fmtMoney(fin.billed)], ['Encaissé', fmtMoney(fin.collected)], ['Reste à recouvrer', fmtMoney(fin.outstanding)], ['Factures en retard', String(fin.overdueInvoices)]].map(([l, v]) => <div key={l}><p className="text-sm text-slate-500">{l}</p><p className="text-xl font-extrabold text-navy-800">{v}</p></div>)}</div></Card>}
      </div>}</Loadable>
    </>
  );
}

/* ───────── Inscriptions ───────── */
interface AdminApp { id: string; status: string; statusLabel: string; submittedAt: string; schoolId: string; studentId: string; studentName: string; birthDate: string; levelName: string; parentName: string; parentPhone: string | null; parentEmail: string }
export function AdminApplications() {
  const { schoolId } = useSchool();
  const [status, setStatus] = useState('');
  const list = useAsync(() => api<{ applications: AdminApp[] }>(`/applications?schoolId=${schoolId}${status ? `&status=${status}` : ''}`), [schoolId, status]);
  const [open, setOpen] = useState<AdminApp | null>(null);
  return (
    <>
      <PageTitle title="Inscriptions" action={<SchoolSelect />} />
      <div className="mb-4 max-w-xs"><Select aria-label="Filtrer par statut" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tous les statuts</option>{['EN_ATTENTE', 'EN_COURS_EXAMEN', 'DOCUMENTS_REQUIS', 'ACCEPTE', 'REFUSE', 'FINALISEE'].map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}</Select></div>
      <Loadable loading={list.loading} error={list.error} retry={list.reload}>
        {!list.data?.applications.length ? <Empty>Aucun dossier.</Empty> : <Table head={['Élève', 'Niveau', 'Parent', 'Soumis le', 'Statut', '']}>
          {list.data.applications.map((a) => <tr key={a.id}><Td className="font-semibold">{a.studentName}</Td><Td>{a.levelName}</Td><Td>{a.parentName}<br /><span className="text-xs text-slate-500">{a.parentPhone ?? a.parentEmail}</span></Td><Td>{fmtDate(a.submittedAt)}</Td><Td><Badge code={a.status} label={a.statusLabel} /></Td><Td><Button size="sm" variant="ghost" onClick={() => setOpen(a)}>Traiter</Button></Td></tr>)}</Table>}
      </Loadable>
      {open && <ReviewDialog app={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

function ReviewDialog({ app, onClose, onDone }: { app: AdminApp; onClose: () => void; onDone: () => void }) {
  const classes = useAsync(() => api<{ classes: { id: string; name: string; capacity: number; headcount: number; schoolYearId: string }[] }>(`/structure/classes?schoolId=${app.schoolId}`));
  const dossier = useAsync(() => api<{ student: { birthPlace: string | null; gender: string | null }; previousSchool: string | null; previousLevel: string | null; previousYear: string | null; parentNote: string | null; missing: string[]; previousOk: boolean; requirements: { kind: string; label: string; required: boolean; files: { id: string; originalName: string }[] }[]; otherFiles: { id: string; originalName: string }[] }>(`/applications/${app.id}/dossier`), [app.id]);
  const dz = dossier.data;
  const [note, setNote] = useState(''); const [classId, setClassId] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const act = async (status: string) => {
    setErr(''); setBusy(true);
    try { await api(`/applications/${app.id}/status`, { body: { status, staffNote: note || undefined, assignedClassId: classId || undefined } }); onDone(); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  const next: Record<string, [string, string, 'primary' | 'success' | 'danger' | 'ghost'][]> = {
    EN_ATTENTE: [['ACCEPTE', 'Valider le dossier', 'success'], ['DOCUMENTS_REQUIS', 'Demander des documents', 'ghost'], ['EN_COURS_EXAMEN', 'Commencer l\'examen', 'primary'], ['REFUSE', 'Refuser', 'danger']],
    EN_COURS_EXAMEN: [['ACCEPTE', 'Accepter', 'success'], ['DOCUMENTS_REQUIS', 'Demander des documents', 'ghost'], ['REFUSE', 'Refuser', 'danger']],
    DOCUMENTS_REQUIS: [['REFUSE', 'Refuser', 'danger']],
    ACCEPTE: [['FINALISEE', 'Finaliser l\'inscription', 'success'], ['REFUSE', 'Refuser', 'danger']],
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Traitement du dossier">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 sm:rounded-3xl">
        <div className="flex items-start justify-between gap-2"><div><h2 className="text-xl font-extrabold text-navy-800">{app.studentName}</h2><p className="text-sm text-slate-600">{app.levelName} · né(e) le {fmtDate(app.birthDate)}</p></div><Badge code={app.status} label={app.statusLabel} /></div>
        <p className="mt-2 text-sm">Parent : <b>{app.parentName}</b> — {app.parentPhone ?? app.parentEmail}</p>
        {dz && <p className="mt-1 text-sm text-slate-600">{dz.student.gender ? (dz.student.gender === 'F' ? 'Fille' : 'Garçon') : ''}{dz.student.birthPlace ? ` · né(e) à ${dz.student.birthPlace}` : ''}</p>}
        {dz && (dz.previousSchool || dz.previousLevel) && <p className="mt-2 text-sm">Vient de : <b>{dz.previousSchool}</b> — {dz.previousLevel}{dz.previousYear ? ` (${dz.previousYear})` : ''}</p>}
        {dz?.parentNote && <p className="mt-2 rounded-xl bg-slate-50 p-2 text-sm">Message du parent : {dz.parentNote}</p>}
        <h3 className="mb-1 mt-4 text-sm font-bold uppercase text-slate-500">Pièces du dossier</h3>
        {dz ? <ul className="text-sm">{dz.requirements.map((r) => <li key={r.kind} className="py-1"><b className={r.files.length ? 'text-emerald-700' : r.required ? 'text-red-700' : 'text-slate-500'}>{r.files.length ? '✓' : r.required ? '✗ manquante' : '○'}</b> {r.label}{r.files.map((d) => <a key={d.id} className="ml-2 inline-flex items-center gap-1 text-navy-700 underline" href={`/api/documents/${d.id}/download`}><Download className="inline h-4 w-4" />{d.originalName}</a>)}</li>)}{dz.otherFiles.map((d) => <li key={d.id} className="py-1">Autre — <a className="text-navy-700 underline" href={`/api/documents/${d.id}/download`}>{d.originalName}</a></li>)}</ul> : <p className="text-sm text-slate-500">Chargement…</p>}
        {dz && (dz.missing.length > 0 || !dz.previousOk) && ['EN_ATTENTE', 'EN_COURS_EXAMEN', 'ACCEPTE'].includes(app.status) && <div className="mt-2"><Alert kind="info">Dossier incomplet : acceptation impossible. Utilisez « Demander des documents ».</Alert></div>}
        {err && <div className="mt-3"><Alert>{err}</Alert></div>}
        {['ACCEPTE'].includes(app.status) && <div className="mt-4"><Field label="Classe d'affectation"><Select value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">Choisir…</option>{classes.data?.classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.headcount}/{c.capacity})</option>)}</Select></Field></div>}
        {next[app.status] && <div className="mt-4"><Field label="Message / motif (obligatoire pour un refus ou une demande de documents)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} /></Field></div>}
        <div className="mt-5 flex flex-wrap gap-2">{(next[app.status] ?? []).map(([s, l, v]) => <Button key={s} variant={v} busy={busy} onClick={() => act(s)}>{l}</Button>)}<Button variant="ghost" onClick={onClose}>Fermer</Button></div>
      </div>
    </div>
  );
}

/* ───────── Élèves ───────── */
export function Students() {
  const { schoolId } = useSchool();
  const [q, setQ] = useState(''); const [page, setPage] = useState(1); const [order, setOrder] = useState('');
  const list = useAsync(() => api<{ students: { id: string; matricule: string | null; firstName: string; lastName: string; birthDate: string; status: string; className: string | null }[]; total: number; pageSize: number }>(`/students?schoolId=${schoolId}&page=${page}${order ? `&order=${order}` : ''}&search=${encodeURIComponent(q)}`), [schoolId, q, page, order]);
  return (
    <>
      <PageTitle title="Élèves" action={<SchoolSelect />} />
      <div className="mb-3"><ExportLinks items={[{ href: `students.xlsx?schoolId=${schoolId}`, label: 'Excel' }, { href: `students.pdf?schoolId=${schoolId}`, label: 'PDF' }]} /></div>
      <div className="mb-3 max-w-sm"><OrderSelect value={order} onChange={(v) => { setOrder(v); setPage(1); }} /></div>
      <div className="relative mb-4 max-w-sm"><Search className="absolute left-3 top-3.5 h-5 w-5 text-slate-400" /><Input className="pl-10" placeholder="Nom, prénom ou matricule" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label={t('common.search')} /></div>
      <Loadable loading={list.loading} error={list.error} retry={list.reload}>
        {!list.data?.students.length ? <Empty>Aucun élève trouvé.</Empty> : <>
          <Table head={['Matricule', 'Nom', 'Né(e) le', 'Classe', 'Statut']}>{list.data.students.map((s) => <tr key={s.id}><Td className="font-mono text-xs">{s.matricule ?? '—'}</Td><Td className="font-semibold">{s.lastName} {s.firstName}</Td><Td>{fmtDate(s.birthDate)}</Td><Td>{s.className ?? '—'}</Td><Td><Badge code={s.status} label={t(`student.${s.status}`)} /></Td></tr>)}</Table>
          <div className="mt-4 flex items-center justify-between text-sm"><span>{list.data.total} élève(s)</span><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>Précédent</Button><Button size="sm" variant="ghost" disabled={page * list.data.pageSize >= list.data.total} onClick={() => setPage(page + 1)}>Suivant</Button></div></div></>}
      </Loadable>
    </>
  );
}

/* ───────── Années scolaires ───────── */
export function Years() {
  const { schoolId } = useSchool();
  const ys = useAsync(() => api<{ schoolYears: { id: string; label: string; startDate: string; endDate: string; current: boolean; archived: boolean }[] }>(`/structure/school-years?schoolId=${schoolId}`), [schoolId]);
  const [err, setErr] = useState('');
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); const f = new FormData(e.currentTarget);
    try { await api('/structure/school-years', { body: { schoolId, label: f.get('label'), startDate: f.get('start'), endDate: f.get('end'), current: f.get('current') === 'on' } }); e.currentTarget.reset(); ys.reload(); } catch (x) { setErr(errMsg(x)); }
  };
  const act = async (id: string, what: string) => { try { await api(`/structure/school-years/${id}/${what}`, { method: 'POST' }); ys.reload(); } catch (x) { setErr(errMsg(x)); } };
  return (
    <>
      <PageTitle title="Années scolaires" action={<SchoolSelect />} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}
      <Card className="mb-5"><form onSubmit={create} className="grid gap-3 sm:grid-cols-5 sm:items-end">
        <Field label="Libellé" hint="ex. 2026-2027"><Input name="label" required pattern="\d{4}-\d{4}" /></Field><Field label="Début"><Input name="start" type="date" required /></Field><Field label="Fin"><Input name="end" type="date" required /></Field>
        <label className="flex items-center gap-2 pb-3"><input type="checkbox" name="current" className="h-5 w-5" />En cours</label><Button type="submit"><Plus className="h-4 w-4" />Créer</Button></form></Card>
      <Loadable loading={ys.loading} error={ys.error} retry={ys.reload}>
        {!ys.data?.schoolYears.length ? <Empty>Créez la première année scolaire pour ouvrir les inscriptions.</Empty> :
          <Table head={['Année', 'Période', 'État', '']}>{ys.data.schoolYears.map((y) => <tr key={y.id}><Td className="font-semibold">{y.label}</Td><Td>{fmtDate(y.startDate)} → {fmtDate(y.endDate)}</Td><Td>{y.current ? <Badge code="ACTIF" label="En cours" /> : y.archived ? <Badge code="ARCHIVE" label="Archivée" /> : '—'}</Td><Td className="space-x-2">{!y.current && <Button size="sm" variant="ghost" onClick={() => act(y.id, 'set-current')}>Définir en cours</Button>}{!y.current && !y.archived && <Button size="sm" variant="ghost" onClick={() => act(y.id, 'archive')}>Archiver</Button>}</Td></tr>)}</Table>}
      </Loadable>
    </>
  );
}

/* ───────── Classes et niveaux ───────── */
export function Classes() {
  const { schoolId } = useSchool();
  const yrs = useAsync(() => api<{ schoolYears: { id: string; label: string; current: boolean }[] }>(`/structure/school-years?schoolId=${schoolId}`), [schoolId]);
  const lv = useAsync(() => api<{ levels: { id: string; order: string; code: string; name: string; active: boolean }[] }>(`/structure/levels?schoolId=${schoolId}`), [schoolId]);
  const [yearId, setYearId] = useState('');
  const year = yearId || yrs.data?.schoolYears.find((y) => y.current)?.id || yrs.data?.schoolYears[0]?.id || '';
  const cl = useAsync(() => (year ? api<{ classes: { id: string; name: string; series: string | null; capacity: number; headcount: number; levelId: string }[] }>(`/structure/classes?schoolId=${schoolId}&schoolYearId=${year}`) : Promise.resolve({ classes: [] })), [schoolId, year]);
  const [err, setErr] = useState(''); const [order, setOrder] = useState('');
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); const form = e.currentTarget; const f = new FormData(form);
    try { await api('/structure/classes', { body: { schoolId, schoolYearId: year, levelId: f.get('levelId'), name: f.get('name'), series: f.get('series') || undefined, capacity: Number(f.get('capacity')) } }); form.reset(); cl.reload(); } catch (x) { setErr(errMsg(x)); }
  };
  const addLevel = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); const form = e.currentTarget; const f = new FormData(form);
    try { await api('/structure/levels', { body: { schoolId, order: f.get('order'), code: f.get('code'), name: f.get('name'), position: 100 } }); form.reset(); lv.reload(); } catch (x) { setErr(errMsg(x)); }
  };
  const lvName = (id: string) => lv.data?.levels.find((l) => l.id === id)?.name ?? '';
  return (
    <>
      <PageTitle title="Classes et niveaux" action={<SchoolSelect />} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}
      <Loadable loading={yrs.loading || lv.loading} error={yrs.error || lv.error} retry={() => { yrs.reload(); lv.reload(); }}>
        {!yrs.data?.schoolYears.length ? <Alert kind="info">Créez d'abord une année scolaire.</Alert> : <div className="space-y-6">
          <div className="max-w-xs"><OrderSelect value={order} onChange={setOrder} /></div>
          <div className="max-w-xs"><Select aria-label="Année scolaire" value={year} onChange={(e) => setYearId(e.target.value)}>{yrs.data.schoolYears.map((y) => <option key={y.id} value={y.id}>{y.label}{y.current ? ' (en cours)' : ''}</option>)}</Select></div>
          <Card><h2 className="mb-3 font-bold text-navy-800">Créer une classe</h2><form onSubmit={create} className="grid gap-3 sm:grid-cols-5 sm:items-end">
            <Field label="Niveau"><Select name="levelId" required defaultValue=""><option value="" disabled>Choisir…</option>{lv.data?.levels.filter((l) => l.active).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
            <Field label="Nom de la classe"><Input name="name" required placeholder="ex. CM2 A" /></Field><Field label="Série / filière"><Input name="series" /></Field>
            <Field label="Effectif max."><Input name="capacity" type="number" min={1} max={200} defaultValue={40} required /></Field><Button type="submit"><Plus className="h-4 w-4" />Créer</Button></form></Card>
          <Loadable loading={cl.loading} error={cl.error} retry={cl.reload}>{!cl.data?.classes.length ? <Empty>Aucune classe pour cette année.</Empty> :
            <Table head={['Classe', 'Niveau', 'Série', 'Effectif']}>{cl.data.classes.filter((c) => !order || lv.data?.levels.find((l) => l.id === c.levelId)?.order === order).map((c) => <tr key={c.id}><Td className="font-semibold">{c.name}</Td><Td>{lvName(c.levelId)}</Td><Td>{c.series ?? '—'}</Td><Td>{c.headcount} / {c.capacity}</Td></tr>)}</Table>}</Loadable>
          <Card><h2 className="mb-3 font-bold text-navy-800">Ajouter un niveau, une filière ou une formation</h2><form onSubmit={addLevel} className="grid gap-3 sm:grid-cols-4 sm:items-end">
            <Field label="Ordre d'enseignement"><Select name="order" required defaultValue="TECHNIQUE_PROFESSIONNEL">{['MATERNEL', 'PRIMAIRE', 'SECONDAIRE_GENERAL', 'TECHNIQUE_PROFESSIONNEL'].map((o) => <option key={o} value={o}>{t(`order.${o}`)}</option>)}</Select></Field>
            <Field label="Code"><Input name="code" required maxLength={20} placeholder="ex. GC1" /></Field><Field label="Intitulé"><Input name="name" required placeholder="ex. Génie civil — 1ère année" /></Field><Button type="submit" variant="ghost"><Plus className="h-4 w-4" />Ajouter</Button></form>
            <p className="mt-3 text-sm text-slate-500">{lv.data?.levels.length} niveaux configurés pour cet établissement.</p></Card>
        </div>}
      </Loadable>
    </>
  );
}

/* ───────── Établissements ───────── */
interface FullSchool { id: string; code: string; name: string; address: string | null; city: string | null; phone: string | null; email: string | null; latitude: number | null; longitude: number | null; settings: { vitrine?: Record<string, string>; requiredDocuments?: string[] } }
export function Schools() {
  const { can } = useAuth();
  const sc = useAsync(() => api<{ schools: FullSchool[] }>('/schools'));
  const [edit, setEdit] = useState<FullSchool | 'new' | null>(null);
  return (
    <>
      <PageTitle title="Établissements" action={can('schools.manage') && <Button onClick={() => setEdit('new')}><Plus className="h-4 w-4" />Nouvel établissement</Button>} />
      <Loadable loading={sc.loading} error={sc.error} retry={sc.reload}>{!sc.data?.schools.length ? <Empty /> :
        <Table head={['Code', 'Nom', 'Ville', 'Téléphone', '']}>{sc.data.schools.map((s) => <tr key={s.id}><Td className="font-mono">{s.code}</Td><Td className="font-semibold">{s.name}</Td><Td>{s.city ?? '—'}</Td><Td>{s.phone ?? '—'}</Td><Td>{can('schools.manage') && <Button size="sm" variant="ghost" onClick={() => setEdit(s)}>Modifier</Button>}</Td></tr>)}</Table>}</Loadable>
      {edit && <SchoolForm school={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); sc.reload(); }} />}
    </>
  );
}
function SchoolForm({ school, onClose, onDone }: { school: FullSchool | null; onClose: () => void; onDone: () => void }) {
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const v = school?.settings.vitrine ?? {};
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setBusy(true); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const num = (s: string) => (s === '' ? null : Number(s));
    const body = { code: f.code, name: f.name, address: f.address || null, city: f.city || null, phone: f.phone || null, email: f.email || null, latitude: num(f.latitude), longitude: num(f.longitude),
      vitrine: { history: f.history, vision: f.vision, values: f.values, infrastructure: f.infrastructure, hours: f.hours },
      requiredDocuments: f.requiredDocuments.split(',').map((s) => s.trim()).filter(Boolean) };
    try { school ? await api(`/schools/${school.id}`, { method: 'PATCH', body }) : await api('/schools', { body }); onDone(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <form onSubmit={submit} className="max-h-[92vh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-t-3xl bg-white p-6 sm:rounded-3xl">
        <h2 className="text-xl font-extrabold text-navy-800">{school ? 'Modifier' : 'Nouvel'} établissement</h2>{err && <Alert>{err}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Code (2-10 lettres/chiffres)"><Input name="code" required defaultValue={school?.code} readOnly={!!school} /></Field><Field label="Nom"><Input name="name" required defaultValue={school?.name} /></Field>
          <Field label="Adresse"><Input name="address" defaultValue={school?.address ?? ''} /></Field><Field label="Ville"><Input name="city" defaultValue={school?.city ?? ''} /></Field>
          <Field label="Téléphone"><Input name="phone" defaultValue={school?.phone ?? ''} /></Field><Field label="E-mail"><Input name="email" type="email" defaultValue={school?.email ?? ''} /></Field>
          <Field label="Latitude"><Input name="latitude" type="number" step="any" defaultValue={school?.latitude ?? ''} /></Field><Field label="Longitude"><Input name="longitude" type="number" step="any" defaultValue={school?.longitude ?? ''} /></Field></div>
        <Field label="Historique de l'école (page d'accueil)"><Textarea name="history" defaultValue={v.history} /></Field>
        <Field label="Vision"><Textarea name="vision" rows={2} defaultValue={v.vision} /></Field>
        <Field label="Valeurs (une par ligne)"><Textarea name="values" rows={3} defaultValue={v.values} /></Field>
        <Field label="Infrastructures"><Textarea name="infrastructure" rows={3} defaultValue={v.infrastructure} /></Field>
        <Field label="Horaires et calendrier (affichés sur le site)"><Textarea name="hours" rows={4} defaultValue={v.hours} /></Field>
        <Field label="Documents obligatoires à l'inscription" hint="Codes séparés par des virgules : acte_naissance, bulletin_precedent, photo_identite, carnet_vaccination"><Input name="requiredDocuments" defaultValue={school?.settings.requiredDocuments?.join(', ') ?? ''} /></Field>
        <div className="flex gap-3"><Button type="submit" busy={busy}>{t('common.save')}</Button><Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button></div>
      </form>
    </div>
  );
}

/* ───────── Utilisateurs (personnel) ───────── */
/** Missions : les droits de la fonction, que la direction peut compléter ou retirer pour une personne précise. */
function Missions({ user, onClose }: { user: { id: string; firstName: string; lastName: string }; onClose: () => void }) {
  const cat = useAsync(() => api<{ permissions: { code: string; label: string }[] }>('/users/permissions/catalog'));
  const cur = useAsync(() => api<{ role: string; defaults: string[]; overrides: { code: string; granted: boolean }[] }>(`/users/${user.id}/permissions`), [user.id]);
  const [checked, setChecked] = useState<Set<string> | null>(null); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const set = checked ?? (cur.data ? new Set([...cur.data.defaults.filter((c) => !cur.data!.overrides.some((o) => o.code === c && !o.granted)), ...cur.data.overrides.filter((o) => o.granted).map((o) => o.code)]) : new Set<string>());
  const toggle = (c: string) => { const n = new Set(set); n.has(c) ? n.delete(c) : n.add(c); setChecked(n); };
  const save = async () => {
    if (!cur.data || !cat.data) return; setErr(''); setOk('');
    const defs = new Set(cur.data.defaults); const overrides: { code: string; granted: boolean }[] = [];
    for (const p of cat.data.permissions) { const on = set.has(p.code); if (on && !defs.has(p.code)) overrides.push({ code: p.code, granted: true }); if (!on && defs.has(p.code)) overrides.push({ code: p.code, granted: false }); }
    try { await api(`/users/${user.id}/permissions`, { method: 'PUT', body: { overrides } }); setOk('Missions enregistrées.'); cur.reload(); setChecked(null); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Card className="mb-5">
      <div className="mb-2 flex items-center justify-between gap-2"><h2 className="font-bold text-navy-800">Missions de {user.firstName} {user.lastName}</h2><Button size="sm" variant="ghost" onClick={onClose}>Fermer</Button></div>
      <p className="mb-3 text-sm text-slate-600">Cochées au départ : les missions de sa fonction. Cochez pour en ajouter, décochez pour en retirer. Seules les personnes ayant ces droits peuvent en accorder.</p>
      {err && <Alert>{err}</Alert>}{ok && <Alert kind="success">{ok}</Alert>}
      <Loadable loading={cat.loading || cur.loading} error={cat.error ?? cur.error} retry={cur.reload}>
        <div className="grid gap-1 sm:grid-cols-2">{cat.data?.permissions.filter((p) => p.code !== 'schools.manage').map((p) => <label key={p.code} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50"><input type="checkbox" className="mt-1 h-4 w-4" checked={set.has(p.code)} onChange={() => toggle(p.code)} />{p.label}</label>)}</div>
        <div className="mt-3"><Button onClick={save}>Enregistrer les missions</Button></div>
      </Loadable>
    </Card>
  );
}

export function UsersPage() {
  const { schoolId } = useSchool(); const { can } = useAuth();
  const us = useAsync(() => api<{ users: { id: string; email: string | null; piUsername: string | null; title: string | null; firstName: string; lastName: string; role: string; active: boolean }[] }>(`/users?schoolId=${schoolId}`), [schoolId]);
  const [err, setErr] = useState(''); const [show, setShow] = useState(false); const [mission, setMission] = useState<string | null>(null);
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const role = roleOfFunction(f.fn); if (!role) return setErr('Choisissez une fonction.');
    try { await api('/users', { body: { firstName: f.firstName, lastName: f.lastName, piUsername: f.piUsername, role, title: f.fn, schoolId } }); setShow(false); us.reload(); } catch (x) { setErr(errMsg(x)); }
  };
  const toggle = async (id: string, active: boolean) => { try { await api(`/users/${id}`, { method: 'PATCH', body: { active } }); us.reload(); } catch (x) { setErr(errMsg(x)); } };
  const who = us.data?.users.find((u) => u.id === mission);
  return (
    <>
      <PageTitle title="Utilisateurs" sub="Personnel de l'établissement : chacun n'accède qu'à sa fonction" action={<div className="flex items-center gap-3"><SchoolSelect /><Button onClick={() => setShow(!show)}><Plus className="h-4 w-4" />Nouveau compte</Button></div>} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}
      {show && <Card className="mb-5"><form onSubmit={create} className="grid gap-3 sm:grid-cols-3">
        <Field label="Prénom"><Input name="firstName" required /></Field><Field label="Nom"><Input name="lastName" required /></Field>
        <Field label="Fonction"><Select name="fn" required defaultValue="">{<option value="" disabled>Choisir…</option>}{FUNCTION_GROUPS.map((g) => <optgroup key={g.group} label={g.group}>{g.items.map((i) => <option key={i} value={i}>{i}</option>)}</optgroup>)}</Select></Field>
        <Field label="Nom d'utilisateur Pi" hint="La personne se connectera avec ce compte Pi, une première fois dans le Pi Browser."><Input name="piUsername" required minLength={3} maxLength={40} pattern="[A-Za-z0-9_.\-]+" placeholder="ex. Simberfranc4" autoCapitalize="none" /></Field><div className="flex items-end"><Button type="submit">{t('common.save')}</Button></div></form></Card>}
      {who && <Missions user={who} onClose={() => setMission(null)} />}
      <Loadable loading={us.loading} error={us.error} retry={us.reload}>{!us.data?.users.length ? <Empty /> :
        <Table head={['Nom', 'Fonction', 'Compte Pi', 'Actif', '']}>{us.data.users.map((u) => <tr key={u.id}><Td className="font-semibold">{u.lastName} {u.firstName}</Td><Td>{u.title ?? t(`role.${u.role}`)}</Td><Td>{u.piUsername ?? u.email ?? '—'}</Td><Td>{u.active ? 'Oui' : 'Non'}</Td><Td><span className="flex flex-wrap gap-1">{can('permissions.manage') && <Button size="sm" variant="ghost" onClick={() => setMission(u.id)}>Missions</Button>}<Button size="sm" variant="ghost" onClick={() => toggle(u.id, !u.active)}>{u.active ? 'Désactiver' : 'Réactiver'}</Button></span></Td></tr>)}</Table>}</Loadable>
    </>
  );
}

/* ───────── Actualités ───────── */
export function News() {
  const { schoolId } = useSchool();
  const an = useAsync(() => api<{ announcements: { id: string; title: string; body: string; kind: string; published: boolean; createdAt: string }[] }>('/content/announcements'));
  const [err, setErr] = useState('');
  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); const form = e.currentTarget; const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    try { await api('/content/announcements', { body: { title: f.title, body: f.body, kind: f.kind, schoolId, published: f.published === 'on', eventDate: f.eventDate ? new Date(f.eventDate).toISOString() : undefined } }); form.reset(); an.reload(); } catch (x) { setErr(errMsg(x)); }
  };
  const toggle = async (id: string, published: boolean) => { try { await api(`/content/announcements/${id}`, { method: 'PATCH', body: { published } }); an.reload(); } catch (x) { setErr(errMsg(x)); } };
  const del = async (id: string) => { if (!confirm('Supprimer cette publication ?')) return; try { await api(`/content/announcements/${id}`, { method: 'DELETE' }); an.reload(); } catch (x) { setErr(errMsg(x)); } };
  const kinds: Record<string, string> = { ACTUALITE: 'Actualité', EVENEMENT: 'Événement', RESULTAT: 'Résultat / distinction', TEMOIGNAGE: 'Témoignage' };
  return (
    <>
      <PageTitle title="Actualités et vitrine" sub="Ce que vous publiez ici apparaît sur la page d'accueil publique." action={<SchoolSelect />} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}
      <Card className="mb-5"><form onSubmit={create} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3"><Field label="Titre"><Input name="title" required /></Field><Field label="Type"><Select name="kind">{Object.entries(kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field><Field label="Date (événement)"><Input name="eventDate" type="datetime-local" /></Field></div>
        <Field label="Texte"><Textarea name="body" required /></Field>
        <div className="flex items-center gap-4"><label className="flex items-center gap-2"><input type="checkbox" name="published" className="h-5 w-5" />Publier immédiatement</label><Button type="submit">{t('common.add')}</Button></div></form></Card>
      <Loadable loading={an.loading} error={an.error} retry={an.reload}>{!an.data?.announcements.length ? <Empty /> :
        <Table head={['Titre', 'Type', 'Créé le', 'Publié', '']}>{an.data.announcements.map((a) => <tr key={a.id}><Td className="font-semibold">{a.title}</Td><Td>{kinds[a.kind]}</Td><Td>{fmtDate(a.createdAt)}</Td><Td>{a.published ? <Badge code="ACTIF" label="Publié" /> : <Badge code="BROUILLON" label="Masqué" />}</Td><Td className="space-x-2"><Button size="sm" variant="ghost" onClick={() => toggle(a.id, !a.published)}>{a.published ? 'Masquer' : 'Publier'}</Button><Button size="sm" variant="ghost" onClick={() => del(a.id)}>Supprimer</Button></Td></tr>)}</Table>}</Loadable>
    </>
  );
}

/* ───────── Journal d'audit ───────── */
export function Audit() {
  const { schoolId } = useSchool(); const [page, setPage] = useState(1);
  const lg = useAsync(() => api<{ logs: { id: string; action: string; entity: string | null; user: string | null; createdAt: string }[] }>(`/admin/audit?schoolId=${schoolId}&page=${page}`), [schoolId, page]);
  return (
    <>
      <PageTitle title="Journal d'audit" sub="Trace de toutes les opérations sensibles." action={<SchoolSelect />} />
      <Loadable loading={lg.loading} error={lg.error} retry={lg.reload}>{!lg.data?.logs.length ? <Empty /> : <>
        <Table head={['Date', 'Utilisateur', 'Action', 'Objet']}>{lg.data.logs.map((l) => <tr key={l.id}><Td>{new Date(l.createdAt).toLocaleString('fr-FR')}</Td><Td>{l.user ?? '—'}</Td><Td className="font-mono text-xs">{l.action}</Td><Td>{l.entity ?? '—'}</Td></tr>)}</Table>
        <div className="mt-4 flex gap-2"><Button size="sm" variant="ghost" disabled={page === 1} onClick={() => setPage(page - 1)}>Précédent</Button><Button size="sm" variant="ghost" disabled={lg.data.logs.length < 50} onClick={() => setPage(page + 1)}>Suivant</Button></div></>}</Loadable>
    </>
  );
}

/* ───────── Notifications (partagé parent / admin) ───────── */
export function Notifications() {
  const n = useAsync(() => api<{ notifications: { id: string; title: string; body: string | null; readAt: string | null; createdAt: string }[]; unread: number }>('/notifications'));
  const readAll = async () => { await api('/notifications/read-all', { method: 'POST' }).catch(() => {}); n.reload(); };
  return (
    <>
      <PageTitle title="Notifications" action={!!n.data?.unread && <Button variant="ghost" onClick={readAll}>Tout marquer comme lu</Button>} />
      <Loadable loading={n.loading} error={n.error} retry={n.reload}>{!n.data?.notifications.length ? <Empty>Aucune notification.</Empty> :
        <div className="space-y-2">{n.data.notifications.map((x) => <Card key={x.id} className={x.readAt ? '' : 'ring-gold-500'}><div className="flex justify-between gap-2"><b className="text-navy-800">{x.title}</b><span className="text-xs text-slate-500">{fmtDate(x.createdAt)}</span></div>{x.body && <p className="text-slate-600">{x.body}</p>}</Card>)}</div>}</Loadable>
    </>
  );
}
