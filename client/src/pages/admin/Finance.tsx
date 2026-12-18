import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, FilePlus2, Mail, Plus, Receipt, Send, Trash2 } from 'lucide-react';
import { ExportLinks } from './Content';
import { api, errMsg, fmtDate, fmtDay, fmtMoney, unitName } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../lib/auth';
import { SchoolSelect, useSchool } from '../../lib/school';
import { OrderSelect } from '../../components/OrderSelect';
import { Alert, Badge, Button, Card, Empty, Field, Input, Loadable, PageTitle, Select } from '../../components/ui';

const KINDS: Record<string, string> = { INSCRIPTION: 'Inscription', SCOLARITE: 'Scolarité', CANTINE: 'Cantine', TRANSPORT: 'Transport', FOURNITURES: 'Fournitures', UNIFORME: 'Uniforme', AUTRE: 'Autre' };
const METHODS: Record<string, string> = { ESPECES: 'Espèces', VIREMENT: 'Virement', MOBILE_MONEY: 'Mobile Money', PI_NETWORK: 'Pi Network', AUTRE: 'Autre' };
const today = () => new Date(Date.now() + 3600_000).toISOString().slice(0, 10);

const Table = ({ head, children }: { head: string[]; children: ReactNode }) => (
  <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"><table className="w-full min-w-[560px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{head.map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{children}</tbody></table></div>
);
const Td = ({ children, className = '' }: { children?: ReactNode; className?: string }) => <td className={`px-4 py-3 ${className}`}>{children}</td>;
const Kpi = ({ label, value, tone = 'text-navy-800' }: { label: string; value: string; tone?: string }) => <Card><p className="text-sm text-slate-500">{label}</p><p className={`mt-1 text-2xl font-extrabold ${tone}`}>{value}</p></Card>;

/** Action nécessitant un motif écrit (annulation, révocation…) : formulaire intégré, jamais de boîte système. */
function ReasonAction({ label, onSubmit, variant = 'ghost' }: { label: string; onSubmit: (reason: string) => Promise<void>; variant?: 'ghost' | 'danger' }) {
  const [open, setOpen] = useState(false); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  if (!open) return <Button size="sm" variant={variant} onClick={() => setOpen(true)}>{label}</Button>;
  const go = async () => { setBusy(true); try { await onSubmit(reason); setOpen(false); setReason(''); } finally { setBusy(false); } };
  return <span className="inline-flex flex-wrap items-center gap-2"><Input className="!w-56" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motif obligatoire (5 car. min.)" aria-label={`Motif : ${label}`} />
    <Button size="sm" variant={variant === 'danger' ? 'danger' : 'primary'} busy={busy} disabled={reason.trim().length < 5} onClick={go}>Confirmer</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button></span>;
}

function useYear(schoolId: string) {
  const yrs = useAsync(() => api<{ schoolYears: { id: string; label: string; current: boolean }[] }>(`/structure/school-years?schoolId=${schoolId}`), [schoolId]);
  const [pick, setPick] = useState(''); const list = yrs.data?.schoolYears ?? [];
  const yearId = list.some((y) => y.id === pick) ? pick : list.find((y) => y.current)?.id ?? list[0]?.id ?? '';
  const select = <div className="w-full max-w-[12rem]"><Select aria-label="Année scolaire" value={yearId} onChange={(e) => setPick(e.target.value)}>{list.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</Select></div>;
  return { yearId, select, loading: yrs.loading, error: yrs.error, reload: yrs.reload, none: !yrs.loading && !list.length };
}
const Header = ({ title, sub, y }: { title: string; sub?: string; y: ReturnType<typeof useYear> }) => <PageTitle title={title} sub={sub} action={<div className="flex flex-wrap gap-2"><SchoolSelect />{y.select}</div>} />;

/* ───────────── Tableau de bord financier ───────────── */
interface Summary { invoiced: number; collected: number; outstanding: number; overdue: number; discounts: number; counts: { issued: number; paid: number; partial: number; overdue: number; drafts: number };
  byMethod: { method: string; v: number; n: number }[]; byClass: { className: string; invoiced: number; collected: number; outstanding: number; overdue: number }[]; topDebtors: InvRow[] }
interface InvRow { id: string; number: string | null; status: string; total: number; paid: number; outstanding: number; overdue: number; effectiveDueDate: string | null; student: { id: string; name: string; matricule: string | null }; className: string | null }

/** Encaissements sur n'importe quelle période choisie au calendrier, toutes années scolaires confondues, et ajout d'une année scolaire (passée ou à venir). */
function PeriodCollections({ schoolId, onYearAdded }: { schoolId: string; onYearAdded: () => void }) {
  const { can } = useAuth();
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`); const [to, setTo] = useState(today);
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [adding, setAdding] = useState(false);
  const c = useAsync(() => (from && to && from <= to ? api<{ total: number; count: number; byMethod: { method: string; v: number; n: number }[]; byMonth: { month: string; v: number }[] }>(`/finance/collections?schoolId=${schoolId}&from=${from}&to=${to}`) : Promise.resolve(null)), [schoolId, from, to]);
  const addYear = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setOk(''); const form = e.currentTarget; const f = new FormData(form);
    try { await api('/structure/school-years', { body: { schoolId, label: f.get('label'), startDate: f.get('start'), endDate: f.get('end') } }); form.reset(); setAdding(false); setOk('Année scolaire ajoutée : elle apparaît dans la liste des années.'); onYearAdded(); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Card className="mb-5">
      <h2 className="mb-1 font-bold text-navy-800">Encaissements sur une période</h2>
      <p className="mb-3 text-sm text-slate-600">Choisissez les dates au calendrier, par exemple une année passée : le total encaissé sur cette période s'affiche, toutes années scolaires confondues.</p>
      <div className="grid gap-3 sm:grid-cols-4 sm:items-end">
        <Field label="Du"><Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Au"><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
        {can('structure.manage') && <Button variant="ghost" onClick={() => setAdding(!adding)}><Plus className="h-4 w-4" />Ajouter une année scolaire</Button>}
      </div>
      {err && <div className="mt-3"><Alert>{err}</Alert></div>}{ok && <div className="mt-3"><Alert kind="success">{ok}</Alert></div>}
      {adding && <form onSubmit={addYear} className="mt-3 grid gap-3 rounded-2xl bg-slate-50 p-3 sm:grid-cols-4 sm:items-end"><Field label="Année (ex. 2023-2024)"><Input name="label" required pattern="\d{4}-\d{4}" placeholder="2023-2024" /></Field><Field label="Début"><Input name="start" type="date" required /></Field><Field label="Fin"><Input name="end" type="date" required /></Field><Button type="submit">Enregistrer</Button></form>}
      {from > to && <div className="mt-3"><Alert>La date de début doit précéder la date de fin.</Alert></div>}
      <Loadable loading={c.loading} error={c.error} retry={c.reload}>{c.data && <div className="mt-4">
        <p className="text-2xl font-extrabold text-navy-800">{fmtMoney(c.data.total)} <span className="text-sm font-normal text-slate-500">encaissés · {c.data.count} paiement(s)</span></p>
        {c.data.count === 0 ? <p className="mt-2 text-sm text-slate-500">Aucun paiement enregistré sur cette période.</p> : <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <ul className="text-sm">{c.data.byMethod.map((m) => <li key={m.method} className="flex justify-between border-b border-slate-100 py-1"><span>{m.method}</span><b>{fmtMoney(m.v)}</b></li>)}</ul>
          <ul className="text-sm">{c.data.byMonth.map((m) => <li key={m.month} className="flex justify-between border-b border-slate-100 py-1"><span>{m.month}</span><b>{fmtMoney(m.v)}</b></li>)}</ul></div>}
      </div>}</Loadable>
    </Card>
  );
}

export function FinanceDashboard() {
  const { schoolId } = useSchool(); const y = useYear(schoolId); const { can } = useAuth();
  const q = `schoolId=${schoolId}&schoolYearId=${y.yearId}`;
  const s = useAsync(() => (y.yearId ? api<Summary>(`/finance/summary?${q}`) : Promise.resolve(null)), [q]);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const remind = async () => { setErr(''); setMsg(''); try { const r = await api<{ sent: number; skipped: number }>('/finance/reminders', { body: { schoolId, schoolYearId: y.yearId } }); setMsg(`${r.sent} rappel(s) envoyé(s) aux parents${r.skipped ? ` (${r.skipped} déjà rappelé(s) cette semaine)` : ''}.`); } catch (e) { setErr(errMsg(e)); } };
  const d = s.data; const pct = d && d.invoiced ? Math.round((d.collected / d.invoiced) * 100) : 0;
  return (
    <>
      <Header title="Finances" sub="Vue d'ensemble de l'année : facturé, encaissé, reste à recouvrer." y={y} />
      {y.yearId && <div className="mb-4"><ExportLinks items={[{ href: `finance.xlsx?schoolId=${schoolId}&schoolYearId=${y.yearId}`, label: 'Excel (factures et paiements)' }, { href: `finance.pdf?schoolId=${schoolId}&schoolYearId=${y.yearId}`, label: 'PDF (état des factures)' }]} /></div>}
      {schoolId && <PeriodCollections schoolId={schoolId} onYearAdded={y.reload} />}
      {schoolId && <PiSettings schoolId={schoolId} />}
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}{msg && <div className="mb-4"><Alert kind="success">{msg}</Alert></div>}
      {y.none ? <Alert kind="info">Créez d'abord une année scolaire.</Alert> : <Loadable loading={s.loading || y.loading} error={s.error ?? y.error} retry={s.reload}>{d && <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Kpi label="Facturé" value={fmtMoney(d.invoiced)} /><Kpi label="Encaissé" value={`${fmtMoney(d.collected)} (${pct} %)`} tone="text-success-700" /><Kpi label="Reste à recouvrer" value={fmtMoney(d.outstanding)} tone="text-amber-700" /><Kpi label="Dont en retard" value={fmtMoney(d.overdue)} tone={d.overdue ? 'text-red-700' : 'text-slate-700'} /></div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-slate-700"><span>{d.counts.issued} facture(s) émise(s)</span><span>{d.counts.paid} payée(s)</span><span>{d.counts.partial} partielle(s)</span><span className={d.counts.overdue ? 'font-semibold text-red-700' : ''}>{d.counts.overdue} en retard</span><span>{d.counts.drafts} brouillon(s) à émettre</span><span>Remises accordées : {fmtMoney(d.discounts)}</span></div>
        <div className="flex flex-wrap gap-2">{can('finance.write') && <Button variant="gold" onClick={remind}><Mail className="h-4 w-4" />Envoyer les rappels de retard</Button>}
          <a href={`/api/finance/export/invoices.csv?${q}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 font-semibold text-navy-800 ring-1 ring-slate-300"><Download className="h-4 w-4" />Factures (CSV)</a>
          <a href={`/api/finance/export/payments.csv?${q}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 font-semibold text-navy-800 ring-1 ring-slate-300"><Download className="h-4 w-4" />Paiements (CSV)</a></div>
        <section><h2 className="mb-2 text-lg font-bold text-navy-800">Par classe</h2>{!d.byClass.length ? <Empty>Aucune facture émise.</Empty> : <Table head={['Classe', 'Facturé', 'Encaissé', 'Reste', 'En retard']}>{d.byClass.map((c) => <tr key={c.className}><Td className="font-semibold">{c.className}</Td><Td>{fmtMoney(c.invoiced)}</Td><Td>{fmtMoney(c.collected)}</Td><Td>{fmtMoney(c.outstanding)}</Td><Td className={c.overdue ? 'font-semibold text-red-700' : ''}>{fmtMoney(c.overdue)}</Td></tr>)}</Table>}</section>
        <div className="grid gap-6 lg:grid-cols-2">
          <section><h2 className="mb-2 text-lg font-bold text-navy-800">Par mode de paiement</h2>{!d.byMethod.length ? <Empty>Aucun encaissement.</Empty> : <Table head={['Mode', 'Paiements', 'Montant']}>{d.byMethod.map((m) => <tr key={m.method}><Td>{METHODS[m.method] ?? m.method}</Td><Td>{m.n}</Td><Td>{fmtMoney(m.v)}</Td></tr>)}</Table>}</section>
          <section><h2 className="mb-2 text-lg font-bold text-navy-800">Principaux restes à payer</h2>{!d.topDebtors.length ? <Empty>Aucun impayé.</Empty> : <Table head={['Élève', 'Reste', 'En retard']}>{d.topDebtors.map((x) => <tr key={x.id}><Td><Link className="font-semibold text-navy-700 underline" to={`/admin/factures/${x.id}`}>{x.student.name}</Link><div className="text-xs text-slate-500">{x.className}</div></Td><Td>{fmtMoney(x.outstanding)}</Td><Td className={x.overdue ? 'font-semibold text-red-700' : ''}>{fmtMoney(x.overdue)}</Td></tr>)}</Table>}</section>
        </div></div>}</Loadable>}
    </>
  );
}

/* ───────────── Barème des frais ───────────── */
interface Fee { id: string; label: string; kind: string; amount: number; optional: boolean; active: boolean; levelName: string | null }
/** Taux FCFA/Pi et activation du paiement en Pi, par établissement (décision de la direction, tracée dans le journal d'audit). */
export function PiSettings({ schoolId }: { schoolId: string }) {
  const { can } = useAuth(); const edit = can('finance.adjust');
  const st = useAsync(() => api<{ enabled: boolean; rateFcfa: number | null; unit?: string; network: string; apiKeyConfigured: boolean; surface: string }>(`/pi/settings?schoolId=${schoolId}`), [schoolId]);
  const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const save = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setErr(''); setOk(''); const f = new FormData(e.currentTarget); const rate = Number(f.get('rate'));
    try { await api('/pi/settings', { method: 'PUT', body: { schoolId, enabled: f.get('enabled') === 'on', rateFcfa: rate > 0 ? Math.trunc(rate) : null } }); setOk('Réglages enregistrés.'); st.reload(); } catch (x) { setErr(errMsg(x)); } };
  const d = st.data;
  return (
    <Card className="mb-5"><h3 className="mb-1 font-bold text-navy-800">Paiement en Pi Network</h3>
      <p className="mb-3 text-sm text-slate-600">Le parent voit le montant en Pi calculé avec le taux ci-dessous, fixé par l'établissement (à faire valider par la direction et la comptabilité). Les paiements sont <b>réels</b> (Pi Mainnet).{d && !d.apiKeyConfigured && d.surface !== 'backoffice' && <span className="text-amber-700"> — clé API Pi non configurée sur le serveur</span>}.</p>
      {err && <div className="mb-2"><Alert>{err}</Alert></div>}{ok && <div className="mb-2"><Alert kind="success">{ok}</Alert></div>}
      <Loadable loading={st.loading} error={st.error} retry={st.reload}>{d && <form onSubmit={save} className="flex flex-wrap items-end gap-3" key={`${d.enabled}-${d.rateFcfa}`}>
        {d.unit === 'PI' ? <p className="max-w-sm text-sm text-slate-600">Phase de test : les tarifs sont saisis directement en Pi, aucun taux n'est utilisé.</p> : <Field label="1 Pi vaut (FCFA)"><Input name="rate" type="number" min={1} step={1} defaultValue={d.rateFcfa ?? ''} disabled={!edit} /></Field>}
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={d.enabled} disabled={!edit} className="h-5 w-5" />Activer le paiement en Pi</label>
        {edit ? <Button type="submit">Enregistrer</Button> : <span className="text-xs text-slate-500">Réservé à la direction.</span>}
      </form>}</Loadable></Card>
  );
}

/** Modification directe d'un montant du barème (les factures déjà émises ne changent jamais). */
function AmountCell({ fee, onSaved }: { fee: { id: string; label: string; amount: number }; onSaved: () => void }) {
  const [edit, setEdit] = useState(false); const [err, setErr] = useState('');
  const save = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setErr(''); const v = Number(new FormData(e.currentTarget).get('amount'));
    try { await api(`/finance/fees/${fee.id}`, { method: 'PATCH', body: { amount: v } }); setEdit(false); onSaved(); } catch (x) { setErr(errMsg(x)); } };
  if (!edit) return <button className="rounded-lg px-2 py-1 text-left hover:bg-slate-100" onClick={() => setEdit(true)} aria-label={`Modifier le montant de ${fee.label}`}>{fmtMoney(fee.amount)} <span className="text-xs text-navy-700 underline">modifier</span></button>;
  return <form onSubmit={save} className="flex items-center gap-1"><Input name="amount" type="number" min={0} step={1} defaultValue={fee.amount} autoFocus className="!w-24 !py-1" aria-label="Nouveau montant" /><Button type="submit" size="sm">OK</Button><Button type="button" size="sm" variant="ghost" onClick={() => setEdit(false)}>×</Button>{err && <span className="text-xs text-red-700">{err}</span>}</form>;
}

export function FinanceFees() {
  const { schoolId } = useSchool(); const y = useYear(schoolId); const { can } = useAuth(); const w = can('finance.write');
  const fees = useAsync(() => (y.yearId ? api<{ fees: Fee[] }>(`/finance/fees?schoolId=${schoolId}&schoolYearId=${y.yearId}`) : Promise.resolve({ fees: [] as Fee[] })), [schoolId, y.yearId]);
  const lv = useAsync(() => api<{ levels: { id: string; name: string }[] }>(`/structure/levels?schoolId=${schoolId}`), [schoolId]);
  const [err, setErr] = useState('');
  const add = async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); setErr(''); const form = e.currentTarget; const f = new FormData(form);
    try { await api('/finance/fees', { body: { schoolId, schoolYearId: y.yearId, levelId: f.get('level') || null, label: f.get('label'), kind: f.get('kind'), amount: Number(f.get('amount')), optional: f.get('optional') === 'on' } }); form.reset(); fees.reload(); } catch (x) { setErr(errMsg(x)); } };
  const del = async (id: string) => { setErr(''); try { await api(`/finance/fees/${id}`, { method: 'DELETE' }); fees.reload(); } catch (x) { setErr(errMsg(x)); } };
  const toggle = async (f: Fee) => { try { await api(`/finance/fees/${f.id}`, { method: 'PATCH', body: { active: !f.active } }); fees.reload(); } catch (x) { setErr(errMsg(x)); } };
  return (
    <>
      <Header title="Barème des frais" sub="Frais appliqués automatiquement à chaque élève inscrit, selon son niveau. Les frais facultatifs ne sont jamais ajoutés d'office." y={y} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}
      {w && y.yearId && <Card><form onSubmit={add} className="grid gap-3 sm:grid-cols-6 sm:items-end">
        <div className="sm:col-span-2"><Field label="Intitulé"><Input name="label" required minLength={2} placeholder="ex. Scolarité annuelle" /></Field></div>
        <Field label="Niveau"><Select name="level" defaultValue=""><option value="">Tous les niveaux</option>{lv.data?.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="Type"><Select name="kind" defaultValue="SCOLARITE">{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label={`Montant (${unitName()})`}><Input name="amount" type="number" min={0} step={unitName() === 'Pi' ? 1 : 500} required /></Field>
        <Button type="submit"><Plus className="h-4 w-4" />Ajouter</Button>
        <label className="flex items-center gap-2 text-sm sm:col-span-6"><input type="checkbox" name="optional" className="h-5 w-5" />Frais facultatif (cantine, transport… : à ajouter à la main sur une facture)</label></form></Card>}
      <div className="mt-5"><Loadable loading={fees.loading || y.loading} error={fees.error} retry={fees.reload}>{!fees.data?.fees.length ? <Empty>Aucun frais configuré pour cette année.</Empty> :
        <Table head={['Intitulé', 'Niveau', 'Type', 'Montant', 'État', '']}>{fees.data.fees.map((f) => <tr key={f.id} className={f.active ? '' : 'opacity-50'}><Td className="font-semibold">{f.label}{f.optional && <span className="ml-2 text-xs font-normal text-slate-500">(facultatif)</span>}</Td><Td>{f.levelName ?? 'Tous'}</Td><Td>{KINDS[f.kind]}</Td><Td>{w ? <AmountCell fee={f} onSaved={fees.reload} /> : fmtMoney(f.amount)}</Td>
          <Td>{w ? <button className="text-sm text-navy-700 underline" onClick={() => toggle(f)}>{f.active ? 'Actif' : 'Désactivé'}</button> : f.active ? 'Actif' : 'Désactivé'}</Td>
          <Td>{w && <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => del(f.id)} aria-label={`Supprimer ${f.label}`}><Trash2 className="h-4 w-4" /></button>}</Td></tr>)}</Table>}</Loadable></div>
    </>
  );
}

/* ───────────── Factures ───────────── */
export function FinanceInvoices() {
  const { schoolId } = useSchool(); const y = useYear(schoolId); const { can } = useAuth(); const w = can('finance.write');
  const [status, setStatus] = useState(''); const [overdue, setOverdue] = useState(false); const [term, setTerm] = useState(''); const [classId, setClassId] = useState(''); const [order, setOrder] = useState('');
  const qs = `schoolId=${schoolId}&schoolYearId=${y.yearId}${status ? `&status=${status}` : ''}${overdue ? '&overdue=1' : ''}${term.trim() ? `&q=${encodeURIComponent(term.trim())}` : ''}${classId ? `&classId=${classId}` : ''}${order ? `&order=${order}` : ''}`;
  const list = useAsync(() => (y.yearId ? api<{ invoices: InvRow[] }>(`/finance/invoices?${qs}`) : Promise.resolve({ invoices: [] as InvRow[] })), [qs]);
  const classes = useAsync(() => (y.yearId ? api<{ classes: { id: string; name: string }[] }>(`/structure/classes?schoolId=${schoolId}&schoolYearId=${y.yearId}`) : Promise.resolve({ classes: [] })), [schoolId, y.yearId]);
  const [sel, setSel] = useState<Set<string>>(new Set()); const [err, setErr] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const rows = list.data?.invoices ?? []; const drafts = rows.filter((r) => r.status === 'BROUILLON');
  const run = async (fn: () => Promise<string>) => { setErr(''); setMsg(''); setBusy(true); try { setMsg(await fn()); setSel(new Set()); list.reload(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  const generate = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); return run(async () => { const r = await api<{ created: number; skipped: number }>('/finance/invoices/generate', { body: { classId: f.get('class'), dueDate: f.get('due') || undefined } }); return `${r.created} brouillon(s) créé(s)${r.skipped ? `, ${r.skipped} élève(s) déjà facturé(s)` : ''}.`; }); };
  const issue = (ids: string[]) => run(async () => { const r = await api<{ issued: number; results: { ok: boolean; error?: string }[] }>('/finance/invoices/issue', { body: { invoiceIds: ids } }); const bad = r.results.filter((x) => !x.ok).length; return `${r.issued} facture(s) émise(s) — les parents sont prévenus${bad ? ` ; ${bad} non émise(s)` : ''}.`; });
  const toggle = (id: string) => { const n = new Set(sel); n.has(id) ? n.delete(id) : n.add(id); setSel(n); };
  return (
    <>
      <Header title="Factures" y={y} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}{msg && <div className="mb-4"><Alert kind="success">{msg}</Alert></div>}
      {w && y.yearId && <Card className="mb-5"><h2 className="mb-3 font-bold text-navy-800">Générer les factures d'une classe</h2>
        <form onSubmit={generate} className="grid gap-3 sm:grid-cols-4 sm:items-end"><Field label="Classe"><Select name="class" required defaultValue=""><option value="" disabled>Choisir…</option>{classes.data?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Date limite de paiement" hint="Facultative"><Input name="due" type="date" /></Field><Button type="submit" busy={busy}><FilePlus2 className="h-4 w-4" />Générer en brouillon</Button></form>
        <p className="mt-2 text-xs text-slate-500">Les brouillons ne sont pas visibles des parents. Vérifiez-les, puis émettez-les : la facture reçoit alors son numéro et ne peut plus être modifiée.</p></Card>}
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6 sm:items-end">
        <div className="sm:col-span-2"><Field label="Recherche"><Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Nom, matricule ou n° de facture" /></Field></div>
        <OrderSelect value={order} onChange={setOrder} />
        <Field label="Classe"><Select value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">Toutes</option>{classes.data?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Statut"><Select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tous</option>{['BROUILLON', 'EMISE', 'PARTIELLE', 'PAYEE', 'ANNULEE'].map((s) => <option key={s} value={s}>{s === 'BROUILLON' ? 'Brouillon' : s === 'EMISE' ? 'Émise' : s === 'PARTIELLE' ? 'Partielle' : s === 'PAYEE' ? 'Payée' : 'Annulée'}</option>)}</Select></Field>
        <label className="flex min-h-[44px] items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />En retard seulement</label></div>
      {w && drafts.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2"><Button variant="gold" busy={busy} disabled={!sel.size} onClick={() => issue([...sel])}><Send className="h-4 w-4" />Émettre la sélection ({sel.size})</Button>
        <Button variant="ghost" onClick={() => setSel(new Set(drafts.map((d) => d.id)))}>Sélectionner tous les brouillons ({drafts.length})</Button></div>}
      <Loadable loading={list.loading || y.loading} error={list.error} retry={list.reload}>{!rows.length ? <Empty>Aucune facture pour ces critères.</Empty> :
        <Table head={['', 'N°', 'Élève', 'Classe', 'Statut', 'Total', 'Reste', 'Échéance']}>{rows.map((r) => <tr key={r.id}>
          <Td>{r.status === 'BROUILLON' && w ? <input type="checkbox" className="h-5 w-5" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Sélectionner ${r.student.name}`} /> : null}</Td>
          <Td className="font-mono text-xs">{r.number ?? '—'}</Td><Td><Link className="font-semibold text-navy-700 underline" to={`/admin/factures/${r.id}`}>{r.student.name}</Link><div className="text-xs text-slate-500">{r.student.matricule}</div></Td><Td>{r.className ?? '—'}</Td>
          <Td><Badge code={r.overdue > 0 ? 'RETARD' : r.status} /></Td><Td>{fmtMoney(r.total)}</Td><Td className={r.overdue ? 'font-semibold text-red-700' : ''}>{r.status === 'BROUILLON' || r.status === 'ANNULEE' ? '—' : fmtMoney(r.outstanding)}</Td><Td>{fmtDay(r.effectiveDueDate)}</Td></tr>)}</Table>}</Loadable>
    </>
  );
}

/* ───────────── Fiche facture ───────────── */
interface Detail { invoice: InvRow & { year: string }; notes: string | null; cancelReason: string | null;
  items: { id: string; label: string; kind: string; amount: number }[];
  payments: { id: string; reference: string; paidAt: string; method: string; amount: number; status: string; externalRef: string | null; reverseReason: string | null }[];
  discounts: { id: string; type: string; value: number; amount: number; reason: string; revokedAt: string | null; revokeReason: string | null }[];
  installments: { id: string; dueDate: string; effectiveDate: string; amount: number }[];
  moratoriums: { id: string; amount: number; reason: string; oldDueDate: string; newDueDate: string; status: string; effectiveStatus: string }[];
  ledger: { id: string; kind: string; amount: number; createdAt: string }[] }
const LEDGER: Record<string, string> = { DEBIT: 'Facturation', CREDIT: 'Paiement', REMISE: 'Remise', REMBOURSEMENT: 'Annulation de paiement', CORRECTION: 'Correction' };

export function FinanceInvoice() {
  const { id } = useParams(); const nav = useNavigate(); const { can } = useAuth();
  const d = useAsync(() => api<Detail>(`/finance/invoices/${id}`), [id]);
  const [err, setErr] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('ESPECES');
  const act = async (fn: () => Promise<unknown>, ok: string) => { setErr(''); setMsg(''); setBusy(true); try { await fn(); setMsg(ok); d.reload(); } catch (e) { setErr(errMsg(e)); throw e; } finally { setBusy(false); } };
  const guard = (fn: () => Promise<void>) => fn().catch(() => undefined);
  return (
    <>
      <Link to="/admin/factures" className="mb-3 inline-block text-sm text-navy-700 underline">← Factures</Link>
      <Loadable loading={d.loading} error={d.error} retry={d.reload}>{d.data && (() => {
        const x = d.data; const inv = x.invoice; const open = inv.status === 'EMISE' || inv.status === 'PARTIELLE'; const draft = inv.status === 'BROUILLON';
        const pay = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
          guard(() => act(() => api(`/finance/invoices/${id}/payments`, { body: { amount: Number(f.get('amount')), method: f.get('method'), externalRef: f.get('ref') || undefined, paidAt: f.get('date') || undefined } }).then(() => form.reset()), 'Paiement enregistré : le reçu est disponible ci-dessous.')); };
        const discount = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
          guard(() => act(() => api(`/finance/invoices/${id}/discounts`, { body: { type: f.get('type'), value: Number(f.get('value')), reason: f.get('reason') } }).then(() => form.reset()), 'Remise accordée.')); };
        const plan = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); const n = Number(f.get('n')); const first = String(f.get('first'));
          const base = Math.floor(inv.total / n / 500) * 500; const arr = Array.from({ length: n }, (_, i) => { const dt = new Date(`${first}T12:00:00Z`); dt.setUTCMonth(dt.getUTCMonth() + i); return { dueDate: dt.toISOString().slice(0, 10), amount: i === n - 1 ? inv.total - base * (n - 1) : base }; });
          guard(() => act(() => api(`/finance/invoices/${id}/plan`, { method: 'PUT', body: { installments: arr } }), 'Échéancier enregistré.')); };
        const moratorium = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
          guard(() => act(() => api(`/finance/invoices/${id}/moratoriums`, { body: { planId: f.get('plan') || undefined, newDueDate: f.get('date'), reason: f.get('reason') } }).then(() => form.reset()), 'Moratoire accordé : le parent est prévenu.')); };
        return <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-extrabold text-navy-800">{inv.student.name}</h1><p className="text-slate-600">{inv.className ?? '—'} · {inv.year} · {inv.student.matricule ?? 'sans matricule'}</p><p className="mt-1 font-mono text-sm text-slate-500">{inv.number ?? 'Brouillon (pas encore de numéro)'}</p></div>
            <Badge code={inv.overdue > 0 ? 'RETARD' : inv.status} /></div>
          {err && <Alert>{err}</Alert>}{msg && <Alert kind="success">{msg}</Alert>}
          {inv.overdue > 0 && <Alert>{fmtMoney(inv.overdue)} en retard de paiement.</Alert>}
          {inv.status === 'ANNULEE' && <Alert kind="info">Facture annulée{x.cancelReason ? ` : ${x.cancelReason}` : ''}.</Alert>}
          <div className="grid gap-4 sm:grid-cols-3"><Kpi label="Total" value={fmtMoney(inv.total)} /><Kpi label="Déjà réglé" value={fmtMoney(inv.paid)} tone="text-success-700" /><Kpi label="Reste à payer" value={fmtMoney(inv.outstanding)} tone={inv.outstanding ? 'text-amber-700' : 'text-slate-700'} /></div>
          <Card><h2 className="mb-2 font-bold text-navy-800">Détail de la facture</h2><ul className="divide-y divide-slate-100">{x.items.map((i) => <li key={i.id} className="flex justify-between py-2"><span>{i.label} <span className="text-xs text-slate-500">({KINDS[i.kind] ?? i.kind})</span></span><b>{fmtMoney(i.amount)}</b></li>)}</ul>
            <p className="mt-2 text-sm text-slate-600">Date limite : <b>{fmtDay(inv.effectiveDueDate)}</b></p>
            {draft && can('finance.write') && <div className="mt-3 flex gap-2"><Button variant="gold" busy={busy} onClick={() => guard(() => act(() => api('/finance/invoices/issue', { body: { invoiceIds: [id] } }), 'Facture émise.'))}><Send className="h-4 w-4" />Émettre</Button>
              <Button variant="ghost" onClick={() => api(`/finance/invoices/${id}`, { method: 'DELETE' }).then(() => nav('/admin/factures')).catch((e) => setErr(errMsg(e)))}><Trash2 className="h-4 w-4" />Supprimer le brouillon</Button></div>}</Card>

          {open && can('finance.write') && <Card><h2 className="mb-3 font-bold text-navy-800">Encaisser un paiement</h2>
            <form onSubmit={pay} className="grid gap-3 sm:grid-cols-5 sm:items-end"><Field label={`Montant (${unitName()})`} hint={`Max. ${fmtMoney(inv.outstanding)}`}><Input name="amount" type="number" min={1} max={inv.outstanding} required defaultValue={inv.outstanding} /></Field>
              <Field label="Mode"><Select name="method" value={method} onChange={(e) => setMethod(e.target.value)}>{['ESPECES', 'VIREMENT', 'MOBILE_MONEY', 'AUTRE'].map((m) => <option key={m} value={m}>{METHODS[m]}</option>)}</Select></Field>
              <Field label={method === 'VIREMENT' || method === 'MOBILE_MONEY' ? 'Référence (obligatoire)' : 'Référence'}><Input name="ref" required={method === 'VIREMENT' || method === 'MOBILE_MONEY'} minLength={3} /></Field>
              <Field label="Date du paiement"><Input name="date" type="date" max={today()} defaultValue={today()} /></Field><Button type="submit" busy={busy}><Receipt className="h-4 w-4" />Enregistrer</Button></form></Card>}

          <Card><h2 className="mb-2 font-bold text-navy-800">Paiements</h2>{!x.payments.length ? <p className="text-slate-600">Aucun paiement.</p> : <ul className="divide-y divide-slate-100">{x.payments.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><b className="font-mono text-sm">{p.reference}</b> · {fmtDay(p.paidAt)} · {METHODS[p.method]}{p.externalRef ? ` (${p.externalRef})` : ''}{p.status !== 'CONFIRME' && <span className="ml-2"><Badge code="REMBOURSE" /> <span className="text-xs text-slate-500">{p.reverseReason}</span></span>}</span>
            <span className="flex flex-wrap items-center gap-2"><b className={p.status !== 'CONFIRME' ? 'line-through text-slate-400' : ''}>{fmtMoney(p.amount)}</b>
              <a className="inline-flex items-center gap-1 text-sm font-semibold text-navy-700 underline" href={`/api/finance/payments/${p.id}/receipt`} target="_blank" rel="noreferrer"><Download className="h-4 w-4" />Reçu</a>
              {p.status === 'CONFIRME' && can('finance.adjust') && <ReasonAction label="Annuler" variant="danger" onSubmit={(reason) => act(() => api(`/finance/payments/${p.id}/reverse`, { body: { reason } }), 'Paiement annulé par écriture corrective.')} />}</span></li>)}</ul>}</Card>

          {(x.discounts.length > 0 || (open && can('discounts.grant'))) && <Card><h2 className="mb-2 font-bold text-navy-800">Remises</h2>
            {x.discounts.map((r) => <p key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-1"><span className={r.revokedAt ? 'text-slate-400 line-through' : ''}>{r.type === 'POURCENTAGE' ? `${r.value} %` : fmtMoney(r.value)} → <b>{fmtMoney(r.amount)}</b> — {r.reason}</span>
              {!r.revokedAt && can('discounts.grant') && <ReasonAction label="Révoquer" onSubmit={(reason) => act(() => api(`/finance/discounts/${r.id}/revoke`, { body: { reason } }), 'Remise révoquée.')} />}</p>)}
            {open && can('discounts.grant') && <form onSubmit={discount} className="mt-3 grid gap-3 sm:grid-cols-5 sm:items-end"><Field label="Type"><Select name="type" defaultValue="POURCENTAGE"><option value="POURCENTAGE">Pourcentage</option><option value="MONTANT">Montant fixe</option></Select></Field>
              <Field label="Valeur"><Input name="value" type="number" min={1} required /></Field><div className="sm:col-span-2"><Field label="Motif (obligatoire)"><Input name="reason" required minLength={5} placeholder="ex. Fratrie, bourse…" /></Field></div><Button type="submit" busy={busy}>Accorder</Button></form>}</Card>}

          {open && <Card><h2 className="mb-2 font-bold text-navy-800">Échéancier et délais</h2>
            {x.installments.length > 0 && <Table head={['Échéance', 'Montant', 'Date effective']}>{x.installments.map((p) => <tr key={p.id}><Td>{fmtDay(p.dueDate)}</Td><Td>{fmtMoney(p.amount)}</Td><Td className={p.effectiveDate !== p.dueDate ? 'font-semibold text-amber-700' : ''}>{fmtDay(p.effectiveDate)}</Td></tr>)}</Table>}
            {can('finance.write') && <form onSubmit={plan} className="mt-3 grid gap-3 sm:grid-cols-4 sm:items-end"><Field label="Nombre d'échéances (mensuelles)"><Select name="n" defaultValue="3">{[2, 3, 4, 6, 9, 10].map((n) => <option key={n} value={n}>{n}</option>)}</Select></Field><Field label="Première échéance"><Input name="first" type="date" required /></Field><Button type="submit" variant="ghost" busy={busy}>{x.installments.length ? 'Remplacer l\'échéancier' : 'Créer l\'échéancier'}</Button></form>}
            {x.moratoriums.length > 0 && <ul className="mt-4 space-y-1 text-sm">{x.moratoriums.map((m) => <li key={m.id} className="flex flex-wrap items-center justify-between gap-2"><span><Badge code={m.effectiveStatus === 'ACTIF' ? 'EN_COURS_EXAMEN' : m.effectiveStatus === 'ANNULE' ? 'ARCHIVE' : m.effectiveStatus === 'RESPECTE' ? 'ACCEPTE' : 'REFUSE'} label={{ ACTIF: 'Actif', ANNULE: 'Annulé', RESPECTE: 'Respecté', ECHU: 'Échu' }[m.effectiveStatus]} /> {fmtDay(m.oldDueDate)} → <b>{fmtDay(m.newDueDate)}</b> · {fmtMoney(m.amount)} — {m.reason}</span>
              {m.status === 'ACTIF' && can('moratoriums.grant') && <Button size="sm" variant="ghost" onClick={() => guard(() => act(() => api(`/finance/moratoriums/${m.id}/cancel`, { body: {} }), 'Moratoire annulé.'))}>Annuler</Button>}</li>)}</ul>}
            {can('moratoriums.grant') && <form onSubmit={moratorium} className="mt-4 grid gap-3 sm:grid-cols-5 sm:items-end">
              <Field label="Échéance concernée"><Select name="plan" defaultValue="">{x.installments.length ? null : <option value="">Facture entière</option>}{x.installments.map((p) => <option key={p.id} value={p.id}>{fmtDay(p.effectiveDate)} ({fmtMoney(p.amount)})</option>)}</Select></Field>
              <Field label="Nouvelle date limite"><Input name="date" type="date" required /></Field><div className="sm:col-span-2"><Field label="Motif (obligatoire)"><Input name="reason" required minLength={5} /></Field></div><Button type="submit" variant="gold" busy={busy}>Accorder un moratoire</Button></form>}</Card>}

          <Card><h2 className="mb-2 font-bold text-navy-800">Journal comptable (non modifiable)</h2><ul className="divide-y divide-slate-100 text-sm">{x.ledger.map((l) => <li key={l.id} className="flex justify-between py-1.5"><span>{fmtDate(l.createdAt)} · {LEDGER[l.kind] ?? l.kind}</span><b className={['CREDIT', 'REMISE'].includes(l.kind) || (l.kind === 'CORRECTION' && l.amount < 0) ? 'text-success-700' : ''}>{['CREDIT', 'REMISE'].includes(l.kind) ? '−' : l.kind === 'CORRECTION' && l.amount < 0 ? '' : '+'}{fmtMoney(Math.abs(l.amount))}</b></li>)}{!x.ledger.length && <li className="py-2 text-slate-500">Aucune écriture : facture non émise.</li>}</ul>
            {can('finance.adjust') && open && inv.paid === 0 && <div className="mt-3"><ReasonAction label="Annuler la facture" variant="danger" onSubmit={(reason) => act(() => api(`/finance/invoices/${id}/cancel`, { body: { reason } }), 'Facture annulée.')} /></div>}</Card>
        </div>;
      })()}</Loadable>
    </>
  );
}

/* ───────────── Caisse : liste des encaissements ───────────── */
interface PayRow { id: string; reference: string; paidAt: string; method: string; status: string; amount: number; externalRef: string | null; invoiceId: string; invoiceNumber: string | null; student: string; matricule: string | null; cashier: string | null }
export function FinanceCash() {
  const { schoolId } = useSchool(); const y = useYear(schoolId);
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [method, setMethod] = useState(''); const [term, setTerm] = useState('');
  const qs = `schoolId=${schoolId}&schoolYearId=${y.yearId}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}${method ? `&method=${method}` : ''}${term.trim() ? `&q=${encodeURIComponent(term.trim())}` : ''}`;
  const list = useAsync(() => (y.yearId ? api<{ payments: PayRow[] }>(`/finance/payments?${qs}`) : Promise.resolve({ payments: [] as PayRow[] })), [qs]);
  const rows = list.data?.payments ?? []; const total = rows.filter((r) => r.status === 'CONFIRME').reduce((s, r) => s + r.amount, 0);
  return (
    <>
      <Header title="Caisse" sub="Tous les encaissements, avec leurs reçus." y={y} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6 sm:items-end"><div className="sm:col-span-2"><Field label="Recherche"><Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Reçu, élève, facture, référence" /></Field></div>
        <Field label="Du"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="Au"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Mode"><Select value={method} onChange={(e) => setMethod(e.target.value)}><option value="">Tous</option>{Object.entries(METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field></div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-slate-700">{rows.length} paiement(s) · total encaissé <b className="text-success-700">{fmtMoney(total)}</b></p>
        <a href={`/api/finance/export/payments.csv?schoolId=${schoolId}&schoolYearId=${y.yearId}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 font-semibold text-navy-800 ring-1 ring-slate-300"><Download className="h-4 w-4" />Exporter (CSV)</a></div>
      <Loadable loading={list.loading || y.loading} error={list.error} retry={list.reload}>{!rows.length ? <Empty>Aucun paiement pour ces critères.</Empty> :
        <Table head={['Reçu', 'Date', 'Élève', 'Mode', 'Montant', '']}>{rows.map((r) => <tr key={r.id} className={r.status !== 'CONFIRME' ? 'opacity-60' : ''}><Td className="font-mono text-xs">{r.reference}{r.status !== 'CONFIRME' && <div><Badge code="REMBOURSE" /></div>}</Td><Td>{fmtDay(r.paidAt)}</Td>
          <Td><Link className="font-semibold text-navy-700 underline" to={`/admin/factures/${r.invoiceId}`}>{r.student}</Link><div className="text-xs text-slate-500">{r.invoiceNumber}</div></Td><Td>{METHODS[r.method]}{r.externalRef && <div className="text-xs text-slate-500">{r.externalRef}</div>}</Td>
          <Td className={`font-semibold ${r.status !== 'CONFIRME' ? 'line-through' : ''}`}>{fmtMoney(r.amount)}</Td><Td><a className="font-semibold text-navy-700 underline" href={`/api/finance/payments/${r.id}/receipt`} target="_blank" rel="noreferrer">Reçu</a></Td></tr>)}</Table>}</Loadable>
    </>
  );
}
