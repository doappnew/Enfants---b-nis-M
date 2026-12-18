import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download as DownloadIcon, Baby, Plus, FileText, Upload, Trash2, Download, CheckCircle2, Clock } from 'lucide-react';
import { api, errMsg, fmtDate, fmtDay, fmtMoney, unitName } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../lib/auth';
import { Alert, Badge, Button, Card, Empty, Field, Input, Loadable, PageTitle, Select, Textarea } from '../../components/ui';
import { t } from '../../i18n';
import { fmtPi, loadConfig, piAmount, piPay } from '../../lib/pi';

interface Child { id: string; matricule: string | null; firstName: string; lastName: string; birthDate: string; status: string; schoolName: string | null; className: string | null; photoUrl: string | null; relationship: string }
interface App { id: string; status: string; statusLabel: string; staffNote: string | null; studentId: string; studentName: string; schoolName: string; levelName: string; year: string; submittedAt: string | null; previousSchool: string | null; previousLevel: string | null; previousYear: string | null }

export function ParentHome() {
  const { me } = useAuth();
  const kids = useAsync(() => api<{ children: Child[] }>('/students/mine'));
  const apps = useAsync(() => api<{ applications: App[] }>('/applications/mine'));
  const [sel, setSel] = useState('');
  const list = kids.data?.children ?? [];
  const child = list.find((c) => c.id === sel) ?? list[0];
  const childApps = (apps.data?.applications ?? []).filter((a) => a.studentId === child?.id);
  return (
    <>
      <PageTitle title={`Bonjour ${me?.user.firstName}`} sub="Voici le suivi de vos enfants." />
      <Loadable loading={kids.loading || apps.loading} error={kids.error || apps.error} retry={() => { kids.reload(); apps.reload(); }}>
        {!list.length ? (
          <Card className="text-center"><Baby className="mx-auto h-12 w-12 text-gold-600" /><h2 className="mt-3 text-xl font-bold text-navy-800">Commencez par ajouter votre enfant</h2><p className="mx-auto mt-1 max-w-md text-slate-600">Une fois votre enfant ajouté, vous pourrez déposer une demande d'inscription et suivre son dossier.</p><Link to="/parent/enfants"><Button className="mt-4"><Plus className="h-4 w-4" />Ajouter un enfant</Button></Link></Card>
        ) : (
          <div className="space-y-5">
            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Choisir un enfant">
              {list.map((c) => <button key={c.id} role="tab" aria-selected={c.id === child?.id} onClick={() => setSel(c.id)} className={`shrink-0 rounded-full px-5 py-2.5 font-semibold ring-1 transition ${c.id === child?.id ? 'bg-navy-800 text-white ring-navy-800' : 'bg-white text-navy-800 ring-slate-300 hover:bg-navy-50'}`}>{c.firstName}</button>)}
            </div>
            {child && <>
              <Card className="rise">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-navy-50 text-2xl font-extrabold text-navy-700">{child.photoUrl ? <img src={child.photoUrl} alt="" className="h-16 w-16 rounded-2xl object-cover" /> : child.firstName[0]}</div>
                  <div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold text-navy-800">{child.firstName} {child.lastName}</h2><p className="text-slate-600">Né(e) le {fmtDate(child.birthDate)}</p></div>
                  <Badge code={child.status} label={t(`student.${child.status}`)} />
                </div>
                <dl className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div><dt className="text-xs font-semibold uppercase text-slate-500">Matricule</dt><dd className="font-semibold">{child.matricule ?? '—'}</dd></div>
                  <div><dt className="text-xs font-semibold uppercase text-slate-500">Établissement</dt><dd className="font-semibold">{child.schoolName ?? '—'}</dd></div>
                  <div><dt className="text-xs font-semibold uppercase text-slate-500">Classe</dt><dd className="font-semibold">{child.className ?? '—'}</dd></div>
                </dl>
              </Card>
              <Card>
                <h3 className="mb-3 font-bold text-navy-800">Dossier d'inscription</h3>
                {childApps.length ? <ul className="space-y-2">{childApps.map((a) => <li key={a.id}><Link to={`/parent/inscriptions/${a.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 ring-1 ring-slate-200 hover:bg-slate-50"><span>{a.schoolName} · {a.levelName} · {a.year}</span><Badge code={a.status} label={a.statusLabel} /></Link></li>)}</ul>
                  : <Empty>Aucune demande pour cet enfant. <Link className="font-semibold text-navy-700 underline" to="/parent/inscriptions/nouvelle">Déposer une demande</Link></Empty>}
              </Card>
              {child.status === 'ACTIF' && <ChildFollow childId={child.id} />}
              <Card className="bg-navy-50 ring-navy-100">
                <h3 className="mb-2 font-bold text-navy-800">Bientôt dans votre espace</h3>
                <p className="text-slate-700">Le paiement en ligne (dont Pi Network) et la messagerie arriveront dans les prochaines versions.</p>
              </Card>
            </>}
          </div>
        )}
      </Loadable>
    </>
  );
}

export function Children() {
  const kids = useAsync(() => api<{ children: Child[] }>('/students/mine'));
  const [adding, setAdding] = useState(false); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      await api('/students/mine', { body: { firstName: f.get('firstName'), lastName: f.get('lastName'), birthDate: f.get('birthDate'), gender: f.get('gender') || undefined, birthPlace: f.get('birthPlace') || undefined, relationship: f.get('relationship'), photoConsent: f.get('photoConsent') === 'on', mediaConsent: f.get('mediaConsent') === 'on' } });
      setAdding(false); kids.reload();
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  const consent = async (c: Child & { photoConsent?: boolean }, field: string, v: boolean) => { try { await api(`/students/mine/${c.id}`, { method: 'PATCH', body: { [field]: v } }); kids.reload(); } catch (x) { alert(errMsg(x)); } };
  return (
    <>
      <PageTitle title="Mes enfants" action={!adding && <Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Ajouter un enfant</Button>} />
      {adding && (
        <Card className="mb-5"><form onSubmit={add} className="space-y-4">
          <h2 className="font-bold text-navy-800">Nouvel enfant</h2>{err && <Alert>{err}</Alert>}
          <div className="grid gap-3 sm:grid-cols-2"><Field label="Prénom"><Input name="firstName" required /></Field><Field label="Nom"><Input name="lastName" required /></Field>
            <Field label="Date de naissance"><Input name="birthDate" type="date" required max={new Date().toISOString().slice(0, 10)} /></Field><Field label="Lieu de naissance"><Input name="birthPlace" /></Field>
            <Field label="Sexe"><Select name="gender" defaultValue=""><option value="">—</option><option value="F">Fille</option><option value="M">Garçon</option></Select></Field>
            <Field label="Votre lien avec l'enfant"><Select name="relationship" defaultValue="PARENT"><option value="PARENT">Parent</option><option value="TUTEUR">Tuteur / tutrice</option></Select></Field></div>
          <label className="flex items-start gap-3"><input type="checkbox" name="photoConsent" className="mt-1 h-5 w-5" /><span className="text-sm">J'autorise l'école à afficher la photo de mon enfant dans mon espace parent.</span></label>
          <label className="flex items-start gap-3"><input type="checkbox" name="mediaConsent" className="mt-1 h-5 w-5" /><span className="text-sm">J'autorise la publication de photos/vidéos de mon enfant sur les supports publics de l'école (modifiable à tout moment).</span></label>
          <div className="flex gap-3"><Button type="submit" busy={busy}>{t('common.save')}</Button><Button type="button" variant="ghost" onClick={() => setAdding(false)}>{t('common.cancel')}</Button></div>
        </form></Card>
      )}
      <Loadable loading={kids.loading} error={kids.error} retry={kids.reload}>
        {!kids.data?.children.length ? <Empty>Vous n'avez pas encore ajouté d'enfant.</Empty> : (
          <div className="grid gap-4 md:grid-cols-2">
            {kids.data.children.map((c) => (
              <Card key={c.id}>
                <div className="flex items-start justify-between gap-2"><div><h3 className="text-lg font-bold text-navy-800">{c.firstName} {c.lastName}</h3><p className="text-sm text-slate-600">Né(e) le {fmtDate(c.birthDate)}</p></div><Badge code={c.status} label={t(`student.${c.status}`)} /></div>
                <p className="mt-2 text-sm text-slate-600">{c.schoolName ? `${c.schoolName}${c.className ? ' · ' + c.className : ''}` : 'Pas encore rattaché à un établissement'}</p>
                <div className="mt-3 flex flex-wrap gap-2 text-sm">
                  <button className="rounded-lg px-3 py-2 ring-1 ring-slate-300 hover:bg-slate-50" onClick={() => consent(c, 'mediaConsent', false)}>Retirer l'autorisation de publication</button>
                  <Link className="rounded-lg bg-navy-800 px-3 py-2 font-semibold text-white" to="/parent/inscriptions/nouvelle">Inscrire</Link>
                </div>
              </Card>
            ))}
          </div>
        )}
      </Loadable>
    </>
  );
}

interface ReqDoc { kind: string; label: string; required: boolean; hint?: string }
interface Opts { school: { id: string; name: string }; requiredDocuments: string[]; requirements: Record<string, { documents: ReqDoc[]; previousSchool: boolean }>; levels: { id: string; order: string; name: string }[]; years: { id: string; label: string; current: boolean }[]; classes: { id: string; name: string; levelId: string; schoolYearId: string }[] }

export function NewApplication() {
  const nav = useNavigate();
  const kids = useAsync(() => api<{ children: Child[] }>('/students/mine'));
  const schools = useAsync(() => api<{ schools: { id: string; name: string }[] }>('/public/schools'));
  const [schoolId, setSchoolId] = useState(''); const [levelId, setLevelId] = useState(''); const [yearId, setYearId] = useState('');
  const opts = useAsync(() => (schoolId ? api<Opts>(`/public/schools/${schoolId}/enrollment-options`) : Promise.resolve(null)), [schoolId]);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const o = opts.data;
  const year = yearId || o?.years.find((y) => y.current)?.id || o?.years[0]?.id || '';
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const r = await api<{ application: { id: string } }>('/applications/mine', { body: { studentId: f.get('studentId'), schoolId, schoolYearId: year, levelId, requestedClassId: f.get('classId') || undefined, parentNote: f.get('note') || undefined, previousSchool: f.get('previousSchool') || undefined, previousLevel: f.get('previousLevel') || undefined, previousYear: f.get('previousYear') || undefined } });
      nav(`/parent/inscriptions/${r.application.id}`);
    } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  const grouped = Object.entries((o?.levels ?? []).reduce<Record<string, Opts['levels']>>((m, l) => { (m[l.order] ??= []).push(l); return m; }, {}));
  return (
    <>
      <PageTitle title="Nouvelle demande d'inscription" sub="Étape 1 sur 2 : choisissez l'enfant, l'établissement et le niveau." />
      <Loadable loading={kids.loading || schools.loading} error={kids.error || schools.error} retry={() => { kids.reload(); schools.reload(); }}>
        {!kids.data?.children.length ? <Alert kind="info">Ajoutez d'abord votre enfant dans <Link className="underline" to="/parent/enfants">Mes enfants</Link>.</Alert> : (
          <Card><form onSubmit={submit} className="space-y-4">
            <Alert kind="info"><b>Avant de commencer :</b> choisissez l'établissement, l'année et le niveau. Après l'envoi, vous pourrez joindre l'acte de naissance, la photo d'identité et, si l'enfant était déjà scolarisé, son dernier bulletin. <Link className="font-semibold underline" to="/admission">Voir le détail et les frais</Link>.</Alert>
            {err && <Alert>{err}</Alert>}
            <Field label="Enfant"><Select name="studentId" required defaultValue="">{<option value="" disabled>Choisir…</option>}{kids.data.children.map((c) => <option key={c.id} value={c.id}>{c.firstName} {c.lastName}</option>)}</Select></Field>
            <Field label="Établissement"><Select required value={schoolId} onChange={(e) => { setSchoolId(e.target.value); setLevelId(''); setYearId(''); }}><option value="" disabled>Choisir…</option>{schools.data?.schools.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
            {schoolId && <Loadable loading={opts.loading} error={opts.error} retry={opts.reload}>{o && <>
              <Field label="Année scolaire"><Select value={year} onChange={(e) => setYearId(e.target.value)} required>{o.years.map((y) => <option key={y.id} value={y.id}>{y.label}</option>)}</Select></Field>
              {!o.years.length && <Alert kind="info">Cet établissement n'a pas encore ouvert les inscriptions.</Alert>}
              <Field label="Niveau demandé"><Select required value={levelId} onChange={(e) => setLevelId(e.target.value)}><option value="" disabled>Choisir…</option>{grouped.map(([ord, ls]) => <optgroup key={ord} label={t(`order.${ord}`)}>{ls.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>)}</Select></Field>
              {levelId && o.requirements[levelId] && <>
                {o.requirements[levelId].previousSchool && <div className="space-y-3 rounded-2xl bg-slate-50 p-4"><h3 className="font-bold text-navy-800">Scolarité précédente</h3>
                  <Field label="Établissement d'où vient l'enfant"><Input name="previousSchool" required maxLength={200} /></Field>
                  <div className="grid gap-3 sm:grid-cols-2"><Field label="Dernière classe suivie"><Input name="previousLevel" required maxLength={60} placeholder="ex. CI, CM2, 3ème" /></Field><Field label="Année scolaire"><Input name="previousYear" maxLength={20} placeholder="ex. 2025-2026" /></Field></div></div>}
                <div className="rounded-2xl bg-gold-50 p-4 text-sm"><h3 className="mb-2 font-bold text-navy-800">Pièces à fournir pour ce niveau</h3>
                  <ul className="space-y-1">{o.requirements[levelId].documents.map((d) => <li key={d.kind}><b>{d.label}</b> {d.required ? <span className="text-red-700">— obligatoire</span> : <span className="text-slate-500">— facultatif{d.hint ? ` (${d.hint})` : ''}</span>}</li>)}</ul>
                  <p className="mt-2 text-slate-600">Vous les joindrez (photo ou PDF) à l'étape suivante. Le dossier ne peut pas être envoyé tant que les pièces obligatoires manquent.</p></div>
              </>}
              <Field label="Classe souhaitée (facultatif)"><Select name="classId" defaultValue=""><option value="">Laisser l'école décider</option>{o.classes.filter((c) => c.levelId === levelId && c.schoolYearId === year).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <Field label="Message pour l'école (facultatif)"><Textarea name="note" maxLength={1000} /></Field>
            </>}</Loadable>}
            <Button type="submit" busy={busy} disabled={!schoolId || !levelId || !year}>Enregistrer et continuer</Button>
          </form></Card>
        )}
      </Loadable>
    </>
  );
}

export function Applications() {
  const apps = useAsync(() => api<{ applications: App[] }>('/applications/mine'));
  return (
    <>
      <PageTitle title="Inscriptions" action={<Link to="/parent/inscriptions/nouvelle"><Button><Plus className="h-4 w-4" />Nouvelle demande</Button></Link>} />
      <Loadable loading={apps.loading} error={apps.error} retry={apps.reload}>
        {!apps.data?.applications.length ? <Empty>Aucune demande pour le moment.</Empty> : (
          <div className="space-y-3">{apps.data.applications.map((a) => (
            <Link key={a.id} to={`/parent/inscriptions/${a.id}`} className="block"><Card className="transition hover:ring-navy-200"><div className="flex flex-wrap items-center justify-between gap-2"><div><b className="text-navy-800">{a.studentName}</b><p className="text-sm text-slate-600">{a.schoolName} · {a.levelName} · {a.year}</p></div><Badge code={a.status} label={a.statusLabel} /></div></Card></Link>
          ))}</div>
        )}
      </Loadable>
    </>
  );
}

interface DocFile { id: string; kind: string; originalName: string; sizeBytes: number }
interface Checklist { requirements: (ReqDoc & { files: DocFile[] })[]; missing: string[]; needPrevious: boolean; previousOk: boolean; otherFiles: DocFile[] }
const DOC_KINDS: [string, string][] = [['acte_naissance', 'Acte de naissance'], ['bulletin_precedent', 'Dernier bulletin'], ['photo_identite', "Photo d'identité"], ['carnet_vaccination', 'Carnet de vaccination'], ['autre', 'Autre document']];

/** Frais d'inscription : le parent voit l'option de paiement (Pi) dès qu'il inscrit un enfant. */
function RegistrationFee({ studentId, appId }: { studentId: string; appId: string }) {
  const [shown, setShown] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const open = async () => { setErr(''); setBusy(true); try { await api(`/applications/mine/${appId}/fee-invoice`, { method: 'POST' }); setShown(true); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); } };
  return (
    <Card>
      <h3 className="mb-1 font-bold text-navy-800">Frais d'inscription</h3>
      <p className="mb-3 text-sm text-slate-600">Réglez les frais d'inscription de votre enfant en Pi Network (phase de test : montants indicatifs, aucun argent réel). Le paiement se fait depuis le Pi Browser.</p>
      {err && <div className="mb-3"><Alert>{err}</Alert></div>}
      {!shown ? <Button variant="gold" busy={busy} onClick={open}>Payer les frais d'inscription</Button> : <ChildFinance childId={studentId} />}
    </Card>
  );
}

export function ApplicationDetail() {
  const { id } = useParams();
  const apps = useAsync(() => api<{ applications: App[] }>('/applications/mine'), [id]);
  const docs = useAsync(() => api<Checklist>(`/applications/mine/${id}/checklist`), [id]);
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const a = apps.data?.applications.find((x) => x.id === id);
  const editable = a && ['BROUILLON', 'DOCUMENTS_REQUIS'].includes(a.status);
  const [upKind, setUpKind] = useState('');
  const send = async (kind: string, file: File | undefined) => {
    if (!file) return; setErr(''); setOk(''); setUpKind(kind);
    const fd = new FormData(); fd.set('applicationId', id!); fd.set('kind', kind); fd.set('file', file);
    try { await api('/documents', { form: fd }); docs.reload(); setOk('Document ajouté.'); } catch (x) { setErr(errMsg(x)); } finally { setUpKind(''); }
  };
  const savePrev = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setOk(''); const f = new FormData(e.currentTarget);
    try { await api(`/applications/mine/${id}`, { method: 'PATCH', body: { previousSchool: f.get('previousSchool'), previousLevel: f.get('previousLevel'), previousYear: f.get('previousYear') || null } }); apps.reload(); docs.reload(); setOk('Scolarité précédente enregistrée.'); } catch (x) { setErr(errMsg(x)); }
  };
  const remove = async (did: string) => { try { await api(`/documents/${did}`, { method: 'DELETE' }); docs.reload(); } catch (x) { setErr(errMsg(x)); } };
  const submit = async () => { setErr(''); setBusy(true); try { await api(`/applications/mine/${id}/submit`, { method: 'POST' }); setOk('Votre dossier a été transmis à l\'école.'); apps.reload(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); } };
  return (
    <>
      <Link to="/parent/inscriptions" className="mb-3 inline-block text-sm text-navy-700 underline">← {t('common.back')}</Link>
      <Loadable loading={apps.loading} error={apps.error} retry={apps.reload}>
        {!a ? <Alert>Demande introuvable.</Alert> : <div className="space-y-5">
          <PageTitle title={a.studentName} sub={`${a.schoolName} · ${a.levelName} · ${a.year}`} action={<Badge code={a.status} label={a.statusLabel} />} />
          {a.staffNote && <Alert kind={a.status === 'REFUSE' ? 'error' : 'info'}><b>Message de l'école :</b> {a.staffNote}</Alert>}
          {err && <Alert>{err}</Alert>}{ok && <Alert kind="success">{ok}</Alert>}
          {docs.data?.needPrevious && <Card><h3 className="mb-3 font-bold text-navy-800">Scolarité précédente</h3>
            <form onSubmit={savePrev} className="grid gap-3 sm:grid-cols-3 sm:items-end">
              <Field label="Établissement d'origine"><Input name="previousSchool" required defaultValue={a.previousSchool ?? ''} disabled={!editable} /></Field>
              <Field label="Dernière classe"><Input name="previousLevel" required defaultValue={a.previousLevel ?? ''} disabled={!editable} /></Field>
              <Field label="Année"><Input name="previousYear" defaultValue={a.previousYear ?? ''} disabled={!editable} /></Field>
              {editable && <Button type="submit" variant="ghost">Enregistrer</Button>}</form></Card>}
          <Card>
            <h3 className="mb-1 flex items-center gap-2 font-bold text-navy-800"><FileText className="h-5 w-5" />Pièces du dossier</h3>
            <p className="mb-3 text-sm text-slate-600">Joignez une photo nette ou un PDF (5 Mo max) de chaque pièce.</p>
            <ul className="divide-y divide-slate-100">{docs.data?.requirements.map((r) => (
              <li key={r.kind} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span><b className={r.files.length ? 'text-emerald-700' : r.required ? 'text-red-700' : 'text-slate-700'}>{r.files.length ? '✓' : r.required ? '✗' : '○'}</b> <b>{r.label}</b> <span className="text-xs text-slate-500">{r.required ? 'obligatoire' : `facultatif${r.hint ? ` · ${r.hint}` : ''}`}</span></span>
                  {editable && <label className="cursor-pointer rounded-xl bg-navy-50 px-3 py-2 text-sm font-semibold text-navy-800 hover:bg-navy-100"><Upload className="mr-1 inline h-4 w-4" />{upKind === r.kind ? 'Envoi…' : r.files.length ? 'Ajouter' : 'Joindre'}<input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png" onChange={(e) => { send(r.kind, e.target.files?.[0]); e.target.value = ''; }} /></label>}
                </div>
                {r.files.map((d) => <div key={d.id} className="mt-1 flex items-center justify-between gap-2 text-sm text-slate-600"><span className="min-w-0 truncate">{d.originalName}</span>
                  <span className="flex gap-1"><a className="rounded-lg p-2 hover:bg-slate-100" href={`/api/documents/${d.id}/download`} aria-label="Télécharger"><Download className="h-4 w-4" /></a>{editable && <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => remove(d.id)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button>}</span></div>)}
              </li>))}</ul>
            {editable && <div className="mt-3 border-t border-slate-100 pt-3"><label className="cursor-pointer text-sm font-semibold text-navy-700 underline">+ Ajouter un autre document<input type="file" className="sr-only" accept="application/pdf,image/jpeg,image/png" onChange={(e) => { send('autre', e.target.files?.[0]); e.target.value = ''; }} /></label></div>}
            {docs.data?.otherFiles.map((d) => <div key={d.id} className="mt-1 flex items-center justify-between gap-2 text-sm text-slate-600"><span className="min-w-0 truncate">Autre — {d.originalName}</span><span className="flex gap-1"><a className="rounded-lg p-2 hover:bg-slate-100" href={`/api/documents/${d.id}/download`} aria-label="Télécharger"><Download className="h-4 w-4" /></a>{editable && <button className="rounded-lg p-2 text-red-600 hover:bg-red-50" onClick={() => remove(d.id)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></button>}</span></div>)}
          </Card>
          <RegistrationFee studentId={a.studentId} appId={a.id} />
          {editable ? <div className="space-y-2">{docs.data && (docs.data.missing.length > 0 || !docs.data.previousOk) && <Alert kind="info">{!docs.data.previousOk ? "Renseignez la scolarité précédente. " : ''}{docs.data.missing.length ? `Pièces obligatoires manquantes : ${docs.data.missing.join(', ')}.` : ''}</Alert>}<Button variant="success" busy={busy} disabled={!docs.data || docs.data.missing.length > 0 || !docs.data.previousOk} onClick={submit}><CheckCircle2 className="h-4 w-4" />Envoyer mon dossier à l'école</Button></div>
            : <Alert kind="info"><Clock className="mr-1 inline h-4 w-4" />{a.status === 'FINALISEE' ? "L'inscription est finalisée." : 'Votre dossier est entre les mains de l\'école. Vous serez notifié à chaque étape.'}</Alert>}
        </div>}
      </Loadable>
    </>
  );
}

interface Rep { id: string; period: string; periodLabel: string; year?: string; className?: string; scale?: number; average: number | null; rank: number | null; classSize?: number; councilDecision: string | null; subjects: { name: string; coefficient: number; average: number | null }[] }
export function ChildFollow({ childId }: { childId: string }) {
  const reps = useAsync(() => api<{ reports: Rep[] }>(`/family/children/${childId}/reports`), [childId]);
  const att = useAsync(() => api<{ records: { date: string; status: string; note: string | null }[]; totals: Record<string, number> }>(`/family/children/${childId}/attendance`), [childId]);
  const obs = useAsync(() => api<{ observations: { id: string; text: string; author: string; createdAt: string }[] }>(`/family/children/${childId}/observations`), [childId]);
  const lbl: Record<string, string> = { ABSENT: 'Absent(e)', RETARD: 'En retard', ABSENCE_JUSTIFIEE: 'Absence justifiée' };
  return (
    <div className="space-y-5">
      <ChildFinance childId={childId} />
      <Card><h3 className="mb-3 font-bold text-navy-800">Résultats et bulletins</h3>
        <Loadable loading={reps.loading} error={reps.error} retry={reps.reload}>{!reps.data?.reports.length ? <Empty>Aucun bulletin publié pour le moment. Vous serez notifié dès sa publication.</Empty> :
          <div className="space-y-3">{reps.data.reports.map((r) => (
            <div key={r.id} className="rounded-xl p-4 ring-1 ring-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><b className="text-navy-800">{r.periodLabel}</b> <span className="text-sm text-slate-500">{r.year} · {r.className}</span></div>
                <a href={`/api/reports/${r.id}/pdf`} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-navy-800 px-4 font-semibold text-white"><DownloadIcon className="h-4 w-4" />Bulletin PDF</a></div>
              <p className="mt-2 text-lg"><b className="text-2xl text-navy-800">{r.average ?? '—'}</b> / {r.scale}{r.rank && <span className="ml-3 text-slate-600">Rang {r.rank} sur {r.classSize}</span>}</p>
              <ul className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{r.subjects.map((s, k) => <li key={`${s.name}-${k}`} className="flex justify-between border-b border-slate-100 py-1"><span>{s.name} <span className="text-slate-400">(coef. {s.coefficient})</span></span><b>{s.average ?? '—'}</b></li>)}</ul>
              {r.councilDecision && <p className="mt-2 text-sm"><b>Décision du conseil :</b> {r.councilDecision}</p>}</div>))}</div>}</Loadable></Card>
      <Card><h3 className="mb-3 font-bold text-navy-800">Absences et retards</h3>
        <Loadable loading={att.loading} error={att.error} retry={att.reload}>{!att.data?.records.length ? <p className="text-slate-600">Aucune absence ni retard enregistré. 🎉</p> : <>
          <p className="mb-2 text-sm text-slate-600">{att.data.totals.ABSENT} absence(s), {att.data.totals.RETARD} retard(s), {att.data.totals.ABSENCE_JUSTIFIEE} justifiée(s).</p>
          <ul className="divide-y divide-slate-100">{att.data.records.map((r) => <li key={r.date + r.status} className="flex justify-between py-2"><span>{fmtDate(r.date)}</span><Badge code={r.status === 'ABSENT' ? 'REFUSE' : r.status === 'RETARD' ? 'EN_ATTENTE' : 'EN_COURS_EXAMEN'} label={lbl[r.status]} /></li>)}</ul></>}</Loadable></Card>
      <Card><h3 className="mb-3 font-bold text-navy-800">Observations des enseignants</h3>
        <Loadable loading={obs.loading} error={obs.error} retry={obs.reload}>{!obs.data?.observations.length ? <p className="text-slate-600">Aucune observation.</p> : <ul className="space-y-3">{obs.data.observations.map((o) => <li key={o.id} className="rounded-lg bg-slate-50 p-3"><p>{o.text}</p><p className="mt-1 text-xs text-slate-500">{o.author} · {fmtDate(o.createdAt)}</p></li>)}</ul>}</Loadable></Card>
    </div>
  );
}

interface FinInvoice { id: string; number: string; status: string; year: string; total: number; outstanding: number; overdue: number; dueDate: string | null;
  items: { label: string; amount: number }[]; installments: { id: string; dueDate: string; effectiveDate: string; amount: number }[];
  payments: { id: string; reference: string; paidAt: string; method: string; amount: number; cancelled: boolean }[];
  discounts: { amount: number; reason: string }[]; moratoriums: { newDueDate: string; reason: string }[] }
const MODE: Record<string, string> = { ESPECES: 'Espèces', VIREMENT: 'Virement', MOBILE_MONEY: 'Mobile Money', PI_NETWORK: 'Pi Network', AUTRE: 'Autre' };
interface PiInfo { enabled: boolean; rateFcfa: number | null; network: 'mainnet' }
/** Paiement en Pi : le montant en Pi est recalculé et vérifié par le serveur ; la facture n'est créditée qu'après confirmation du réseau Pi. */
function PiPayBox({ invoice, pi, onDone }: { invoice: FinInvoice; pi: PiInfo; onDone: (flash: { kind: 'success' | 'error'; text: string }) => void }) {
  const [amount, setAmount] = useState(invoice.outstanding);
  const [busy, setBusy] = useState(false);
  const valid = Number.isInteger(amount) && amount > 0 && amount <= invoice.outstanding;
  const pay = async () => {
    setBusy(true);
    try {
      const cfg = await loadConfig();
      const r = await piPay(cfg, invoice.id, amount);
      onDone(r === 'done' ? { kind: 'success', text: 'Paiement reçu. Votre reçu est disponible ci-dessous.' } : { kind: 'success', text: 'Paiement annulé. Rien n\'a été débité.' });
    } catch (x) { onDone({ kind: 'error', text: `${errMsg(x) || 'Le paiement n\'a pas abouti.'} Si un montant a été débité, il sera pris en compte automatiquement à votre prochaine connexion.` }); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 rounded-xl bg-gold-50 p-3 ring-1 ring-gold-200" data-testid="pi-box">
      <p className="text-sm font-semibold text-navy-800">Payer en Pi</p>
      <p className="mt-1 text-xs text-slate-600">{unitName() === 'Pi' ? 'Les tarifs sont exprimés directement en Pi (phase de test).' : `Taux fixé par l'école : 1 Pi = ${fmtMoney(pi.rateFcfa!)}.`} Le montant exact en Pi est confirmé avant la signature.</p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <Field label={`Montant à payer (${unitName()})`}><Input type="number" inputMode="numeric" min={1} max={invoice.outstanding} step={1} value={amount} onChange={(e) => setAmount(Number(e.target.value))} aria-label="Montant en FCFA" /></Field>
        <p className="pb-2 text-lg font-extrabold text-navy-800" data-testid="pi-amount">{valid ? fmtPi(piAmount(amount, pi.rateFcfa!)) : '—'}</p>
        <Button type="button" variant="gold" busy={busy} disabled={!valid} onClick={pay}>Payer en Pi</Button>
      </div>
    </div>
  );
}

export function ChildFinance({ childId }: { childId: string }) {
  const f = useAsync(() => api<{ balance: number; overdue: number; invoices: FinInvoice[]; pi?: PiInfo; surface?: string }>(`/family/children/${childId}/finance`), [childId]);
  const { me } = useAuth(); const [flash, setFlash] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => { const h = () => f.reload(); window.addEventListener('eb:finance-changed', h); return () => window.removeEventListener('eb:finance-changed', h); }, [f.reload]);
  const piOn = !!f.data?.pi?.enabled && !!me?.user.piUsername;
  const piOnly = f.data?.surface === 'pi';
  return (
    <Card><h3 className="mb-3 font-bold text-navy-800">Frais de scolarité</h3>
      {flash && <div className="mb-3" role="status"><Alert kind={flash.kind === 'error' ? undefined : 'success'}>{flash.text}</Alert></div>}
      <Loadable loading={f.loading} error={f.error} retry={f.reload}>{!f.data?.invoices.length ? <Empty>Aucune facture pour le moment. Vous serez notifié dès l'émission d'une facture.</Empty> : <div className="space-y-4">
        <div className="rounded-xl bg-navy-50 p-4"><p className="text-sm text-slate-600">Reste à payer</p><p className="text-3xl font-extrabold text-navy-800">{fmtMoney(f.data.balance)}</p>
          {f.data.overdue > 0 ? <p className="mt-1 font-semibold text-red-700">Dont {fmtMoney(f.data.overdue)} en retard de paiement.</p> : f.data.balance === 0 ? <p className="mt-1 font-semibold text-success-700">Tout est réglé. Merci !</p> : null}
          {f.data.balance > 0 && !piOnly && <p className="mt-2 text-sm text-slate-600">Paiement à la caisse de l'école (espèces, virement ou Mobile Money). Un reçu vous est remis et apparaît ici.</p>}
          {f.data.balance > 0 && f.data.pi?.enabled && !piOn && <p className="mt-2 text-sm text-slate-600">Pour payer en Pi, connectez-vous avec Pi depuis le Pi Browser.</p>}</div>
        {f.data.invoices.map((i) => <div key={i.id} className="rounded-xl p-4 ring-1 ring-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><b className="font-mono text-sm text-navy-800">{i.number}</b><span className="ml-2 text-sm text-slate-500">{i.year}</span></div><Badge code={i.overdue > 0 ? 'RETARD' : i.status} /></div>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">{i.items.map((it, k) => <li key={k} className="flex justify-between py-1"><span>{it.label}</span><span>{fmtMoney(it.amount)}</span></li>)}
            {i.discounts.map((d, k) => <li key={`d${k}`} className="flex justify-between py-1 text-success-700"><span>Remise — {d.reason}</span><span>−{fmtMoney(d.amount)}</span></li>)}</ul>
          <p className="mt-2 flex justify-between font-semibold"><span>Total {fmtMoney(i.total)}</span><span className={i.outstanding ? 'text-amber-700' : 'text-success-700'}>Reste {fmtMoney(i.outstanding)}</span></p>
          {piOn && i.outstanding > 0 && (i.status === 'EMISE' || i.status === 'PARTIELLE') && <PiPayBox invoice={i} pi={f.data!.pi!} onDone={(m) => { setFlash(m); f.reload(); }} />}
          {i.installments.length > 0 && <div className="mt-2 text-sm"><p className="font-semibold text-slate-700">Échéancier</p><ul>{i.installments.map((p) => <li key={p.id} className="flex justify-between"><span>{fmtDay(p.effectiveDate)}{p.effectiveDate !== p.dueDate && <span className="text-xs text-amber-700"> (délai accordé)</span>}</span><span>{fmtMoney(p.amount)}</span></li>)}</ul></div>}
          {!i.installments.length && i.dueDate && i.outstanding > 0 && <p className="mt-1 text-sm text-slate-600">À régler avant le {fmtDay(i.dueDate)}.{i.moratoriums.length > 0 && ' Un délai vous a été accordé.'}</p>}
          {i.payments.length > 0 && <div className="mt-3 text-sm"><p className="font-semibold text-slate-700">Paiements reçus</p><ul className="divide-y divide-slate-100">{i.payments.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span className={p.cancelled ? 'text-slate-400 line-through' : ''}>{fmtDay(p.paidAt)} · {MODE[p.method]} · {fmtMoney(p.amount)}{p.cancelled && ' (annulé)'}</span>
            <a className="inline-flex min-h-[40px] items-center gap-1 font-semibold text-navy-700 underline" href={`/api/family/payments/${p.id}/receipt`} target="_blank" rel="noreferrer"><DownloadIcon className="h-4 w-4" />Reçu {p.reference.slice(-5)}</a></li>)}</ul></div>}
        </div>)}</div>}</Loadable></Card>
  );
}
