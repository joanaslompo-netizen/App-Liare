import React, { useMemo, useState } from 'react';
import type { Material, Product, ProductionProject, Sale } from '../types';
import { formatDate, formatNumber } from '../utils/formatters';
import { addCatalogPlanRow, calculateOrderProductionPlan, eligiblePlanOrder, planOrderLabel, planRowsForOrder, projectFromProductionPlan } from '../utils/orderProductionPlan';
import { ModalFrame } from './ModalFrame';

const button = 'rounded-xl border border-[#e5dad1] px-3 py-2 text-sm font-semibold disabled:opacity-40';
const field = 'min-w-0 w-full rounded-lg border border-[#e5dad1] bg-white px-2 py-2 text-sm';
const amount = (value: number, unit: string) => `${formatNumber(value, 4)} ${unit}`;

export function OrderProductionPlanner({ sale, sales, products, materials, onClose, onSave }: {
  key?: string; sale: Sale; sales: Sale[]; products: Product[]; materials: Material[];
  onClose: () => void; onSave: (project: ProductionProject) => void;
}) {
  const [rows, setRows] = useState(() => planRowsForOrder(sale));
  const [added, setAdded] = useState<string[]>([sale.id]);
  const [saleId, setSaleId] = useState('');
  const [productId, setProductId] = useState('');
  const [search, setSearch] = useState('');
  const availableOrders = useMemo(() => sales.filter(s => eligiblePlanOrder(s) && !added.includes(s.id) && planRowsForOrder(s).length)
    .sort((a,b) => b.date.localeCompare(a.date)), [sales, added]);
  const catalog = useMemo(() => products.filter(p => !p.isPaused && !p.isIntermediate && !p.isCustomRecipe && !p.isFamilyMother &&
    !p.kitSlots?.length && p.items.length && p.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')), [products,search]);
  const plan = useMemo(() => calculateOrderProductionPlan(rows, products, materials), [rows, products, materials]);
  const addOrder = () => {
    const order = availableOrders.find(p=>p.id===saleId);
    if (!order) return;
    setRows(current => [...current, ...planRowsForOrder(order).filter(row=>!current.some(old=>old.key===row.key))]);
    setAdded(current=>[...current,order.id]);
    setSaleId('');
  };
  const addProduct = () => {
    const product = catalog.find(p=>p.id===productId);
    if (!product) return;
    setRows(current=>addCatalogPlanRow(current, product));
    setProductId('');
  };
  const groupList = (ingredients: typeof plan.wax) => <ul className="mt-2 grid gap-1">{ingredients.map(i=><li key={i.key} className="flex justify-between gap-3">
    <span className="min-w-0 break-words">{i.name}</span><strong className="shrink-0">{amount(i.quantity,i.unit)}</strong>
  </li>)}</ul>;
  const renderSummary = (title: string, grams: number, ingredients: typeof plan.wax) => <section className="rounded-xl border border-[#e5dad1] bg-[#fbf7f2] p-3">
    <h4 className="font-semibold">{title}</h4>
    {grams > 0 && <p className="text-2xl font-semibold text-[#92533c]" data-plan-total={title}>{amount(grams,'g')}</p>}
    {ingredients.length ? groupList(ingredients) : <p className="mt-1 text-xs text-stone-600">Nenhum insumo desta categoria nas receitas selecionadas.</p>}
  </section>;

  return <ModalFrame onClose={onClose} aria-label="Planejar produção" className="liare-form-dialog">
    <div className="m-auto w-full max-w-3xl space-y-4 rounded-2xl bg-white p-4 text-sm text-[#352f2b] sm:p-6">
      <header className="flex items-start justify-between gap-3">
        <div><h3 className="text-xl font-semibold">Planejar produção</h3><p className="text-stone-600">Escolha o que vai fazer e veja quanto precisa pesar. Nada muda no estoque.</p></div>
        <button type="button" onClick={onClose} className={button}>Fechar planejamento</button>
      </header>
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-[#e5dad1] p-3">
          <h4 className="mb-2 font-semibold">Adicionar de outro pedido</h4>
          <select aria-label="Outro pedido" value={saleId} onChange={e=>setSaleId(e.target.value)} className={field}>
            <option value="">{availableOrders.length ? 'Selecione o pedido' : 'Nenhum outro pedido com itens pendentes'}</option>
            {availableOrders.map(s=><option key={s.id} value={s.id}>{planOrderLabel(s)}</option>)}
          </select>
          <button type="button" className={`${button} mt-2`} disabled={!saleId} onClick={addOrder}>Adicionar pedido</button>
        </div>
        <div className="min-w-0 rounded-xl border border-[#e5dad1] p-3">
          <h4 className="mb-2 font-semibold">Adicionar do catálogo</h4>
          <input aria-label="Buscar receita no catálogo" placeholder="Buscar modelo ou aroma" value={search} className={`${field} mb-2`}
            onChange={e=>{setSearch(e.target.value);setProductId('');}} />
          <select aria-label="Receita do catálogo" value={productId} onChange={e=>setProductId(e.target.value)} className={field}>
            <option value="">{catalog.length ? 'Selecione a receita' : 'Nenhuma receita encontrada'}</option>
            {catalog.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button type="button" className={`${button} mt-2`} disabled={!productId} onClick={addProduct}>Adicionar receita</button>
        </div>
      </section>
      <section className="rounded-xl border border-[#e5dad1] p-3">
        <h4 className="font-semibold">O que vou produzir</h4>
        {rows.length===0 && <p className="mt-2 text-stone-600">Não há peças pendentes neste pedido. Adicione outro pedido ou uma receita do catálogo.</p>}
        <ul className="divide-y divide-[#eee5dd]">{rows.map(row=><li key={row.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <label className="flex min-w-0 flex-1 items-start gap-2">
            <input type="checkbox" aria-label={`Incluir ${row.name}`} checked={row.included} className="mt-1 size-4 accent-[#a86149]"
              onChange={e=>setRows(current=>current.map(r=>r.key===row.key?{...r,included:e.target.checked}:r))} />
            <span><span className="block break-words font-medium">{row.name}</span><span className="block text-xs text-stone-600">{row.saleLabel ? `${row.saleLabel} · ${row.pending} a produzir ou separar` : 'Extra do catálogo'}{row.dueDate && ` · Entrega combinada: ${formatDate(row.dueDate)}`}</span></span>
          </label>
          <label className="flex items-center gap-2 text-xs text-stone-600">Qtd.
            <input type="number" min={0} max={999999} step={1} aria-label={`Quantidade de ${row.name}`} value={row.quantity || ''} className={`${field} !w-24`}
              onChange={e=>setRows(current=>current.map(r=>r.key===row.key?{...r,quantity:Math.max(0,Math.min(999999,Math.floor(Number(e.target.value)||0)))}:r))} />
          </label>
        </li>)}</ul>
      </section>
      {plan.selectedCount>0 && <section aria-label="Totais do planejamento" className="space-y-3">
        <h4 className="font-semibold">{plan.issues.length ? 'Totais parciais dos itens calculados' : 'Total para pesar'}</h4>
        {!!plan.issues.length && <div role="status" className="rounded-xl bg-amber-50 p-3 text-amber-950">
          <p className="font-semibold">Confira as receitas antes de usar esses totais:</p><ul className="list-disc pl-4">{plan.issues.map(issue=><li key={issue}>{issue}</li>)}</ul>
        </div>}
        <div className="grid gap-2 sm:grid-cols-2">{renderSummary('Cera',plan.waxGrams,plan.wax)}{renderSummary('Essência',plan.fragranceGrams,plan.fragrance)}</div>
        {!!plan.groups.length && <section className="rounded-xl border border-[#e5dad1] p-3">
          <h4 className="font-semibold">Preparos</h4>
          <p className="mb-1 text-xs text-stone-600">Só agrupo fórmulas com os mesmos ingredientes da mistura e na mesma proporção.</p>
          {plan.groups.map(group=><div key={group.rows[0].key} className="mt-2 border-t border-[#eee5dd] pt-2">
            <p className="font-medium">{group.mayCombine && group.rows.length>1 ? 'Pode preparar junto' : 'Conferir / preparar separado'}</p>
            <p className="text-xs text-stone-600">{group.rows.map(row=>`${row.quantity} × ${row.name}`).join(' · ')}</p>
            {groupList(group.ingredients)}
          </div>)}
        </section>}
        {!!plan.other.length && <details className="rounded-xl border border-[#e5dad1] p-3"><summary className="cursor-pointer font-semibold">Outros insumos e componentes</summary>{groupList(plan.other)}</details>}
      </section>}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#eee5dd] pt-3">
        <p className="text-xs text-stone-600">Salvar em Projetos não inicia a produção nem dá baixa.</p>
        <button type="button" disabled={!plan.selectedCount || !!plan.issues.length} className={`${button} bg-[#a86149] text-white`} onClick={()=>{
          const now = new Date().toISOString();
          onSave(projectFromProductionPlan(rows, products, sale, `project_${crypto.randomUUID()}`, now));
        }}>Salvar como projeto</button>
      </footer>
    </div>
  </ModalFrame>;
}
