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
export function WixOrderStatusField({id,onFinalSaved,load=requestOrderStatus}:{id:string;onFinalSaved?:(label:string)=>void;load?:typeof requestOrderStatus}){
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
  const a=new AbortController();
  setLoading(true);setStatus(null);setSelected(null);setError('');
  void load(id,undefined,a.signal).then(v=>{if(!a.signal.aborted)setStatus(v);})
    .catch(e=>{if(!a.signal.aborted)setError(errors[e?.message]||'Não consegui consultar o status agora.');})
    .finally(()=>{if(!a.signal.aborted)setLoading(false);});
  return()=>a.abort();
 },[id,load,refresh]);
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
 return <section aria-label="Status do pedido" className="rounded-xl border border-stone-200 bg-[#fbf8f5] p-3 text-sm">
  <div className="flex flex-wrap items-center justify-between gap-2">
   <h3 className="font-semibold">Status do pedido</h3>
   {status&&<span className="rounded-full bg-white px-2.5 py-1 font-medium text-[#7d4053]">{status.reviewed&&status.stage!=='entregue'?'Atendido na Wix':statusLabel(status.stage,status.pickup)}</span>}
  </div>
  {loading&&<p className="mt-2 text-stone-600" role="status">{selected?'Confirmando na Wix…':'Consultando status…'}</p>}
  {status?.pending&&!loading&&<p className="mt-2 text-amber-900">A finalização ainda está pendente na Wix.</p>}
  {!loading&&!selected&&status&&status.next.length>0&&<div className="mt-2 flex flex-wrap gap-2">
   {status.next.map(step=><button key={step} type="button" className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold" onClick={()=>setSelected(step)}>
    {status.pending?'Conferir finalização':step==='entregue'?'Marcar como '+statusLabel(step,status.pickup).toLowerCase():statusLabel(step,status.pickup)}
   </button>)}
  </div>}
  {selected&&status&&<div className="mt-2 space-y-2">
   <p>{selected==='entregue'?'Confirme só se todos os itens já foram entregues ou retirados. Isso conclui o pedido na Wix, sem alterar o pagamento nem enviar WhatsApp.':'Atualizar para '+statusLabel(selected,status.pickup)+'?'}</p>
   <div className="flex gap-2"><button type="button" disabled={loading} onClick={()=>void save()} className="rounded-lg bg-[#7d4053] px-3 py-1.5 font-semibold text-white disabled:opacity-50">Confirmar</button>
   <button type="button" disabled={loading} onClick={()=>setSelected(null)} className="px-2 underline disabled:opacity-50">Cancelar</button></div>
  </div>}
  {error&&<div className="mt-2"><p role="alert" className="text-rose-800">{error}</p>
    <button type="button" className="mt-1 underline" onClick={()=>setRefresh(x=>x+1)}>Conferir status</button></div>}
  {notice&&<p role="status" className="mt-2 text-emerald-900">{notice}</p>}
 </section>;
}
