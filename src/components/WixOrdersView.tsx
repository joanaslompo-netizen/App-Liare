import React, { useEffect, useMemo, useState } from 'react';
import type { WixOrdersSource } from '../hooks/useWixOrders';
import type { Material, Product, ProductionProject } from '../types';
import { eligibleWixRecipe, findWixRecipe, operationalWixItems, wixOrderForPlanning } from '../utils/wixOperationalOrders';
import { OrderProductionPlanner } from './OrderProductionPlanner';
import { formatDate } from '../utils/formatters';
import { deliveryCountdown, isAgreedDeliveryDate, saoPauloCalendarDate } from '../utils/wixAgreedDelivery';
import { deliveriesForOrder, type WixInternalDeliveries } from '../utils/wixInternalDeliveries';
import { WixOrderWorkDialog } from './WixOrderWorkDialog';

const btn='rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-40';
function AgreedDeliveryField({date,onSave}:{date:string;onSave:(date:string)=>void}) {
 const [draft,setDraft]=useState(date);
 useEffect(()=>setDraft(date),[date]);
 return <form className="my-3 flex flex-wrap items-end gap-2 rounded-lg bg-[#fbf8f5] p-3" onSubmit={event=>{
  event.preventDefault();
  if(isAgreedDeliveryDate(draft) && draft!==date) onSave(draft);
 }}>
  <label className="grid min-w-0 gap-1 text-sm font-medium">Data de entrega combinada
   <input type="date" className="min-w-0 rounded-lg border border-stone-300 bg-white px-2 py-2 text-base" value={draft} onChange={e=>setDraft(e.target.value)} min="1900-01-01" max="9999-12-31" required />
  </label>
  <button type="submit" className={btn} disabled={!isAgreedDeliveryDate(draft)||draft===date}>Salvar data</button>
  {date&&<button type="button" className="px-2 py-2 text-sm underline" onClick={()=>{setDraft('');onSave('');}}>Remover data</button>}
 </form>;
}
export function WixOrdersView({source,products,materials,projects,initialOrderId,onSaveProject,onOpenProject,agreedDeliveryDates,onSaveAgreedDeliveryDate,internalDeliveries,onRegisterInternalDelivery}:{source:WixOrdersSource;products:Product[];materials:Material[];projects:ProductionProject[];initialOrderId?:string;
 internalDeliveries?:WixInternalDeliveries;
 onRegisterInternalDelivery?:(orderId:string,request:{id:string;date:string;quantities:Record<string,number>})=>void;
 agreedDeliveryDates?:Record<string,string>;onSaveAgreedDeliveryDate?:(id:string,date:string)=>void;
 onSaveProject:(p:ProductionProject)=>void;onOpenProject:(id:string)=>void;
}) {
 const {orders,checked,busy,error,cached,refresh}=source;
 const [planning,setPlanning]=useState('');
 const [workOrderId,setWorkOrderId]=useState('');
 const workOrder=orders.find(order=>order.id===workOrderId);
 const [overrides,setOverrides]=useState<Record<string,string>>({});
 const [limit,setLimit]=useState(20);
 const [today,setToday]=useState(saoPauloCalendarDate);
 useEffect(()=>{
  const update=()=>setToday(saoPauloCalendarDate());
  const timer=window.setInterval(update,60_000);
  window.addEventListener('focus',update);
  return ()=>{window.clearInterval(timer);window.removeEventListener('focus',update);};
 },[]);
 const recipes=useMemo(()=>products.filter(eligibleWixRecipe).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')),[products]);
 const planningRows=useMemo(()=>orders.filter(o=>o.fulfillment==='NOT_FULFILLED').map(o=>wixOrderForPlanning(o,products,overrides)),[orders,products,overrides]);
 const selected=planningRows.find(p=>p.id===planning);
 return <section className="space-y-3 rounded-2xl border border-[#e5dad1] bg-[#fbf8f5] p-4 sm:p-5" aria-label="Pedidos em aberto">
  <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold">Pedidos em aberto{checked ? ` · ${orders.length}` : ''}</h2>
   {checked&&<p className="mt-1 text-xs text-stone-600">{cached||error?'Cópia da última consulta':'Sincronizado'}: {new Date(checked).toLocaleString('pt-BR')}</p>}
  </div><button type="button" className={btn} onClick={()=>void refresh()} disabled={busy}>{busy?'Sincronizando…':'Sincronizar pedidos'}</button></header>
  {busy&&!checked&&<p role="status" className="text-sm">Consultando a Wix…</p>}
  {error&&<p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm">{error}{checked?' Mantive a última lista salva.':''}</p>}
  {!busy&&checked&&!orders.length&&<p className="rounded-xl bg-white p-4 text-sm">{cached||error?'Não havia pedidos em aberto na última consulta.':'Não há pedidos em aberto na Wix.'}</p>}
  {orders.slice(0,limit).map(o=>{
   const linked=projects.filter(p=>p.sourceSaleIds?.includes('wix:'+o.id));
   const mapped=planningRows.find(p=>p.id==='wix:'+o.id);
   const partial=o.fulfillment==='PARTIALLY_FULFILLED';
   const rawDate=agreedDeliveryDates && Object.hasOwn(agreedDeliveryDates,o.id) ? agreedDeliveryDates[o.id] : undefined;
   const deliveryDate=isAgreedDeliveryDate(rawDate) ? rawDate : '';
   const countdown=deliveryDate ? deliveryCountdown(deliveryDate,today) : null;
   const history=deliveriesForOrder(internalDeliveries,o.id);
   return <article key={o.id} className="flex flex-wrap items-start gap-2 rounded-xl border border-stone-200 bg-white p-4">
    <details open={o.id===initialOrderId?true:undefined} className="min-w-0 basis-56 flex-1">
    <summary className="cursor-pointer"><strong>#{o.number||'–'}{o.customer?' · '+o.customer:''}</strong><span className="ml-2 text-xs text-stone-600">{mapped?.date?formatDate(mapped.date):''} · {partial?'Atendido parcialmente':o.paid?'Pago':'Pagamento não confirmado'}</span>
     {countdown&&<span className={`mt-1 block text-sm font-medium ${countdown.overdue?'text-[#a44132]':'text-[#65514c]'}`}>Entrega combinada: <time dateTime={deliveryDate}>{formatDate(deliveryDate)}</time> · {countdown.label}</span>}
     {history.length>0&&<span className="mt-1 block text-xs font-semibold text-[#65514c]">Entrega registrada no app</span>}
    </summary>
    {onSaveAgreedDeliveryDate&&<AgreedDeliveryField date={deliveryDate} onSave={date=>onSaveAgreedDeliveryDate(o.id,date)} />}
    <ul className="my-3 divide-y divide-stone-100">{o.items.map(i=><li className="py-2 text-sm" key={i.id}>
      <strong>{i.quantity} × {i.name}</strong>
      {i.options.length>0&&<p className="text-xs text-stone-600">{i.options.map(d=>d.name+': '+d.value).join(' · ')}</p>}
    </li>)}</ul>
    {!partial&&<ul className="mb-3 divide-y divide-stone-100">{operationalWixItems(o).map((i,index)=>{
      const found=findWixRecipe(i,products), id=o.id+':'+i.id, value=overrides[id]??found?.id??'';
      if(found&&!overrides[id])return null;
      return <li key={i.id+'-'+index} className="space-y-1 py-2 text-sm">
       <strong>{i.quantity} × {i.name}</strong>
       <label className="block text-xs">Receita do ateliê
        <select className="ml-2 max-w-full rounded-md border border-stone-300 px-2 py-1" value={value} onChange={e=>setOverrides(prev=>({...prev,[id]:e.target.value}))}>
         <option value="">Vincule a receita antes de calcular ou desmarque o item no planejamento</option>
         {recipes.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
       </label>
      </li>;
    })}</ul>}
    {partial&&<p className="text-sm text-amber-900">Parte do pedido já foi atendida. Confira na Wix o que ainda falta antes de planejar as quantidades em Projetos.</p>}
    {!!linked.length&&<div className="mb-2 space-y-1 text-sm"><strong>Já tem projeto:</strong>{linked.map(p=><button key={p.id} className="ml-2 underline" type="button" onClick={()=>onOpenProject(p.id)}>{p.name}</button>)}</div>}
    {!partial&&o.items.length>0&&<button type="button" className={btn} onClick={()=>{
     if(linked.length&&!confirm('Já existe um projeto para este pedido. Abrir outro planejamento?'))return;
     setPlanning('wix:'+o.id);
    }}>Planejar produção</button>}
    </details>
    {onRegisterInternalDelivery&&<button className={btn} type="button" onClick={()=>setWorkOrderId(o.id)} aria-label={`Abrir pedido #${o.number||'–'}`}>Abrir pedido</button>}
   </article>;
  })}
  {orders.length>limit&&<button type="button" className={btn} onClick={()=>setLimit(n=>n+20)}>Ver mais pedidos</button>}
  {workOrder&&onRegisterInternalDelivery&&<WixOrderWorkDialog order={workOrder}
   history={deliveriesForOrder(internalDeliveries,workOrder.id)} onClose={()=>setWorkOrderId('')}
   onRegister={request=>onRegisterInternalDelivery(workOrder.id,request)} />}
  {selected&&<OrderProductionPlanner key={selected.id} sale={selected} sales={planningRows.filter(o=>o.id===selected.id||!projects.some(p=>p.sourceSaleIds?.includes(o.id)))}
   products={products} materials={materials} onClose={()=>setPlanning('')} onSave={p=>{setPlanning('');onSaveProject(p);}} />}
 </section>;
}
