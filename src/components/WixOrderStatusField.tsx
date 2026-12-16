import React, {useEffect, useRef, useState} from 'react';
import {auth} from '../lib/firebase';

export type Stage = 'recebido'|'separacao'|'retirada'|'enviado'|'entregue';
export type Status = {stage:Stage; next:Stage[]; pickup:boolean; reviewed:boolean; pending:boolean; at:string};
const names:Record<Stage,string>={recebido:'Pedido recebido',separacao:'Em separação',retirada:'Pronto para retirada',enviado:'Enviado',entregue:'Entregue'};
export const statusLabel=(s:Stage,pickup:boolean)=>s==='entregue'&&pickup?'Retirado':names[s];
const errors:Record<string,string>={
 sign_in:'Entre na conta da empresa para atualizar o status.',
 not_allowed:'Só a conta da empresa pode alterar o status.',
 not_ready:'A atualização pelo app ainda não está disponível.',
 not_found:'O pedido não está disponível para atualização.',
 recheck:'A Wix ainda não confirmou ou o pedido mudou. Confira o status antes de tentar de novo.',
};
export async function requestOrderStatus(id:string, next?:{status:Status;stage:Stage},signal?:AbortSignal):Promise<Status>{
 const user=auth.currentUser;
 if(!user)throw Error('sign_in');
 const token=await user.getIdToken();
 if(signal?.aborted)throw Error('cancelled');
 const reply=await fetch('/api/wix-order-status',{method:'POST',cache:'no-store',signal,
  headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify(next?{id,op:'stage',stage:next.stage,expectedStage:next.status.stage,expectedUpdatedAt:next.status.at}:{id,op:'read'})});
 const payload=await reply.json();
 if(!reply.ok)throw Error(payload.error||'temporary');
 return payload as Status;
}
// Keep the list responsive without making every row contact Wix at once.
let activeReads=0;
const waitingReads:(()=>void)[]=[];
function queuedStatus(id:string,signal:AbortSignal,load:typeof requestOrderStatus):Promise<Status>{
 return new Promise((resolve,reject)=>{
  const read=()=>{
   if(signal.aborted){reject(Error('cancelled'));waitingReads.shift()?.();return;}
   activeReads++;
   void Promise.resolve().then(()=>load(id,undefined,signal)).then(resolve,reject).finally(()=>{
    activeReads--;waitingReads.shift()?.();
   });
  };
  if(activeReads<3)read();else waitingReads.push(read);
 });
}
export function WixOrderStatusField({id,number,checked,onFinalSaved,load=requestOrderStatus}:{
 id:string;number:string;checked?:string;onFinalSaved?:(label:string)=>void;load?:typeof requestOrderStatus
}){
 const [status,setStatus]=useState<Status|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(true);
 const [selected,setSelected]=useState<Stage|null>(null);
 const [notice,setNotice]=useState('');
 const [refresh,setRefresh]=useState(0);
 const busy=useRef(false);
 const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  if(busy.current)return;
  const a=new AbortController();
  setLoading(true);setStatus(null);setSelected(null);setError('');
  void queuedStatus(id,a.signal,load).then(v=>{if(!a.signal.aborted)setStatus(v);})
    .catch(e=>{if(!a.signal.aborted)setError(errors[e?.message]||'Não consegui consultar o status agora.');})
    .finally(()=>{if(!a.signal.aborted)setLoading(false);});
  return()=>a.abort();
 },[id,load,refresh,checked]);
 const save=async()=>{
  if(busy.current||!status||!selected)return;
  busy.current=true;setLoading(true);setError('');setNotice('');
  try{
   const result=await load(id,{status,stage:selected});
   if(!mounted.current)return;
   const label=statusLabel(result.stage,result.pickup);
   setStatus(result);setSelected(null);setNotice('Status atualizado: '+label+'.');
   if(result.reviewed&&selected==='entregue')onFinalSaved?.(label);
  }catch(e){if(mounted.current){setStatus(null);setSelected(null);setError(errors[e instanceof Error?e.message:'']||'Não consegui confirmar a mudança. Confira o status antes de tentar de novo.');}}
  finally{busy.current=false;if(mounted.current)setLoading(false);}
 };
 const label=status ? status.reviewed&&status.stage!=='entregue'?'Atendido na Wix':statusLabel(status.stage,status.pickup) : '';
 const display=loading?(selected?'Confirmando…':'Consultando…'):label||'Indisponível';
 return <div className="min-w-0 text-xs">
  <label className="grid gap-1 font-medium text-stone-600">
   <span>Status do pedido</span>
   <span className="relative flex min-h-9 items-center justify-between gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-[#7d4053] focus-within:ring-2 focus-within:ring-[#7d4053]">
    <span aria-hidden="true" className="min-w-0 break-words">{display}</span>
    {!!status?.next.length&&!loading&&!selected&&<span aria-hidden="true">⌄</span>}
    <select aria-label={`Status do pedido #${number}`} disabled={loading||!status?.next.length||!!selected}
     value="" onChange={event=>setSelected(event.target.value as Stage)}
     className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0 disabled:cursor-default">
     <option value="">{display}</option>
     {status?.next.map(step=><option key={step} value={step}>
      {status.pending?'Conferir finalização':statusLabel(step,status.pickup)}
     </option>)}
    </select>
   </span>
  </label>
  {status?.pending&&!loading&&<p className="mt-2 text-amber-900">A finalização ainda está pendente na Wix.</p>}
  {selected&&status&&<div className="mt-2 space-y-2">
   <p>{selected==='entregue'?'Confirme só se todos os itens já foram entregues ou retirados. Isso conclui o pedido na Wix, sem alterar o pagamento nem enviar WhatsApp.':'Atualizar para '+statusLabel(selected,status.pickup)+'?'}</p>
   <div className="flex flex-wrap gap-2"><button type="button" disabled={loading} onClick={()=>void save()} className="rounded-lg bg-[#7d4053] px-3 py-1.5 font-semibold text-white disabled:opacity-50">Confirmar</button>
   <button type="button" disabled={loading} onClick={()=>setSelected(null)} className="px-2 underline disabled:opacity-50">Cancelar</button></div>
  </div>}
  {error&&<div className="mt-2"><p role="alert" className="text-rose-800">{error}</p>
    <button type="button" className="mt-1 underline" onClick={()=>setRefresh(x=>x+1)}>Conferir status</button></div>}
  {notice&&<p role="status" className="mt-2 text-emerald-900">{notice}</p>}
 </div>;
}
