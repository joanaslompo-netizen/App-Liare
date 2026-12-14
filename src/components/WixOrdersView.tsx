import React, { useEffect, useMemo, useRef, useState } from 'react';
import { auth } from '../lib/firebase';
import type { Material, Product, ProductionProject } from '../types';
import { eligibleWixRecipe, findWixRecipe, operationalWixItems, wixOrderForPlanning, type WixOperationalOrder } from '../utils/wixOperationalOrders';
import { OrderProductionPlanner } from './OrderProductionPlanner';
import { formatDate } from '../utils/formatters';

const btn='rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-40';
const prettyError=(error:string)=>({
 sign_in_required:'Entre na conta da empresa para consultar os pedidos.',not_allowed:'Conta sem autorização para consultar os pedidos.',
 not_configured:'A conexão segura com a Wix ainda não foi habilitada.',wix_permission:'A credencial ainda não tem acesso de leitura aos pedidos na Wix.'
}[error]||'Não consegui consultar a Wix agora. Tente novamente.');

export function WixOrdersView({products,materials,projects,initialOrderId,onSaveProject,onOpenProject}:{products:Product[];materials:Material[];projects:ProductionProject[];initialOrderId?:string;
 onSaveProject:(p:ProductionProject)=>void;onOpenProject:(id:string)=>void;
}) {
 const [orders,setOrders]=useState<WixOperationalOrder[]>([]);
 const [ready,setReady]=useState(false);
 const [busy,setBusy]=useState(false);
 const [checked,setChecked]=useState('');
 const [error,setError]=useState('');
 const [planning,setPlanning]=useState('');
 const [overrides,setOverrides]=useState<Record<string,string>>({});
 const [limit,setLimit]=useState(20);
 const active=useRef<AbortController|null>(null);
 const recipes=useMemo(()=>products.filter(eligibleWixRecipe).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')),[products]);
 const planningRows=useMemo(()=>orders.filter(o=>o.fulfillment==='NOT_FULFILLED').map(o=>wixOrderForPlanning(o,products,overrides)),[orders,products,overrides]);
 const selected=planningRows.find(p=>p.id===planning);
 const query=async()=>{
   if(active.current&&!active.current.signal.aborted)return;
   const c=new AbortController();active.current=c;
   setBusy(true);setError('');
   try{
     const token=await auth.currentUser?.getIdToken();
     if(!token)throw Error('sign_in_required');
     const raw=await fetch('/api/wix-orders',{headers:{Authorization:'Bearer '+token},cache:'no-store',signal:c.signal});
     const data=await raw.json();
     if(!raw.ok||!Array.isArray(data.orders))throw Error(data.error||'temporary');
     if(!c.signal.aborted){setOrders(data.orders);setReady(true);setChecked(data.checkedAt);setLimit(prev=>Math.max(20,prev));}
   }catch(e){if(!c.signal.aborted)setError(prettyError(e instanceof Error?e.message:''));}
   finally{if(active.current===c){active.current=null;if(!c.signal.aborted)setBusy(false);}}
 };
 useEffect(()=>{void query();return()=>{active.current?.abort();active.current=null;};},[]);
 return <section className="space-y-4" aria-label="Pedidos da Wix">
  <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-2xl font-bold">Pedidos da Wix</h2>
   <p className="text-sm text-stone-600">Os pedidos ficam na Wix. Aqui você consulta e organiza a produção.</p>
   {checked&&<p className="mt-1 text-xs text-stone-500">Consulta: {new Date(checked).toLocaleString('pt-BR')}</p>}
  </div><button type="button" className={btn} onClick={()=>void query()} disabled={busy}>Atualizar pedidos</button></header>
  {busy&&<p role="status">Consultando a Wix…</p>}
  {error&&<p role="alert" className="rounded-xl bg-amber-50 p-3">{error}{ready?' A lista abaixo é da última consulta.':''}</p>}
  {!busy&&ready&&!orders.length&&<p className="rounded-xl bg-white p-4">Não há pedidos da Wix aguardando atendimento.</p>}
  {orders.slice(0,limit).map(o=>{
   const linked=projects.filter(p=>p.sourceSaleIds?.includes('wix:'+o.id));
   const mapped=planningRows.find(p=>p.id==='wix:'+o.id);
   const partial=o.fulfillment==='PARTIALLY_FULFILLED';
   return <details key={o.id} open={o.id===initialOrderId?true:undefined} className="rounded-xl border border-stone-200 bg-white p-4">
    <summary className="cursor-pointer"><strong>#{o.number||'–'}{o.customer?' · '+o.customer:''}</strong><span className="ml-2 text-xs text-stone-600">{mapped?.date?formatDate(mapped.date):''} · {partial?'Atendido parcialmente':o.paid?'Pago':'Pagamento não confirmado'}</span></summary>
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
   </details>;
  })}
  {orders.length>limit&&<button type="button" className={btn} onClick={()=>setLimit(n=>n+20)}>Ver mais pedidos</button>}
  {selected&&<OrderProductionPlanner key={selected.id} sale={selected} sales={planningRows.filter(o=>o.id===selected.id||!projects.some(p=>p.sourceSaleIds?.includes(o.id)))}
   products={products} materials={materials} onClose={()=>setPlanning('')} onSave={p=>{setPlanning('');onSaveProject(p);}} />}
 </section>;
}
