import { WixOrderStatusField } from './WixOrderStatusField';
import React, { useId, useRef, useState } from 'react';
import { ModalFrame } from './ModalFrame';
import { formatDate } from '../utils/formatters';
import { saoPauloCalendarDate } from '../utils/wixAgreedDelivery';
import { deliveredCounts, type InternalDelivery } from '../utils/wixInternalDeliveries';
import { linkedWixProduct, wixStockLines, type WixOperationalOrder } from '../utils/wixOperationalOrders';
import type { Product, Sale } from '../types';
import { reservableStock, type WixStockReservation } from '../utils/wixStockReservations';
import { WixRecipeSelect, WixStockButtons } from './WixStockLineControls';

const btn='rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-40';
const input='w-full min-w-0 rounded-lg border border-stone-300 bg-white px-2 py-2 text-base';
export function WixOrderWorkDialog({order,history,onClose,onRegister,products=[],links={},legacySales=[],reservations=[],onLink,onReserve,onRelease,onFinalStatusSaved}:{
  order:WixOperationalOrder;history:InternalDelivery[];onClose:()=>void;
  onRegister:(request:{id:string;date:string;quantities:Record<string,number>})=>void|Promise<void>;
  products?:Product[]; links?:Record<string,string>; legacySales?:Sale[]; reservations?:WixStockReservation[];
  onLink?:(itemId:string,productId:string)=>void;
  onReserve?:(itemId:string,productId:string,quantity:number)=>Promise<void>;
  onRelease?:(itemId:string,quantity:number)=>Promise<void>;
  onFinalStatusSaved?:(label:string)=>void;
}) {
  const today=saoPauloCalendarDate();
  const formId=useId();
  const submitting=useRef(false);
  const [busy,setBusy]=useState(false);
  const [date,setDate]=useState(today);
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [feedback,setFeedback]=useState<{error:boolean;text:string}|null>(null);
  const counts=deliveredCounts(history);
  const remaining=order.items.reduce((total,item)=>total+Math.max(0,item.quantity-(counts.get(item.id)??0)),0);
  const hasDraft=Object.values(draft).some(value=>value!=='');
  return <ModalFrame aria-label={`Pedido #${order.number||'–'}`} onClose={onClose} className="liare-form-dialog bg-stone-900/60 p-4">
   <div className="w-full max-w-3xl space-y-4 rounded-2xl bg-white p-4 text-[#352f2b] sm:p-6">
    <header className="flex items-start justify-between gap-3">
     <div><h2 className="text-xl font-semibold">Pedido #{order.number||'–'}{order.customer?' · '+order.customer:''}</h2>
      <p className="mt-1 text-sm text-stone-600">{remaining===0&&order.items.length?'Todas as unidades registradas como entregues no app.':remaining===1?'1 unidade a entregar':`${remaining} unidades a entregar`}</p></div>
     <button type="button" onClick={onClose} className={btn}>Fechar</button>
    </header>
    {onFinalStatusSaved&&<WixOrderStatusField id={order.id} onFinalSaved={onFinalStatusSaved}/>}
    <form id={formId} aria-label="Registrar entrega interna" onSubmit={async event=>{
     event.preventDefault();
     if (submitting.current) return;
     submitting.current=true;setBusy(true);
     const quantities=Object.fromEntries(Object.entries(draft).filter(([,value])=>value!=='').map(([id,value])=>[id,Number(value)]));
     try {
      await onRegister({date,quantities,id:crypto.randomUUID()});
      setDraft({});
      setFeedback({error:false,text:'Entrega registrada no app.'});
     } catch(error) {
      setFeedback({error:true,text:error instanceof Error ? error.message : 'Não foi possível registrar a entrega.'});
     } finally {submitting.current=false;setBusy(false);}
    }} />
    <div className="space-y-3">
     <div>
      <h3 className="font-semibold">Itens do pedido</h3>
      <p className="text-sm text-stone-600">Reserve o que colocou na cesta e registre as unidades entregues. Nada é enviado à Wix.</p>
     </div>
     {!order.items.length&&<p className="text-sm text-stone-600">Não há itens disponíveis. Atualize os pedidos para conferir.</p>}
     <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 px-3">
      {order.items.map(item=>{
       const delivered=counts.get(item.id)??0;
       const left=Math.max(0,item.quantity-delivered);
       const value=Object.hasOwn(draft,item.id)?draft[item.id]:'';
       return <li key={item.id} className="space-y-2 py-3"><div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
         <p className="break-words text-sm font-semibold">{item.name}</p>
         {item.packingGift===true&&<p className="text-xs font-semibold text-[#7d4053]">Brinde: incluir na embalagem.</p>}
         {!!item.options.length&&<p className="break-words text-xs text-stone-600">{item.options.map(option=>`${option.name}: ${option.value}`).join(' · ')}</p>}
         <p className="mt-1 text-sm">{item.quantity} no pedido · {delivered} entregues · {left} faltam</p>
        </div>
        {left>0&&<label className="grid w-36 gap-1 text-xs">Entreguei agora
         <input className={input} type="number" form={formId} disabled={busy} inputMode="numeric" min="1" max={left} step="1"
          aria-label={`Unidades entregues: ${item.name}`} value={value} placeholder="0"
          onChange={event=>{const next=event.target.value;setDraft(prev=>({...prev,[item.id]:next}));setFeedback(null);}}/>
        </label>}
       </div>
       {item.packingGift!==true&&(onLink||onReserve||onRelease)&&wixStockLines({...order,items:[item]}).map(({item:line})=>{
        const reservation=reservations.find(row=>row.itemId===line.id);
        const product=linkedWixProduct(line,order.id,products,links);
        return <div key={line.id} className="rounded-lg bg-[#fbf8f5] p-2.5">
         {line.id!==item.id&&<p className="mb-1 text-xs font-semibold">{line.name}</p>}
         <p className="text-xs text-stone-600">{product ? `Receita: ${product.name}` : 'Sem receita correspondente. Confira em Ajustes do pedido.'}</p>
         {product||reservation ? <WixStockButtons item={line} available={product?reservableStock(product,legacySales):0} left={left}
          reservation={reservation} onReserve={product&&onReserve?(quantity)=>onReserve(line.id,product.id,quantity):undefined}
          onRelease={onRelease?(quantity)=>onRelease(line.id,quantity):undefined} /> : null}
        </div>;
       })}
       </li>;
      })}
     </ul>
     {remaining>0&&<div className="flex flex-wrap items-end gap-3">
      <label className="grid min-w-0 gap-1 text-xs">Data da entrega
       <input type="date" form={formId} disabled={busy} required className={input} max={today} value={date} onChange={e=>setDate(e.target.value)}/>
      </label>
      <button type="submit" form={formId} className="rounded-xl bg-[#7d4053] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40" disabled={!hasDraft||busy}>{busy?'Registrando…':'Registrar entrega'}</button>
     </div>}
     {feedback&&<p role={feedback.error?'alert':'status'} className={feedback.error?'text-sm text-rose-800':'text-sm text-emerald-800'}>{feedback.text}</p>}
    </div>
    {onLink&&order.items.some(item=>item.packingGift!==true)&&<details className="rounded-xl border border-stone-200 p-3 text-sm">
     <summary className="cursor-pointer font-semibold">Ajustes do pedido</summary>
     <div className="mt-3 space-y-3">
      <p className="text-xs text-stone-600">O app vincula a receita pelo nome. Altere aqui só se precisar.</p>
      {wixStockLines(order).filter(({item})=>item.packingGift!==true).map(({item})=><div key={item.id} className="space-y-1">
       <p className="text-xs font-semibold">{item.name}</p>
       <WixRecipeSelect orderId={order.id} item={item} products={products} links={links}
        reservation={reservations.find(row=>row.itemId===item.id)} onLink={productId=>onLink(item.id,productId)} />
      </div>)}
     </div>
    </details>}
    {history.length>0&&<section aria-label="Histórico de entregas" className="rounded-xl bg-[#fbf8f5] p-3 text-sm">
     <h3 className="font-semibold">Histórico de entregas</h3>
     <ul className="mt-2 divide-y divide-stone-200">{history.slice().reverse().map(batch=><li key={batch.id} className="py-2">
      <time dateTime={batch.date} className="font-medium">{formatDate(batch.date)}</time>
      <p className="break-words">{batch.items.map(item=>`${item.quantity} × ${item.name}`).join(' · ')}</p>
     </li>)}</ul>
    </section>}
   </div>
  </ModalFrame>;
}
