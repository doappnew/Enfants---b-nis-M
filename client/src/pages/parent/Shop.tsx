import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ShoppingBag } from 'lucide-react';
import { api, errMsg, fmtMoney } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Alert, Button, Card, Empty, Loadable, PageTitle, Select } from '../../components/ui';
import { kindLabel, type ShopProduct } from '../../lib/shop';
import { Book, Shelf } from '../../components/Library';

type Item = ShopProduct & { state: 'AVAILABLE' | 'PENDING' | 'OWNED' };
interface Kid { id: string; firstName: string; lastName: string; status: string }

/** Boutique côté parent : documents du niveau de l'enfant, achat (facture payable en Pi) et bibliothèque. */
export function ParentLibrary() {
  const kids = useAsync(() => api<{ children: Kid[] }>('/students/mine'), []);
  const active = kids.data?.children ?? [];
  const [kid, setKid] = useState('');
  useEffect(() => { if (!kid && active[0]) setKid(active[0].id); }, [active, kid]);
  const cat = useAsync(() => (kid ? api<{ eligible: boolean; level: { name: string } | null; products: Item[] }>(`/shop/catalog?studentId=${kid}`) : Promise.resolve(null)), [kid]);
  const lib = useAsync(() => api<{ items: (ShopProduct & { studentId: string; childName: string })[] }>('/shop/library'), []);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const buy = async (p: Item) => {
    setErr(''); setBusy(p.id);
    try { await api('/shop/orders', { body: { productId: p.id, studentId: kid } }); setDone(true); cat.reload(); }
    catch (x) { setErr(errMsg(x)); } finally { setBusy(''); }
  };
  return (
    <>
      <PageTitle title="Bibliothèque" sub="Cours et guides du niveau de votre enfant. Achetez, réglez en Pi (phase de test), puis téléchargez." />
      {err && <div className="mb-4"><Alert>{err}</Alert></div>}
      {done && <div className="mb-4"><Alert kind="success">Commande enregistrée. <Link className="font-bold underline" to="/parent/enfants">Payer la facture</Link> pour débloquer le téléchargement.</Alert></div>}
      <Loadable loading={kids.loading} error={kids.error} retry={kids.reload}>
        {!active.length ? <Empty>La bibliothèque est disponible dès qu'un enfant est ajouté.</Empty> : <>
          {active.length > 1 && <div className="mb-4 max-w-xs"><Select value={kid} onChange={(e) => { setKid(e.target.value); setDone(false); }} aria-label="Enfant">{active.map((k) => <option key={k.id} value={k.id}>{k.firstName} {k.lastName}</option>)}</Select></div>}
          <Loadable loading={cat.loading} error={cat.error} retry={cat.reload}>
            {cat.data && (!cat.data.eligible ? <Empty>Commencez l'inscription de cet enfant pour accéder aux guides de son niveau.</Empty> :
              !cat.data.products.length ? <Empty>Aucun document pour {cat.data.level?.name} pour le moment.</Empty> :
              <Shelf title={cat.data.level?.name ?? 'Niveau'}>{cat.data.products.map((p) => <Book key={p.id} p={p} action={<>
                {p.state === 'AVAILABLE' && <Button variant="gold" className="w-full" busy={busy === p.id} onClick={() => buy(p)}><ShoppingBag className="mr-1 h-4 w-4" />Acheter</Button>}
                {p.state === 'PENDING' && <Link to="/parent/enfants" className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-amber-100 text-sm font-bold text-amber-800">À payer en Pi</Link>}
                {p.state === 'OWNED' && <a className="inline-flex min-h-[44px] w-full items-center justify-center gap-1 rounded-xl bg-emerald-600 text-sm font-bold text-white" href={`/api/shop/files/${p.id}?studentId=${kid}`}><Download className="h-4 w-4" />Télécharger</a>}</>} />)}</Shelf>)}
          </Loadable>
        </>}
      </Loadable>
      <h2 className="mb-3 mt-8 text-xl font-extrabold text-navy-800">Mes documents</h2>
      <Loadable loading={lib.loading} error={lib.error} retry={lib.reload}>
        {!lib.data?.items.length ? <Empty>Vos documents payés apparaîtront ici.</Empty> :
          <ul className="divide-y divide-slate-100 rounded-2xl bg-white ring-1 ring-slate-200">{lib.data.items.map((i) => (
            <li key={i.id + i.studentId} className="flex items-center justify-between gap-3 p-4">
              <div><p className="font-semibold text-navy-800">{i.title}</p><p className="text-xs text-slate-500">{kindLabel(i.kind)} · {i.levelName ?? 'Tous niveaux'} · pour {i.childName}</p></div>
              <a className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl bg-navy-800 px-3 text-sm font-bold text-white" href={`/api/shop/files/${i.id}?studentId=${i.studentId}`}><Download className="h-4 w-4" />PDF</a>
            </li>))}</ul>}
      </Loadable>
    </>
  );
}
