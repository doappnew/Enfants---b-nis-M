import { useState, type FormEvent } from 'react';
import { Download, EyeOff, Eye, Trash2, Upload } from 'lucide-react';
import { api, errMsg, fmtMoney, unitName } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { SchoolSelect, useSchool } from '../../lib/school';
import { Alert, Button, Card, Empty, Field, Input, Loadable, PageTitle, Select, Textarea } from '../../components/ui';
import { fmtSize, kindLabel, SHOP_KINDS, type ShopProduct } from '../../lib/shop';

type Row = ShopProduct & { active: boolean; fileName: string; paid: number; pending: number; schoolId: string | null };
/** Boutique (administration) : ajout de cours et guides PDF par niveau, prix, masquage, remplacement du fichier. */
export function LibraryAdmin() {
  const { schoolId } = useSchool();
  const list = useAsync(() => api<{ products: Row[]; levels: { code: string; name: string }[]; networkWide: boolean }>('/shop/admin/products'), []);
  const [err, setErr] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, msg = '') => { setErr(''); setOk(''); try { await fn(); setOk(msg); list.reload(); } catch (x) { setErr(errMsg(x)); } };
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; const fd = new FormData(form);
    fd.set('schoolId', fd.get('scope') === 'NETWORK' ? '' : schoolId); fd.delete('scope'); fd.set('active', 'true');
    setBusy(true); await run(async () => { await api('/shop/admin/products', { form: fd }); form.reset(); }, 'Document ajouté. Il est immédiatement visible dans la boutique.'); setBusy(false);
  };
  const price = (p: Row) => { const v = prompt(`Nouveau prix (${unitName()})`, String(p.price)); if (v === null) return; const n = Number(v); if (!Number.isInteger(n) || n < 1) return setErr('Prix invalide.'); run(() => api(`/shop/admin/products/${p.id}`, { method: 'PATCH', body: { price: n } }), 'Prix modifié.'); };
  const replace = (p: Row, f: File | undefined) => { if (!f) return; const fd = new FormData(); fd.set('file', f); run(() => api(`/shop/admin/products/${p.id}/file`, { form: fd }), 'Fichier remplacé.'); };
  const del = (p: Row) => { if (confirm(p.paid + p.pending ? 'Ce document a déjà été commandé : il sera masqué (les acheteurs le conservent).' : 'Supprimer définitivement ce document ?')) run(() => api(`/shop/admin/products/${p.id}`, { method: 'DELETE' }), 'Document retiré.'); };
  return (
    <>
      <PageTitle title="Bibliothèque" sub="Ajoutez à tout moment des cours et guides (PDF) par niveau. Les parents les achètent et les paient en Pi comme une facture ordinaire." action={<SchoolSelect />} />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}{ok && <div className="mb-4"><Alert kind="success">{ok}</Alert></div>}
      <Card className="mb-5"><form onSubmit={add} className="space-y-3">
        <Field label="Fichier PDF (25 Mo maximum)"><Input name="file" type="file" required accept="application/pdf" /></Field>
        <Field label="Titre"><Input name="title" required minLength={2} maxLength={160} placeholder="Ex. Guide de lecture CP" /></Field>
        <Field label="Description"><Textarea name="description" rows={3} maxLength={2000} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Niveau"><Select name="levelCode" defaultValue=""><option value="">Tous les niveaux</option>{list.data?.levels.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</Select></Field>
          <Field label="Type"><Select name="kind" defaultValue="COURS">{SHOP_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label={`Prix (${unitName()})`}><Input name="price" type="number" inputMode="numeric" min={1} step={1} required /></Field>
        </div>
        {list.data?.networkWide && <Field label="Visibilité"><Select name="scope" defaultValue="SCHOOL"><option value="SCHOOL">Cet établissement</option><option value="NETWORK">Tout le réseau</option></Select></Field>}
        <Button type="submit" busy={busy}><Upload className="mr-1 h-4 w-4" />Publier</Button></form></Card>
      <Loadable loading={list.loading} error={list.error} retry={list.reload}>
        {!list.data?.products.length ? <Empty>Aucun document. Ajoutez le premier ci-dessus.</Empty> :
          <div className="grid gap-3 md:grid-cols-2">{list.data.products.map((p) => (
            <Card key={p.id}>
              <p className="text-xs font-bold uppercase text-gold-600">{kindLabel(p.kind)} · {p.levelName ?? 'Tous niveaux'} · {p.schoolId ? 'Établissement' : 'Réseau'}{!p.active && ' · MASQUÉ'}</p>
              <h3 className="font-extrabold text-navy-800">{p.title}</h3>
              <p className="text-sm text-slate-600">{fmtMoney(p.price)} · {p.fileName} ({fmtSize(p.sizeBytes)})</p>
              <p className="text-xs text-slate-500">{p.paid} vendu(s) · {p.pending} en attente de paiement</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-sm font-semibold ring-1 ring-slate-300" href={`/api/shop/admin/products/${p.id}/file`}><Download className="h-4 w-4" />Voir</a>
                <Button size="sm" variant="ghost" onClick={() => price(p)}>Prix</Button>
                <Button size="sm" variant="ghost" onClick={() => run(() => api(`/shop/admin/products/${p.id}`, { method: 'PATCH', body: { active: !p.active } }), p.active ? 'Document masqué.' : 'Document visible.')}>{p.active ? <><EyeOff className="mr-1 h-4 w-4" />Masquer</> : <><Eye className="mr-1 h-4 w-4" />Afficher</>}</Button>
                <label className="inline-flex min-h-[36px] cursor-pointer items-center rounded-lg px-3 text-sm font-semibold ring-1 ring-slate-300">Remplacer le PDF<input type="file" accept="application/pdf" className="hidden" onChange={(e) => { replace(p, e.target.files?.[0]); e.target.value = ''; }} /></label>
                <Button size="sm" variant="danger" onClick={() => del(p)} aria-label="Supprimer"><Trash2 className="h-4 w-4" /></Button>
              </div>
            </Card>))}</div>}
      </Loadable>
    </>
  );
}
