import React, { useEffect, useMemo, useState } from 'react';
import type { WixOrdersSource } from '../hooks/useWixOrders';
import type { Material, Product, ProductionProject, Sale } from '../types';
import { linkedWixProduct, wixOrderForPlanning, wixStockLines } from '../utils/wixOperationalOrders';
import { OrderProductionPlanner } from './OrderProductionPlanner';
import { formatDate } from '../utils/formatters';
import { deliveryCountdown, isAgreedDeliveryDate, saoPauloCalendarDate } from '../utils/wixAgreedDelivery';
import { deliveredCounts, deliveriesForOrder, type WixInternalDeliveries } from '../utils/wixInternalDeliveries';
import { WixOrderStatusField, type requestOrderStatus } from './WixOrderStatusField';
import { WixOrderWhatsAppLink } from './WixOrderWhatsAppLink';
import { WixOrderWorkDialog } from './WixOrderWorkDialog';
import { reservableStock, type WixStockReservation } from '../utils/wixStockReservations';

const ownerOrderPanel='https://liare-painel-de-pedidos.joanaslompo.chatgpt.site/';
const btn='rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-40';
function AgreedDeliveryField({date,onSave}:{date:string;onSave:(date:string)=>void}) {
 const [editing,setEditing]=useState(false);
 const [draft,setDraft]=useState(date);
 useEffect(()=>setDraft(date),[date]);
 if(!editing)return <button type="button" onClick={()=>{setDraft(date);setEditing(true);}}
  className="px-1 py-2 text-xs font-medium text-[#7d4053] underline underline-offset-2">
  {date?'Editar data de entrega':'+ Adicionar data de entrega'}
 </button>;
 return <form className="flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-stone-200 bg-white p-2" onSubmit={event=>{
  event.preventDefault();
  if(isAgreedDeliveryDate(draft)&&draft!==date){onSave(draft);setEditing(false);}
 }}>
   <input type="date" aria-label="Data de entrega combinada" autoFocus className="min-w-0 rounded-md border border-stone-300 px-2 py-1 text-base"
    value={draft} onChange={e=>setDraft(e.target.value)} min="1900-01-01" max="9999-12-31" required />
  <button type="submit" className="px-2 py-1 text-xs font-semibold disabled:opacity-40" disabled={!isAgreedDeliveryDate(draft)||draft===date}>Salvar data</button>
  <button type="button" className="px-2 py-1 text-xs underline" onClick={()=>setEditing(false)}>Cancelar</button>
  {date&&<button type="button" className="px-2 py-1 text-xs underline" onClick={()=>{onSave('');setEditing(false);}}>Remover data</button>}
 </form>;
}
const noLinks: Record<string,string>={};
const noReservations: WixStockReservation[]=[];
export function WixOrdersView({source,products,materials,projects,initialOrderId,onSaveProject,onOpenProject,agreedDeliveryDates,onSaveAgreedDeliveryDate,internalDeliveries,onRegisterInternalDelivery,recipeLinks=noLinks,onRecipeLink,stockReservations=noReservations,legacySales=[],onReserve,onRelease,loadStatus}:{source:WixOrdersSource;products:Product[];materials:Material[];projects:ProductionProject[];initialOrderId?:string;
 internalDeliveries?:WixInternalDeliveries;loadStatus?:typeof requestOrderStatus;
 recipeLinks?:Record<string,string>;onRecipeLink?:(orderId:string,itemId:string,productId:string,remember?:boolean)=>void;
 stockReservations?:WixStockReservation[];legacySales?:Sale[];
 onReserve?:(orderId:string,itemId:string,productId:string,quantity:number)=>Promise<void>;
 onRelease?:(orderId:string,itemId:string,quantity:number,disposition?:'shelf'|'delivered')=>Promise<void>;
 onRegisterInternalDelivery?:(orderId:string,request:{id:string;date:string;quantities:Record<string,number>})=>void|Promise<void>;
 agreedDeliveryDates?:Record<string,string>;onSaveAgreedDeliveryDate?:(id:string,date:string)=>void;
 onSaveProject:(p:ProductionProject)=>void;onOpenProject:(id:string)=>void;
}) {
 const {orders,checked,busy,error,cached,refresh}=source;
 const [planning,setPlanning]=useState('');
 const [workOrderId,setWorkOrderId]=useState('');
 const workOrder=orders.find(order=>order.id===workOrderId);
 const [reservationNotice,setReservationNotice]=useState('');
 const [finishedNotice,setFinishedNotice]=useState<{text:string;whatsappNumber?:string}|null>(null);
 const [limit,setLimit]=useState(20);
 const [today,setToday]=useState(saoPauloCalendarDate);
 useEffect(()=>{
  const update=()=>setToday(saoPauloCalendarDate());
  const timer=window.setInterval(update,60_000);
  window.addEventListener('focus',update);
  return ()=>{window.clearInterval(timer);window.removeEventListener('focus',update);};
 },[]);
 // Wix does not supply per-line fulfillment counts here. Don't infer the
 // remaining quantities for orders marked partially fulfilled in Wix itself.
 const planningRows=useMemo(()=>orders.filter(o=>o.fulfillment==='NOT_FULFILLED').map(o=>wixOrderForPlanning(o,products,recipeLinks,{
  internalDeliveries,stockReservations,
  agreedDeliveryDate:agreedDeliveryDates && Object.hasOwn(agreedDeliveryDates,o.id) ? agreedDeliveryDates[o.id] : undefined,
 })),[orders,products,recipeLinks,internalDeliveries,stockReservations,agreedDeliveryDates]);
 const selected=planningRows.find(p=>p.id===planning);
 const closedReservations=checked&&!cached&&!error&&!busy ? stockReservations.filter(row=>!orders.some(order=>order.id===row.orderId)) : [];
 return <section className="space-y-3 rounded-2xl border border-[#e5dad1] bg-[#fbf8f5] p-4 sm:p-5" aria-label="Pedidos em aberto">
  <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold">Pedidos em aberto{checked ? ` · ${orders.length}` : ''}</h2>
   {checked&&<p className="mt-1 text-xs text-stone-600">{cached||error?'Cópia da última consulta':'Sincronizado'}: {new Date(checked).toLocaleString('pt-BR')}</p>}
  </div><div className="flex flex-wrap items-center gap-3">
   <a href={ownerOrderPanel} target="_blank" rel="noopener noreferrer" className="text-xs font-medium underline underline-offset-2">Avisos no WhatsApp</a>
   <button type="button" className={btn} onClick={()=>void refresh()} disabled={busy}>{busy?'Sincronizando…':'Sincronizar pedidos'}</button>
  </div></header>
  {busy&&!checked&&<p role="status" className="text-sm">Consultando a Wix…</p>}
  {error&&<p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm">{error}{checked?' Mantive a última lista salva.':''}</p>}
  {!busy&&checked&&!orders.length&&<p className="rounded-xl bg-white p-4 text-sm">{cached||error?'Não havia pedidos em aberto na última consulta.':'Não há pedidos em aberto na Wix.'}</p>}
  {finishedNotice&&<div className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
   <p role="status">{finishedNotice.text}</p>
   <WixOrderWhatsAppLink number={finishedNotice.whatsappNumber} />
   <a className="mt-1 inline-block underline underline-offset-2" target="_blank" rel="noopener noreferrer"
    href={ownerOrderPanel}>Abrir painel para enviar o WhatsApp manualmente</a>
  </div>}
  {orders.slice(0,limit).map(o=>{
   const linked=projects.filter(p=>p.sourceSaleIds?.includes('wix:'+o.id));
   const mapped=planningRows.find(p=>p.id==='wix:'+o.id);
   const partial=o.fulfillment==='PARTIALLY_FULFILLED';
   const rawDate=agreedDeliveryDates && Object.hasOwn(agreedDeliveryDates,o.id) ? agreedDeliveryDates[o.id] : undefined;
   const deliveryDate=isAgreedDeliveryDate(rawDate) ? rawDate : '';
   const countdown=deliveryDate ? deliveryCountdown(deliveryDate,today) : null;
   const history=deliveriesForOrder(internalDeliveries,o.id);
   const deliveredByItem=deliveredCounts(history);
   const reservedByLine=new Map(stockReservations.filter(row=>row.orderId===o.id).map(row=>[row.itemId,row]));
   const stockByItem=new Map<string,ReturnType<typeof wixStockLines>>();
   for(const line of wixStockLines(o)){
    const lines=stockByItem.get(line.parentId)??[];
    lines.push(line);
    stockByItem.set(line.parentId,lines);
   }
   return <article key={o.id} className="grid min-w-0 items-start gap-3 rounded-xl border border-stone-200 bg-white p-3 grid-cols-[minmax(0,1fr)_minmax(7.75rem,40%)] sm:grid-cols-[minmax(0,1fr)_13rem] sm:px-4">
    <details open={o.id===initialOrderId?true:undefined} className="min-w-0">
    <summary className="cursor-pointer break-words"><strong className="underline decoration-stone-300 underline-offset-2">#{o.number||'–'}{o.customer?' · '+o.customer:''}</strong><span className="ml-2 text-xs text-stone-600">{mapped?.date?formatDate(mapped.date):''} · {partial?'Atendido parcialmente':o.paid?'Pago':'Pagamento não confirmado'}</span>
     {countdown&&<span className={`mt-1 block text-sm font-medium ${countdown.overdue?'text-[#a44132]':'text-[#65514c]'}`}>Entrega combinada: <time dateTime={deliveryDate}>{formatDate(deliveryDate)}</time> · {countdown.label === 'Amanhã' ? <strong className="font-bold">{countdown.label}</strong> : countdown.label}</span>}
     {history.length>0&&<span className="mt-1 block text-xs font-semibold text-[#65514c]">Entrega registrada no app</span>}
    </summary>
    <ul className="my-2 divide-y divide-stone-100">{o.items.map(i=><li className="space-y-1 py-2 text-sm" key={i.id}>
      <strong>{i.quantity} × {i.name}</strong>
      {i.options.length>0&&<p className="text-xs text-stone-600">{i.options.map(d=>d.name+': '+d.value).join(' · ')}</p>}
      {i.packingGift!==true&&stockByItem.get(i.id)?.map(({item:line})=>{
       const reservation=reservedByLine.get(line.id);
       const product=linkedWixProduct(line,o.id,products,recipeLinks,reservation?.productId);
       const delivered=Math.min(line.quantity,deliveredByItem.get(i.id)??0);
       const reserved=reservation?.quantity??0;
       const available=product?reservableStock(product,legacySales):null;
       const toDeliver=partial?null:Math.max(0,line.quantity-delivered);
       const toSeparate=toDeliver===null?null:Math.max(0,toDeliver-reserved);
       return <div key={line.id} className="rounded-lg bg-stone-50 px-2 py-1.5">
        {line.id!==i.id&&<p className="mb-1 text-xs font-semibold">{line.name}</p>}
        <dl className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-stone-700">
         <div><dt className="inline">Entregues: </dt><dd className="inline font-semibold">{delivered}</dd></div>
         <div><dt className="inline">Faltam entregar: </dt><dd className="inline font-semibold">{toDeliver??'—'}</dd></div>
         <div><dt className="inline">Reservados: </dt><dd className="inline font-semibold">{reserved}</dd></div>
         <div><dt className="inline">Estoque livre: </dt><dd className="inline font-semibold">{available??'—'}</dd></div>
         <div><dt className="inline">Faltam separar: </dt><dd className="inline font-semibold">{toSeparate??'—'}</dd></div>
        </dl>
        {available===null&&<p className="mt-1 text-xs text-stone-600">Estoque não vinculado.</p>}
       </div>;
      })}
    </li>)}</ul>
    {partial&&<p className="text-sm text-amber-900">Parte do pedido já foi atendida. Confira na Wix o que ainda falta antes de planejar as quantidades em Projetos.</p>}
    {!!linked.length&&<div className="mb-2 space-y-1 text-sm"><strong>Já tem projeto:</strong>{linked.map(p=><button key={p.id} className="ml-2 underline" type="button" onClick={()=>onOpenProject(p.id)}>{p.name}</button>)}</div>}
    <div className="flex flex-wrap items-center gap-2">
    {onRegisterInternalDelivery&&<button className={btn} type="button" onClick={()=>setWorkOrderId(o.id)} aria-label={`Abrir pedido #${o.number||'–'}`}>Abrir pedido</button>}
    {!partial&&o.items.some(item=>item.packingGift!==true)&&<button type="button" className={btn} onClick={()=>{
     if(linked.length&&!confirm('Já existe um projeto para este pedido. Abrir outro planejamento?'))return;
     setPlanning('wix:'+o.id);
    }}>Planejar produção</button>}
    </div>
    <WixOrderWhatsAppLink number={o.whatsappNumber} missing={cached?'Sincronize para consultar o telefone do pedido.':'Sem telefone do comprador na Wix.'} />
    {onSaveAgreedDeliveryDate&&<AgreedDeliveryField date={deliveryDate} onSave={date=>onSaveAgreedDeliveryDate(o.id,date)} />}
    </details>
    <WixOrderStatusField id={o.id} number={o.number||'–'} checked={checked} load={loadStatus}
     onFinalSaved={label=>{
      setFinishedNotice({text:`Pedido #${o.number||'–'} confirmado: ${label}.`,whatsappNumber:o.whatsappNumber});
      void refresh();
     }} />
   </article>;
  })}
  {orders.length>limit&&<button type="button" className={btn} onClick={()=>setLimit(n=>n+20)}>Ver mais pedidos</button>}
  {closedReservations.length>0&&onRelease&&<details className="rounded-xl border border-stone-200 bg-white p-3 text-sm">
   <summary className="cursor-pointer font-medium">Reservas de pedidos fora da lista ({closedReservations.length})</summary>
   <p className="my-2 text-xs text-stone-600">Confira se a peça foi entregue ou voltou para a prateleira. Nada é devolvido automaticamente.</p>
   {closedReservations.map(row=><div key={row.orderId+':'+row.itemId} className="flex flex-wrap items-center gap-2 border-t py-2">
    <span>#{row.orderNumber} · {row.quantity} × {row.name}</span>
    {(['shelf','delivered'] as const).map(disposition=><button key={disposition} type="button" className="px-1 text-xs underline"
     onClick={async()=>{
      const action=disposition==='shelf'?'devolver à prateleira':'dar saída sem devolver';
      if(!window.confirm(`Confirma ${action} para ${row.quantity} unidade(s) do pedido #${row.orderNumber}?`))return;
      try{await onRelease(row.orderId,row.itemId,row.quantity,disposition);setReservationNotice('Reserva atualizada.');}
      catch(e){setReservationNotice(e instanceof Error?e.message:'Não foi possível atualizar.');}
     }}>{disposition==='shelf'?'Devolver à prateleira':'Dar saída (foi entregue)'}</button>)}
   </div>)}
  </details>}
  {reservationNotice&&<p role="status" className="text-sm">{reservationNotice}</p>}
  {workOrder&&onRegisterInternalDelivery&&<WixOrderWorkDialog order={workOrder}
   history={deliveriesForOrder(internalDeliveries,workOrder.id)} onClose={()=>setWorkOrderId('')}
   onRegister={request=>onRegisterInternalDelivery(workOrder.id,request)}
   products={products} links={recipeLinks} legacySales={legacySales}
   reservations={stockReservations.filter(row=>row.orderId===workOrder.id)}
   onLink={onRecipeLink?(itemId,productId,remember)=>onRecipeLink(workOrder.id,itemId,productId,remember):undefined}
   onReserve={onReserve?(itemId,productId,quantity)=>onReserve(workOrder.id,itemId,productId,quantity):undefined}
   onRelease={onRelease?(itemId,quantity)=>onRelease(workOrder.id,itemId,quantity):undefined} />}
  {selected&&<OrderProductionPlanner key={selected.id} sale={selected} sales={planningRows.filter(o=>o.id===selected.id||!projects.some(p=>p.sourceSaleIds?.includes(o.id)))}
   products={products} materials={materials} onClose={()=>setPlanning('')} onSave={p=>{setPlanning('');onSaveProject(p);}} />}
 </section>;
}

