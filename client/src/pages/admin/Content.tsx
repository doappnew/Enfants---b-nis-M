import { MEDIA_CATEGORIES } from '../../lib/vitrine';
import { EDU_ORDERS } from '../../lib/orders';
import { useState, type FormEvent } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { api, errMsg } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { SchoolSelect, useSchool } from '../../lib/school';
import { Alert, Button, Card, Empty, Field, Input, Loadable, PageTitle, Select, Textarea } from '../../components/ui';

interface Media { id: string; kind: 'photo' | 'video'; caption: string | null; publicVisible: boolean; containsMinors: boolean; consentVerified: boolean; fileUrl: string }

/** Galerie : un média montrant des enfants n'est public que si l'école atteste détenir l'autorisation écrite des parents. */
export function Gallery() {
  const { schoolId } = useSchool();
  const list = useAsync(() => api<{ media: (Media & { schoolId: string })[] }>('/content/media'), []);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [consent, setConsent] = useState(false); const [minors, setMinors] = useState(true);
  const mine = list.data?.media.filter((m) => m.schoolId === schoolId) ?? [];
  const upload = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setErr(''); setBusy(true); const form = e.currentTarget; const fd = new FormData(form);
    fd.set('schoolId', schoolId); fd.set('containsMinors', String(minors)); fd.set('consentVerified', String(consent)); fd.set('publicVisible', String(fd.get('publicVisible') === 'on'));
    try { await api('/content/media', { form: fd }); form.reset(); setConsent(false); setMinors(true); list.reload(); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  const patch = async (m: Media, body: object) => { setErr(''); try { await api(`/content/media/${m.id}`, { method: 'PATCH', body }); list.reload(); } catch (x) { setErr(errMsg(x)); } };
  const del = async (m: Media) => { if (!confirm('Supprimer définitivement ce média ?')) return; try { await api(`/content/media/${m.id}`, { method: 'DELETE' }); list.reload(); } catch (x) { setErr(errMsg(x)); } };
  return (
    <>
      <PageTitle title="Galerie photos et vidéos" sub="Les médias montrant des enfants restent internes tant que l'autorisation écrite des parents n'est pas confirmée." action={<SchoolSelect />} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}
      <Card className="mb-5"><form onSubmit={upload} className="space-y-3">
        <Field label="Photo (JPG, PNG, WebP — 8 Mo max) ou vidéo MP4 (30 Mo max)"><Input name="file" type="file" required accept="image/jpeg,image/png,image/webp,video/mp4" /></Field>
        <Field label="Légende"><Input name="caption" maxLength={300} /></Field>
        <Field label="Catégorie"><Select name="category" defaultValue="AUTRE">{MEDIA_CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={minors} onChange={(e) => setMinors(e.target.checked)} />Des enfants sont visibles</label>
        {minors && <label className="flex min-h-[44px] items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-5 w-5" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>Je confirme que l'école détient l'<b>autorisation écrite des parents</b> de tous les enfants visibles pour une publication publique.</span></label>}
        <label className="flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" name="publicVisible" className="h-5 w-5" />Publier sur le site public</label>
        <Button type="submit" busy={busy}>Ajouter</Button></form></Card>
      <Loadable loading={list.loading} error={list.error} retry={list.reload}>
        {!mine.length ? <Empty>Aucun média pour cet établissement.</Empty> : <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{mine.map((m) => (
          <Card key={m.id} className="!p-3">
            {m.kind === 'video' ? <video src={m.fileUrl} controls preload="none" className="aspect-video w-full rounded-lg bg-black" /> : <img src={m.fileUrl} alt={m.caption ?? ''} loading="lazy" className="aspect-video w-full rounded-lg object-cover" />}
            <p className="mt-2 text-sm font-semibold">{m.caption || 'Sans légende'}</p>
            <p className="text-xs text-slate-600">{m.publicVisible ? '🌍 Public' : '🔒 Interne'} · {m.containsMinors ? (m.consentVerified ? 'Autorisation confirmée' : 'Autorisation non confirmée') : 'Sans enfant'}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {m.containsMinors && <Button size="sm" variant="ghost" onClick={() => patch(m, { consentVerified: !m.consentVerified })}>{m.consentVerified ? 'Retirer l\'autorisation' : 'Confirmer l\'autorisation'}</Button>}
              <Button size="sm" variant={m.publicVisible ? 'ghost' : 'gold'} onClick={() => patch(m, { publicVisible: !m.publicVisible })}>{m.publicVisible ? 'Retirer du site' : 'Publier'}</Button>
              <Button size="sm" variant="danger" onClick={() => del(m)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></Button></div>
          </Card>))}</div>}
      </Loadable>
    </>
  );
}

/** Annonce aux familles : notification interne à tous les parents de l'établissement ou d'une classe. */
export function Broadcast() {
  const { schoolId } = useSchool();
  const cls = useAsync(() => api<{ classes: { id: string; name: string; order?: string }[] }>('/messages/targets'), []);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setMsg(null); setBusy(true); const form = e.currentTarget; const f = new FormData(form);
    try { const r = await api<{ sent: number }>('/messages/broadcast', { body: { schoolId, classId: f.get('classId') || undefined, title: f.get('title'), body: f.get('body') || undefined } }); setMsg({ ok: true, t: `Annonce envoyée à ${r.sent} famille(s).` }); form.reset(); } catch (x) { setMsg({ ok: false, t: errMsg(x) }); } finally { setBusy(false); }
  };
  return (
    <Card className="mb-5"><h3 className="mb-2 font-bold text-navy-800">Annonce aux familles</h3>
      <form onSubmit={send} className="space-y-3">{msg && <Alert kind={msg.ok ? 'success' : undefined}>{msg.t}</Alert>}
        <Field label="Destinataires"><Select name="classId" defaultValue=""><option value="">Tous les parents de l'établissement</option>{EDU_ORDERS.map(([k, l]) => { const list = cls.data?.classes.filter((c) => c.order === k) ?? []; return list.length ? <optgroup key={k} label={l}>{list.map((c) => <option key={c.id} value={c.id}>Parents de {c.name}</option>)}</optgroup> : null; })}</Select></Field>
        <Field label="Titre"><Input name="title" required maxLength={120} /></Field><Field label="Détail (facultatif)"><Textarea name="body" maxLength={1000} rows={3} /></Field>
        <Button type="submit" busy={busy}>Envoyer l'annonce</Button></form></Card>
  );
}

/** Liens d'export : le serveur contrôle les droits et trace chaque export dans le journal d'audit. */
export function ExportLinks({ items }: { items: { href: string; label: string }[] }) {
  return <div className="flex flex-wrap gap-2">{items.map((i) => <a key={i.href} href={`/api/exports/${i.href}`} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-3 text-sm font-semibold text-navy-800 ring-1 ring-slate-300 hover:bg-slate-50"><Download className="h-4 w-4" />{i.label}</a>)}</div>;
}
