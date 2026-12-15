import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { deliveriesForOrder, deliveredCounts, registerWixInternalDelivery, type WixInternalDeliveries } from '../src/utils/wixInternalDeliveries';
import { saoPauloCalendarDate } from '../src/utils/wixAgreedDelivery';
import type { WixOperationalOrder } from '../src/utils/wixOperationalOrders';

const today=saoPauloCalendarDate();
const order:WixOperationalOrder={
 id:'order-cube',number:'5001',date:'2020-01-01T12:00:00Z',customer:'Cliente de teste',status:'APPROVED',fulfillment:'NOT_FULFILLED',paid:true,
 items:[{id:'cube-line',name:'Cubo Essence',sku:'',quantity:15,options:[]},{id:'tin-line',name:'Latinha',sku:'',quantity:2,options:[]}],
};
const request={id:'first',date:today,quantities:{'cube-line':10}};
const saved=registerWixInternalDelivery(undefined,order,request,today);
assert.equal(deliveredCounts(deliveriesForOrder(saved,order.id)).get('cube-line'),10);
assert.equal(registerWixInternalDelivery(saved,order,request,today),saved);
assert.throws(()=>registerWixInternalDelivery(saved,order,{...request,id:'bad'},today),/não pode passar/);
assert.throws(()=>registerWixInternalDelivery(saved,order,{...request,id:'bad',quantities:{'cube-line':0.5}},today),/não pode passar/);
assert.throws(()=>registerWixInternalDelivery(saved,order,{...request,id:'bad',date:'9999-12-31'},today),/data/);
assert.throws(()=>registerWixInternalDelivery(saved,{...order,fulfillment:'FULFILLED'},{...request,id:'bad'},today),/em aberto/);
assert.throws(()=>registerWixInternalDelivery(saved,order,{...request,id:'bad',quantities:{'not-an-item':1}},today),/lista de itens/);
assert.equal(deliveriesForOrder(saved,'another-order').length,0);
assert.deepEqual(deliveriesForOrder(JSON.parse(JSON.stringify(saved)),order.id),deliveriesForOrder(saved,order.id));

const dom=new JSDOM('<div id="app"></div>',{url:'http://localhost',pretendToBeVisual:true});
const {window}=dom;
Object.assign(globalThis,{window,document:window.document,HTMLElement:window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
const {default:React,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const {WixOrdersView}=await import('../src/components/WixOrdersView');
const root=createRoot(document.getElementById('app')!);
const source={orders:[order],checked:'2020-01-01T12:00:00Z',busy:false,error:'',cached:false,refresh:async()=>{}};
let persisted:WixInternalDeliveries|undefined;
function Panel() {
 const [records,setRecords]=React.useState(persisted);
 return <WixOrdersView source={source} products={[]} materials={[]} projects={[]} internalDeliveries={records}
  onRegisterInternalDelivery={(orderId,next)=>{
   assert.equal(orderId,order.id);
   persisted=registerWixInternalDelivery(persisted,order,next,today);
   setRecords(persisted);
  }}
  onSaveProject={()=>{}} onOpenProject={()=>{}} />;
}
const send=async(button:HTMLElement|null)=>{assert.ok(button);await act(async()=>button.click());};
const dialog=()=>document.querySelector('dialog[open]');
try {
 await act(async()=>root.render(<Panel/>));
 await send(document.querySelector('button[aria-label="Abrir pedido #5001"]'));
 assert.match(dialog()?.textContent||'',/17 unidades a entregar/);
 const field=dialog()!.querySelector<HTMLInputElement>('input[aria-label="Unidades entregues: Cubo Essence"]')!;
 await act(async()=>{
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value')!.set!.call(field,'10');
  field.dispatchEvent(new window.Event('input',{bubbles:true}));
 });
 const submit=dialog()!.querySelector<HTMLButtonElement>('button[type=submit]')!;
 assert.ok(!submit.disabled);
 await send(submit);
 assert.match(dialog()?.textContent||'',/15 no pedido · 10 entregues · 5 faltam/);
 assert.match(dialog()?.textContent||'',/2 no pedido · 0 entregues · 2 faltam/);
 assert.match(dialog()?.textContent||'',/Histórico de entregas.*10 × Cubo Essence/);
 assert.equal(order.fulfillment,'NOT_FULFILLED');
 await act(async()=>dialog()!.dispatchEvent(new window.Event('cancel',{cancelable:true})));
 assert.ok(!dialog());
 assert.match(document.body.textContent||'',/Entrega registrada no app/);
 console.log('Entrega parcial: 10 de 15 registradas pelo painel; saldo por item e histórico preservados.');
} finally {
 await act(async()=>root.unmount());
 window.close();
}
