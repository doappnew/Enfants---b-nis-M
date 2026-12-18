import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { api, fmtMoney } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { useAuth } from '../../lib/auth';
import { Empty, Loadable } from '../../components/ui';
import { Block, PageHero } from '../../components/PublicUi';
import { ORDER_TABS, type ShopProduct } from '../../lib/shop';
import { Book, groupByLevel, LEVEL_ORDER, Shelf } from '../../components/Library';

/** Catalogue public de la boutique d'accompagnement : cours et guides par niveau. L'achat se fait dans l'espace parent. */
export default function Library() {
  const { space } = useAuth();
  const list = useAsync(() => api<{ products: ShopProduct[] }>('/public/shop'), []);
  const [order, setOrder] = useState('ALL'); const [level, setLevel] = useState('ALL');
  const all = list.data?.products ?? [];
  const inOrder = all.filter((p) => order === 'ALL' || p.order === order || !p.levelCode);
  const levels = [...new Map(inOrder.filter((p) => p.levelCode).map((p) => [p.levelCode!, p.levelName!])).entries()].sort((a, b) => LEVEL_ORDER.indexOf(a[0]) - LEVEL_ORDER.indexOf(b[0]));
  const shown = inOrder.filter((p) => level === 'ALL' || p.levelCode === level || !p.levelCode);
  const chip = (on: boolean) => `min-h-[40px] shrink-0 rounded-full px-4 text-sm font-semibold ${on ? 'bg-navy-800 text-white' : 'bg-white text-navy-800 ring-1 ring-slate-200'}`;
  return (
    <>
      <PageHero kicker="Espace d'accompagnement" title="Bibliothèque" image="/brand/library.webp" text="Cours et guides d'accompagnement, classe par classe et niveau par niveau, pour aider votre enfant à la maison. Documents numériques téléchargeables après paiement." />
      <Block>
        <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
          <button className={chip(order === 'ALL')} onClick={() => { setOrder('ALL'); setLevel('ALL'); }}>Tous</button>
          {ORDER_TABS.map(([k, l]) => <button key={k} className={chip(order === k)} onClick={() => { setOrder(k); setLevel('ALL'); }}>{l}</button>)}
        </div>
        {levels.length > 1 && <div className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1">
          <button className={chip(level === 'ALL')} onClick={() => setLevel('ALL')}>Tous les niveaux</button>
          {levels.map(([c, n]) => <button key={c} className={chip(level === c)} onClick={() => setLevel(c)}>{n}</button>)}
        </div>}
        <Loadable loading={list.loading} error={list.error} retry={list.reload}>
          {!shown.length ? <Empty>Aucun document pour le moment. De nouveaux cours et guides sont ajoutés régulièrement.</Empty> : <>
            {groupByLevel(shown, LEVEL_ORDER).map(([name, items]) => (
              <Shelf key={name} title={name}>{items.map((p) => <Book key={p.id} p={p} action={space === 'parent'
                ? <Link to="/parent/bibliotheque" className="inline-flex min-h-[40px] w-full items-center justify-center rounded-xl bg-gold-500 text-sm font-bold text-navy-900">Acheter</Link>
                : <Link to="/connexion" className="inline-flex min-h-[40px] w-full items-center justify-center gap-1 rounded-xl bg-navy-800 text-sm font-bold text-white"><Lock className="h-4 w-4" />Se connecter</Link>} />)}</Shelf>))}
        </>}</Loadable>
        <p className="mt-6 text-sm text-slate-500">Les achats se font depuis l'espace parent, pour un enfant inscrit ou en cours d'inscription : le catalogue correspond alors à son niveau. Paiement en Pi Network (phase de test) depuis le Pi Browser.</p>
      </Block>
    </>
  );
}
