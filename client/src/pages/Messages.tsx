import { useState, type FormEvent } from 'react';
import { MailPlus, Reply } from 'lucide-react';
import { api, errMsg, fmtDate } from '../lib/api';
import { useAsync } from '../lib/useAsync';
import { useAuth } from '../lib/auth';
import { Alert, Button, Card, Empty, Field, Input, Loadable, PageTitle, Select, Textarea } from '../components/ui';

interface Row { id: string; threadId: string; subject: string; preview: string; unread: boolean; createdAt: string; group: boolean; other: string }
interface Thread { subject: string; threadId: string; messages: { id: string; mine: boolean; from: string; body: string; createdAt: string }[] }
interface Target { id: string; name: string; students: { id: string; name: string }[] }

/** Messagerie commune aux parents, enseignants et personnel. Les règles d'accès sont appliquées par le serveur. */
export function Messages() {
  const { me } = useAuth(); const isParent = me?.user.role === 'PARENT';
  const [box, setBox] = useState<'inbox' | 'sent'>('inbox'); const [open, setOpen] = useState<string | null>(null); const [composing, setComposing] = useState(false);
  const list = useAsync(() => api<{ messages: Row[] }>(`/messages?box=${box}`), [box]);
  return (
    <>
      <PageTitle title="Messages" action={<Button onClick={() => { setComposing(true); setOpen(null); }}><MailPlus className="h-4 w-4" />Nouveau message</Button>} />
      <div className="mb-4 flex gap-2" role="tablist">{(['inbox', 'sent'] as const).map((b) => <button key={b} role="tab" aria-selected={box === b} onClick={() => { setBox(b); setOpen(null); setComposing(false); }} className={`min-h-[44px] rounded-xl px-4 font-semibold ${box === b ? 'bg-navy-800 text-white' : 'bg-white ring-1 ring-slate-300'}`}>{b === 'inbox' ? 'Reçus' : 'Envoyés'}</button>)}</div>
      {composing && <Compose isParent={isParent} onDone={() => { setComposing(false); list.reload(); }} onCancel={() => setComposing(false)} />}
      {open ? <ThreadView id={open} onBack={() => { setOpen(null); list.reload(); }} /> : (
        <Loadable loading={list.loading} error={list.error} retry={list.reload}>
          {!list.data?.messages.length ? <Empty>{box === 'inbox' ? 'Aucun message reçu.' : 'Aucun message envoyé.'}</Empty> : (
            <ul className="space-y-2">{list.data.messages.map((m) => (
              <li key={m.id}><button onClick={() => setOpen(m.id)} className={`w-full rounded-xl bg-white p-4 text-left ring-1 ring-slate-200 hover:ring-navy-300 ${m.unread ? 'border-l-4 border-gold-500' : ''}`}>
                <div className="flex justify-between gap-2"><b className={m.unread ? 'text-navy-900' : 'text-slate-700'}>{m.subject}</b><span className="shrink-0 text-xs text-slate-500">{fmtDate(m.createdAt)}</span></div>
                <p className="text-sm text-slate-600">{box === 'inbox' ? 'De' : 'À'} {m.other}{m.group && ' · message de groupe'}</p><p className="mt-1 truncate text-sm text-slate-500">{m.preview}</p></button></li>))}</ul>)}
        </Loadable>)}
    </>
  );
}

function ThreadView({ id, onBack }: { id: string; onBack: () => void }) {
  const th = useAsync(() => api<Thread>(`/messages/${id}`), [id]);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const last = th.data?.messages[th.data.messages.length - 1];
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setBusy(true); const form = e.currentTarget;
    try { await api('/messages', { body: { replyTo: last!.id, body: new FormData(form).get('body') } }); form.reset(); th.reload(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3"><Button variant="ghost" onClick={onBack}>← Retour</Button>
      <Loadable loading={th.loading} error={th.error} retry={th.reload}>{th.data && <>
        <h2 className="text-xl font-bold text-navy-800">{th.data.subject}</h2>
        {th.data.messages.map((m) => <div key={m.id} className={`max-w-[92%] rounded-2xl p-3 ${m.mine ? 'ml-auto bg-navy-50' : 'bg-white ring-1 ring-slate-200'}`}><p className="text-xs text-slate-500">{m.mine ? 'Vous' : m.from} · {fmtDate(m.createdAt)}</p><p className="mt-1 whitespace-pre-wrap break-words">{m.body}</p></div>)}
        <Card><form onSubmit={send} className="space-y-3">{err && <Alert>{err}</Alert>}<Field label="Votre réponse"><Textarea name="body" required maxLength={5000} rows={3} /></Field><Button type="submit" busy={busy}><Reply className="h-4 w-4" />Répondre</Button></form></Card></>}</Loadable></div>
  );
}

function Compose({ isParent, onDone, onCancel }: { isParent: boolean; onDone: () => void; onCancel: () => void }) {
  const contacts = useAsync(() => (isParent ? api<{ contacts: { id: string; name: string; label: string }[] }>('/messages/contacts') : Promise.resolve({ contacts: [] })), []);
  const targets = useAsync(() => (isParent ? Promise.resolve({ classes: [] as Target[] }) : api<{ classes: Target[] }>('/messages/targets')), []);
  const [cls, setCls] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [ok, setOk] = useState('');
  const students = targets.data?.classes.find((c) => c.id === cls)?.students ?? [];
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setBusy(true); const f = new FormData(e.currentTarget);
    const to = isParent ? { kind: 'user', userId: f.get('user') } : f.get('student') ? { kind: 'student', studentId: f.get('student') } : { kind: 'class', classId: cls };
    try { const r = await api<{ sent: number }>('/messages', { body: { to, subject: f.get('subject'), body: f.get('body') } }); setOk(`Message envoyé à ${r.sent} destinataire(s).`); setTimeout(onDone, 900); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  return (
    <Card className="mb-4"><form onSubmit={submit} className="space-y-3">
      {err && <Alert>{err}</Alert>}{ok && <Alert kind="success">{ok}</Alert>}
      {isParent ? <Field label="Destinataire"><Select name="user" required defaultValue=""><option value="" disabled>Choisir…</option>{contacts.data?.contacts.map((c) => <option key={c.id} value={c.id}>{c.label} — {c.name}</option>)}</Select></Field> : <>
        <Field label="Classe"><Select value={cls} onChange={(e) => setCls(e.target.value)} required><option value="" disabled>Choisir…</option>{targets.data?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Destinataires" hint="Sans élève choisi, le message part aux parents de toute la classe."><Select name="student" defaultValue="" key={cls}><option value="">Tous les parents de la classe</option>{students.map((s) => <option key={s.id} value={s.id}>Parents de {s.name}</option>)}</Select></Field></>}
      <Field label="Objet"><Input name="subject" required maxLength={150} /></Field>
      <Field label="Message"><Textarea name="body" required maxLength={5000} rows={5} /></Field>
      <div className="flex gap-2"><Button type="submit" busy={busy}>Envoyer</Button><Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button></div>
    </form></Card>
  );
}
