import React, { useState } from 'react';
import type { Product } from '../types';
import { eligibleWixStockProduct, findWixRecipe, linkedWixProduct, wixCatalogRecipe, wixCatalogRecipeKey, wixLineKey, type WixOperationalItem } from '../utils/wixOperationalOrders';
import type { WixStockReservation } from '../utils/wixStockReservations';

export function WixRecipeSelect({orderId,item,products,links,reservation,onLink}:{
 orderId:string;item:WixOperationalItem;products:Product[];links:Record<string,string>;
 reservation?:WixStockReservation;onLink:(productId:string,remember?:boolean)=>void;
}) {
 const automatic=findWixRecipe(item,products);
 const remembered=wixCatalogRecipe(item,products,links);
 const chosen=linkedWixProduct(item,orderId,products,links,reservation?.productId);
 const saved=reservation?.productId||links[wixLineKey(orderId,item.id)] || '';
 const options=products.filter(eligibleWixStockProduct).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 return <div className="space-y-1"><label className="flex flex-wrap items-center gap-2 text-xs text-stone-600">Receita do ateliê
  <select aria-label={`Receita do ateliê: ${item.name}`} disabled={!!reservation}
   className="max-w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm" value={saved}
   onChange={event=>onLink(event.target.value)}>
   <option value="">{remembered ? `Salva para o produto: ${remembered.name}` : automatic ? `Automática: ${automatic.name}` : 'Automática (sem correspondência)'}</option>
   {saved&&!options.some(option=>option.id===saved)&&<option value={saved} disabled>Receita vinculada indisponível</option>}
   {options.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
  </select>
  {reservation&&<span>Libere a reserva para trocar o vínculo.</span>}
 </label>
 {wixCatalogRecipeKey(item)&&chosen&&(remembered?.id===chosen.id
  ? <p className="text-xs text-emerald-800">Receita salva para os próximos pedidos deste produto.</p>
  : <button type="button" className="px-0 py-1 text-xs font-semibold text-[#7d4053] underline"
    onClick={()=>onLink(chosen.id,true)}>Usar esta receita nos próximos pedidos deste produto</button>)}
 </div>;
}

export function WixStockButtons({item,available,left,reservation,onReserve,onRelease}:{
 item:WixOperationalItem; available:number;left:number;reservation?:WixStockReservation;
 onReserve?:(quantity:number)=>Promise<void>;onRelease?:(quantity:number)=>Promise<void>;
}) {
 const reserved=reservation?.quantity??0;
 const max=Math.max(0,Math.min(available,left-reserved));
 const [draft,setDraft]=useState('1');
 const [busy,setBusy]=useState(false);
 const [feedback,setFeedback]=useState<{error:boolean;message:string}|null>(null);
 const quantity=Number(draft);
 const valid=Number.isSafeInteger(quantity)&&quantity>0;
 const run=async(action:(q:number)=>Promise<void>,message:string)=>{
  if(busy||!valid)return;
  setBusy(true);
  setFeedback(null);
  try { await action(quantity);setDraft('1');setFeedback({error:false,message}); }
  catch(error){setFeedback({error:true,message:error instanceof Error?error.message:'Não foi possível registrar.'});}
  finally {setBusy(false);}
 };
 return <div className="mt-2 space-y-1">
  <p className="text-xs text-stone-600">{reserved} na cesta{onReserve?` · ${available} livres na prateleira`:''}</p>
  {((max>0&&onReserve)||(reserved>0&&onRelease))&&<div className="flex flex-wrap items-center gap-2">
   <input aria-label={`Quantidade para separar ou devolver: ${item.name}`} type="number" min="1" inputMode="numeric"
    className="w-20 rounded-lg border border-stone-300 px-2 py-1.5 text-base" value={draft}
    onChange={event=>setDraft(event.target.value)} disabled={busy}/>
   {!!onReserve&&<button type="button" disabled={busy||!valid||quantity>max} onClick={()=>void run(onReserve,'Peças reservadas para o pedido.')}
    className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Reservar</button>}
   {reserved>0&&onRelease&&<button type="button" disabled={busy||!valid||quantity>reserved}
    onClick={()=>void run(onRelease,'Peças devolvidas à prateleira.')} className="px-2 py-1.5 text-xs underline disabled:opacity-40">Devolver à prateleira</button>}
  </div>}
  {feedback&&<p role={feedback.error?'alert':'status'} className={feedback.error?'text-xs text-rose-800':'text-xs text-emerald-800'}>{feedback.message}</p>}
 </div>;
}
