import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<div id="app"></div>',{url:'http://localhost',pretendToBeVisual:true});
const {window}=dom;
Object.assign(globalThis,{window,document:window.document,HTMLElement:window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
const {default:React,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const {WixOrderStatusField}=await import('../src/components/WixOrderStatusField');
import type {Status,Stage} from '../src/components/WixOrderStatusField';
const root=createRoot(document.getElementById('app')!);
const initial:Status={stage:'separacao',next:['enviado','entregue'],pickup:false,pending:false,reviewed:false,at:'2026-12-16T15:30:00Z'};
let changed:Stage[]=[];let done='';
const load=async(_id:string,update?:{status:Status;stage:Stage})=>{
 if(!update)return initial;
 assert.equal(update.status.stage,'separacao');
 changed.push(update.stage);
 return {...initial,stage:update.stage,reviewed:true,next:[]};
};
const button=(text:string)=>[...document.querySelectorAll('button')].find(x=>x.textContent===text);
const click=async(text:string)=>{const b=button(text);assert.ok(b,text);await act(async()=>b.click());};
const choose=async(stage:Stage)=>{
 const select=document.querySelector('select')!;
 assert.equal(select.getAttribute('aria-label'),'Status do pedido #321');
 assert.equal(select.disabled,false);
 await act(async()=>{select.value=stage;select.dispatchEvent(new window.Event('change',{bubbles:true}));});
};
try{
 await act(async()=>root.render(<WixOrderStatusField id='test' number='321' load={load} onFinalSaved={s=>done=s}/>));
 assert.match(document.body.textContent||'',/Em separação/);
 await choose('entregue');
 assert.match(document.body.textContent||'',/todos os itens/);
 await click('Cancelar');
 assert.deepEqual(changed,[]);
 await choose('entregue');
 await click('Confirmar');
 assert.deepEqual(changed,['entregue']);
 assert.equal(done,'Entregue');
 assert.match(document.body.textContent||'',/Status atualizado: Entregue/);
 console.log('Controle do status: próxima etapa, confirmação explícita, cancelar não altera e conclusão confirmada.');
}finally{await act(async()=>root.unmount());dom.window.close();}
