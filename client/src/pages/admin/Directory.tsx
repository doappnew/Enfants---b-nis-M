import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet, School, ScrollText, Wallet } from 'lucide-react';
import { api, fmtDate, fmtDay, fmtMoney } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../lib/auth';
import { SchoolSelect, useSchool } from '../../lib/school';
import { Badge, Card, Empty, Input, Loadable, PageTitle } from '../../components/ui';
import { OrderSelect } from '../../components/OrderSelect';
import { orderLabel } from '../../lib/orders';
import { ExportLinks } from './Content';
import { PiSettings } from './Finance';

const Table = ({ head, children }: { head: string[]; children: ReactNode }) => (
  <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200"><table className="w-full min-w-[560px] text-left text-sm">
    <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{head.map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead>
    <tbody className="divide-y divide-slate-100">{children}</tbody></table></div>
);
const Td = ({ children, className = '' }: { children?: ReactNode; className?: string }) => <td className={`px-4 py-3 ${className}`}>{children}</td>;

function useList<T>(kind: string, key: string, q = '', order = '') {
  const { schoolId } = useSchool();
  const r = useAsync(() => (schoolId ? api<Record<string, T[]>>(`/directory/${kind}?schoolId=${schoolId}${q ? `&q=${encodeURIComponent(q)}` : ''}${order ? `&order=${order}` : ''}`) : Promise.resolve({} as Record<string, T[]>)), [schoolId, q, order]);
  return { ...r, rows: (r.data?.[key] ?? []) as T[] };
}

export function Parents() {
  const [q, setQ] = useState(''); const [order, setOrder] = useState('');
  const l = useList<{ id: string; firstName: string; lastName: string; email: string | null; phone: string | null; piUsername: string | null; children: { id: string; name: string; class: string | null }[] }>('parents', 'parents', q, order);
  return (<>
    <PageTitle title="Parents" sub="Parents ayant un enfant dans l'établissement." action={<SchoolSelect />} />
    <div className="mb-4 grid gap-3 sm:grid-cols-2"><OrderSelect value={order} onChange={setOrder} /><Input placeholder="Nom, e-mail, nom d'utilisateur Pi ou enfant" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" className="sm:mt-6" /></div>
    <Loadable loading={l.loading} error={l.error} retry={l.reload}>{!l.rows.length ? <Empty>Aucun parent trouvé.</Empty> :
      <Table head={['Parent', 'Contact', 'Enfants']}>{l.rows.map((p) => <tr key={p.id}><Td className="font-semibold">{p.lastName} {p.firstName}</Td><Td>{p.piUsername ? `@${p.piUsername}` : p.email ?? '—'}{p.phone && <span className="block text-xs text-slate-500">{p.phone}</span>}</Td><Td>{p.children.map((c) => <span key={c.id} className="block">{c.name} <span className="text-xs text-slate-500">{c.class ?? ''}</span></span>)}</Td></tr>)}</Table>}</Loadable></>);
}

export function Teachers() {
  const [q, setQ] = useState('');
  const l = useList<{ id: string; firstName: string; lastName: string; email: string | null; speciality: string | null; classes: number; subjects: string[]; active: boolean }>('teachers', 'teachers', q);
  return (<>
    <PageTitle title="Enseignants" sub="Les comptes enseignants se créent dans « Utilisateurs » ; l'affectation aux classes se fait dans « Matières et enseignants »." action={<SchoolSelect />} />
    <div className="mb-4 max-w-sm"><Input placeholder="Nom ou spécialité" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Rechercher" /></div>
    <Loadable loading={l.loading} error={l.error} retry={l.reload}>{!l.rows.length ? <Empty>Aucun enseignant.</Empty> :
      <Table head={['Enseignant', 'Spécialité', 'Matières', 'Classes', 'Statut']}>{l.rows.map((t) => <tr key={t.id}><Td className="font-semibold">{t.lastName} {t.firstName}<span className="block text-xs font-normal text-slate-500">{t.email}</span></Td><Td>{t.speciality ?? '—'}</Td><Td>{t.subjects.join(', ') || '—'}</Td><Td>{t.classes}</Td><Td>{t.active ? 'Actif' : 'Désactivé'}</Td></tr>)}</Table>}</Loadable></>);
}

export function Discounts() {
  const [order, setOrder] = useState('');
  const l = useList<{ id: string; type: string; value: number; amount: number; reason: string; createdAt: string; revokedAt: string | null; invoiceId: string | null; invoiceNumber: string | null; student: string; order: string | null; grantedBy: string }>('discounts', 'discounts', '', order);
  return (<>
    <PageTitle title="Remises et réductions" sub="Suivi de toutes les remises. Une remise s'accorde ou se révoque depuis la facture concernée, avec un motif obligatoire." action={<SchoolSelect />} />
    <div className="mb-4 max-w-sm"><OrderSelect value={order} onChange={setOrder} /></div>
    <Loadable loading={l.loading} error={l.error} retry={l.reload}>{!l.rows.length ? <Empty>Aucune remise accordée.</Empty> :
      <Table head={['Élève', 'Facture', 'Remise', 'Motif', 'Accordée par', 'État']}>{l.rows.map((d) => <tr key={d.id}><Td className="font-semibold">{d.student}<span className="block text-xs font-normal text-slate-500">{orderLabel(d.order)}</span></Td><Td>{d.invoiceId ? <Link className="font-mono text-xs text-navy-700 underline" to={`/admin/factures/${d.invoiceId}`}>{d.invoiceNumber}</Link> : '—'}</Td><Td>{fmtMoney(d.amount)}<span className="block text-xs text-slate-500">{d.type === 'POURCENTAGE' ? `${d.value} %` : 'montant fixe'}</span></Td><Td>{d.reason}</Td><Td>{d.grantedBy}<span className="block text-xs text-slate-500">{fmtDate(d.createdAt)}</span></Td><Td>{d.revokedAt ? <Badge code="ANNULEE" label="Révoquée" /> : <Badge code="PAYEE" label="Active" />}</Td></tr>)}</Table>}</Loadable></>);
}

export function Moratoriums() {
  const [order, setOrder] = useState('');
  const l = useList<{ id: string; amount: number; reason: string; status: string; oldDueDate: string; newDueDate: string; invoiceId: string | null; invoiceNumber: string | null; student: string; order: string | null; grantedBy: string }>('moratoriums', 'moratoriums', '', order);
  return (<>
    <PageTitle title="Moratoires" sub="Reports d'échéance accordés. Un moratoire s'accorde depuis la facture concernée, avec un motif obligatoire." action={<SchoolSelect />} />
    <div className="mb-4 max-w-sm"><OrderSelect value={order} onChange={setOrder} /></div>
    <Loadable loading={l.loading} error={l.error} retry={l.reload}>{!l.rows.length ? <Empty>Aucun moratoire accordé.</Empty> :
      <Table head={['Élève', 'Facture', 'Montant', 'Ancienne → nouvelle échéance', 'Motif', 'Accordé par']}>{l.rows.map((m) => <tr key={m.id}><Td className="font-semibold">{m.student}<span className="block text-xs font-normal text-slate-500">{orderLabel(m.order)}</span></Td><Td>{m.invoiceId ? <Link className="font-mono text-xs text-navy-700 underline" to={`/admin/factures/${m.invoiceId}`}>{m.invoiceNumber}</Link> : '—'}</Td><Td>{fmtMoney(m.amount)}</Td><Td>{fmtDay(m.oldDueDate)} → <b>{fmtDay(m.newDueDate)}</b></Td><Td>{m.reason}</Td><Td>{m.grantedBy}</Td></tr>)}</Table>}</Loadable></>);
}

export function GradesOverview() {
  const [order, setOrder] = useState('');
  const l = useList<{ id: string; title: string; kind: string; period: string; date: string | null; maxScore: number; class: string; subject: string; order: string; graded: number; total: number }>('assessments', 'assessments', '', order);
  return (<>
    <PageTitle title="Notes" sub="Suivi de la saisie des notes par les enseignants. Les bulletins se valident dans « Bulletins »." action={<SchoolSelect />} />
    <div className="mb-4 max-w-sm"><OrderSelect value={order} onChange={setOrder} /></div>
    <Loadable loading={l.loading} error={l.error} retry={l.reload}>{!l.rows.length ? <Empty>Aucune évaluation saisie pour le moment.</Empty> :
      <Table head={['Évaluation', 'Classe', 'Matière', 'Période', 'Notes saisies']}>{l.rows.map((a) => <tr key={a.id}><Td className="font-semibold">{a.title}<span className="block text-xs font-normal text-slate-500">{a.date ? fmtDay(a.date) : ''} · /{a.maxScore}</span></Td><Td>{a.class}</Td><Td>{a.subject}</Td><Td>{a.period}</Td><Td><span className={a.graded < a.total ? 'font-semibold text-amber-700' : 'text-success-700'}>{a.graded} / {a.total}</span></Td></tr>)}</Table>}</Loadable></>);
}

export function ReportsHub() {
  const { schoolId } = useSchool();
  return (<>
    <PageTitle title="Rapports et exports" sub="Chaque export est contrôlé par vos droits et tracé dans le journal d'audit." action={<SchoolSelect />} />
    <div className="grid gap-4 md:grid-cols-2">
      <Card><h3 className="mb-2 flex items-center gap-2 font-bold text-navy-800"><FileSpreadsheet className="h-5 w-5" />Élèves</h3><ExportLinks items={[{ href: `students.xlsx?schoolId=${schoolId}`, label: 'Excel' }, { href: `students.pdf?schoolId=${schoolId}`, label: 'PDF' }]} /></Card>
      <Card><h3 className="mb-2 flex items-center gap-2 font-bold text-navy-800"><Wallet className="h-5 w-5" />Finances</h3><ExportLinks items={[{ href: `finance.xlsx?schoolId=${schoolId}`, label: 'Excel' }, { href: `finance.pdf?schoolId=${schoolId}`, label: 'PDF' }]} /></Card>
      <Card><h3 className="mb-2 flex items-center gap-2 font-bold text-navy-800"><ScrollText className="h-5 w-5" />Présences</h3><ExportLinks items={[{ href: `attendance.xlsx?schoolId=${schoolId}`, label: 'Excel' }]} /></Card>
      <Card><h3 className="mb-2 font-bold text-navy-800">Bulletins</h3><Link className="font-semibold text-navy-700 underline" to="/admin/bulletins">Ouvrir les bulletins</Link></Card>
    </div></>);
}

export function SettingsHub() {
  const { schoolId } = useSchool(); const { can } = useAuth();
  const items: [string, string, string, ReactNode][] = [
    ['/admin/etablissements', 'Établissements', "Adresse, horaires, carte, présentation, documents exigés à l'inscription.", <School key="s" className="h-5 w-5" />],
    ['/admin/frais', 'Barème des frais', 'Tarifs par niveau (Pi en phase de test).', <Wallet key="w" className="h-5 w-5" />],
    ['/admin/annees', 'Années et périodes', "Années scolaires, périodes d'évaluation, calcul des moyennes.", <ScrollText key="y" className="h-5 w-5" />],
  ];
  return (<>
    <PageTitle title="Paramètres" sub="Réglages de l'établissement et de la plateforme." action={<SchoolSelect />} />
    {can('finance.read') && schoolId && <PiSettings schoolId={schoolId} />}
    <div className="grid gap-3 md:grid-cols-3">{items.map(([to, t, d, i]) => <Link key={to} to={to} className="card-lift rounded-2xl bg-white p-4 ring-1 ring-slate-200"><span className="text-navy-700">{i}</span><b className="mt-1 block text-navy-800">{t}</b><span className="text-sm text-slate-600">{d}</span></Link>)}</div></>);
}
