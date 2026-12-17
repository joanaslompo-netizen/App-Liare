import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { AtelierSettings, Material, Product, ProductionProject, Sale, StockMovement } from '../src/types';
import type { WixOperationalOrder } from '../src/utils/wixOperationalOrders';
import { linkedWixProduct, saveWixRecipeLink, wixOrderForPlanning } from '../src/utils/wixOperationalOrders';
import { planRowsForOrder } from '../src/utils/orderProductionPlan';
import { applyFinanceCommand } from '../src/utils/financeLedger';
import { createWorkspaceSyncBase, mergeWorkspaceData } from '../src/services/cloudSync';
import { DEFAULT_PRODUCTS, DEFAULT_SETTINGS } from '../src/utils/storage';

const order:WixOperationalOrder = { id:'order', number:'42', date:'2026-12-12T00:00:00Z', customer:'',status:'APPROVED',
 fulfillment:'NOT_FULFILLED',paid:true,items:[{id:'cube',name:'Cubo personalizado',quantity:18,sku:'',catalogKey:'cubo-wix:',options:[]}] };
const today='2026-12-15';
const deadline='2026-12-20';
const wax={id:'wax',name:'Cera de coco',category:'Cera',unit:'g'} as Material;
const product:Product={...DEFAULT_PRODUCTS[0],id:'recipe-cube',name:'Receita cubo',items:[{id:'wax-line',type:'material',targetId:wax.id,name:wax.name,unit:'g',quantity:40,unitCost:0,totalCost:0}],batchYield:1,isCustomRecipe:true,
 isPaused:false,isIntermediate:false,isFamilyMother:false,kitSlots:undefined,currentStock:12};
const settings:AtelierSettings={...DEFAULT_SETTINGS,wixAgreedDeliveryDates:{order:deadline},wixRecipeLinks:{'order:cube':product.id},wixInternalDeliveries:{order:[
 {id:'older',date:today,items:[{itemId:'cube',name:order.items[0].name,quantity:10}]},
]}};
const workspace={settings,products:[product],sales:[] as Sale[],stockMovements:[] as StockMovement[],materials:[],purchases:[],suppliers:[]};
assert.equal(wixOrderForPlanning(order,[product],settings.wixRecipeLinks).items?.[0].productId,product.id);
const exact={...product,id:'exact',name:'Cubo Personalizado'};
assert.equal(wixOrderForPlanning(order,[exact]).items?.[0].productId,exact.id);
assert.equal(wixOrderForPlanning(order,[exact],{'order:cube':''}).items?.[0].productId,exact.id);
assert.equal(wixOrderForPlanning(order,[exact,{...exact,id:'duplicate'}]).items?.[0].productId,'');
assert.equal(wixOrderForPlanning(order,[exact,product],settings.wixRecipeLinks).items?.[0].productId,product.id);
const autoWorkspace={...workspace,products:[exact],settings:{...settings,wixRecipeLinks:{}}};
assert.equal(applyFinanceCommand(autoWorkspace,{type:'wix_reserve',id:'auto-reserve',date:today,order,itemId:'cube',productId:exact.id,quantity:1}).products[0].currentStock,11);

const reserve={type:'wix_reserve' as const,id:'reserve',date:today,order,itemId:'cube',productId:product.id,quantity:8};
const reserved=applyFinanceCommand(workspace,reserve);
assert.equal(reserved.products[0].currentStock,4);
assert.equal(reserved.settings.wixStockReservations?.[0].quantity,8);
assert.equal(reserved.stockMovements[0].quantity,-8);
assert.equal(reserved.sales.length,0);
assert.equal(applyFinanceCommand(reserved,reserve),reserved);
assert.throws(()=>applyFinanceCommand(workspace,{...reserve,quantity:9}),/falta separar/);
assert.throws(()=>applyFinanceCommand({...workspace,products:[{...product,currentStock:3}]},reserve),/livre na prateleira/);
const delivered=applyFinanceCommand(reserved,{type:'wix_internal_delivery',order,request:{id:'delivery',date:today,quantities:{cube:5}},today});
assert.equal(delivered.products[0].currentStock,4);
assert.equal(delivered.settings.wixStockReservations?.[0].quantity,3);
assert.equal(delivered.settings.wixInternalDeliveries?.order.length,2);
assert.equal(order.fulfillment,'NOT_FULFILLED');
assert.equal(delivered.stockMovements.length,1);
const released=applyFinanceCommand(delivered,{type:'wix_reservation_release',id:'restock',date:today,orderId:order.id,itemId:'cube',quantity:2,disposition:'shelf'});
assert.equal(released.products[0].currentStock,6);
assert.equal(released.settings.wixStockReservations?.[0].quantity,1);
const closed=applyFinanceCommand(released,{type:'wix_reservation_release',id:'close',date:today,orderId:order.id,itemId:'cube',quantity:1,disposition:'delivered'});
assert.equal(closed.products[0].currentStock,6);
assert.equal(closed.settings.wixStockReservations?.length,0);
const remembered=saveWixRecipeLink({},order.id,order.items[0],product.id,true);
const futureOrder={...order,id:'future',items:[{...order.items[0],id:'another-line',name:'Novo nome na loja'}]};
assert.equal(wixOrderForPlanning(futureOrder,[product],remembered).items?.[0].productId,product.id);
assert.equal(wixOrderForPlanning(futureOrder,[product],JSON.parse(JSON.stringify(remembered))).items?.[0].productId,product.id);
assert.equal(linkedWixProduct({...futureOrder.items[0],catalogKey:'cubo-wix:chocolate'},futureOrder.id,[product],remembered),undefined);
assert.equal(linkedWixProduct({...futureOrder.items[0],catalogKey:undefined},futureOrder.id,[product],remembered),undefined);
assert.equal(linkedWixProduct(futureOrder.items[0],futureOrder.id,[{...product,isPaused:true}],remembered),undefined);
assert.equal(linkedWixProduct(futureOrder.items[0],futureOrder.id,[exact,product],{...remembered,'future:another-line':exact.id})?.id,exact.id);
assert.equal(linkedWixProduct(futureOrder.items[0],futureOrder.id,[exact,product],remembered,exact.id)?.id,exact.id);
assert.equal(applyFinanceCommand({...workspace,settings:{...settings,wixRecipeLinks:remembered}},{...reserve,order:futureOrder,itemId:'another-line',id:'future-reserve',quantity:1}).products[0].currentStock,11);
const duo={...order,id:'duo',items:[{id:'box',name:'Caixa de Presente — Duas Latinhas',quantity:2,sku:'',options:[
 {name:'Aroma da primeira vela',value:'Flor'},{name:'Aroma da segunda vela',value:'Pêssego'},
]}]};
const natal={...product,id:'natal',name:'Latinha 45g Natal — Flor'};
const classic={...product,id:'classica',name:'Latinha 45 g — Pêssego'};
assert.deepEqual(wixOrderForPlanning(duo,[natal,classic]).items?.map(item=>item.productId),[natal.id,classic.id]);
const duoBase={...workspace,settings:{...settings,wixRecipeLinks:{'duo:box-vela-0':product.id,'duo:box-vela-1':product.id}}};
let duoReserved=applyFinanceCommand(duoBase,{...reserve,id:'duo-a',order:duo,itemId:'box-vela-0',quantity:2});
duoReserved=applyFinanceCommand(duoReserved,{...reserve,id:'duo-b',order:duo,itemId:'box-vela-1',quantity:2});
const deliveredKit=applyFinanceCommand(duoReserved,{type:'wix_internal_delivery',order:duo,request:{id:'kit',date:today,quantities:{box:1}},today});
assert.deepEqual(deliveredKit.settings.wixStockReservations?.map(row=>row.quantity),[1,1]);
assert.equal(deliveredKit.products[0].currentStock,8);
// Two separate component counts: a delivered box removes one of each
// aroma; the surviving basket reservation only applies to its own line.
const oneAromaReserved=applyFinanceCommand(duoBase,{...reserve,id:'duo-a-only',order:duo,itemId:'box-vela-0',quantity:2});
const oneAromaDelivered=applyFinanceCommand(oneAromaReserved,{type:'wix_internal_delivery',order:duo,request:{id:'kit-a',date:today,quantities:{box:1}},today});
const duoPlan=wixOrderForPlanning(duo,[product],duoBase.settings.wixRecipeLinks,{
 internalDeliveries:oneAromaDelivered.settings.wixInternalDeliveries,
 stockReservations:oneAromaDelivered.settings.wixStockReservations,
 agreedDeliveryDate:deadline,
});
assert.deepEqual(duoPlan.items?.map(item=>[item.deliveredQuantity,item.reservedQuantity]),[[1,1],[1,0]]);
assert.deepEqual(planRowsForOrder(duoPlan).map(row=>[row.name,row.quantity,row.dueDate]),[['Latinha 45 g — Pêssego',1,deadline]]);

const base=createWorkspaceSyncBase(workspace);
const local={...workspace,settings:{...settings,wixRecipeLinks:{...settings.wixRecipeLinks,'another:item':'other'}}};
assert.equal(mergeWorkspaceData(base,local,reserved).settings.wixStockReservations?.[0].quantity,8);
assert.equal(mergeWorkspaceData(base,local,reserved).settings.wixRecipeLinks?.['another:item'],'other');
assert.throws(()=>mergeWorkspaceData(base,applyFinanceCommand(workspace,{...reserve,quantity:1}),reserved),/outra|outro aparelho/);

const dom=new JSDOM('<div id="app"></div>',{url:'http://localhost',pretendToBeVisual:true});
const {window}=dom;
Object.assign(globalThis,{window,document:window.document,HTMLElement:window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
const {default:React,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const {WixOrdersView}=await import('../src/components/WixOrdersView');
let saved:ProductionProject|undefined;
let record=workspace;
record={...record,settings:{...settings,wixRecipeLinks:{}}};
function Panel() {
 const [snapshot,setSnapshot]=React.useState(record);
 const update=(value:typeof workspace)=>{record=value;setSnapshot(value);};
 return <WixOrdersView source={{orders:[order],checked:order.date,busy:false,error:'',cached:false,refresh:async()=>{}}}
  products={snapshot.products} materials={[wax]} projects={[]} onSaveProject={project=>{saved=project;}} onOpenProject={()=>{}}
  agreedDeliveryDates={snapshot.settings.wixAgreedDeliveryDates}
  onSaveAgreedDeliveryDate={()=>{}} recipeLinks={snapshot.settings.wixRecipeLinks}
  internalDeliveries={snapshot.settings.wixInternalDeliveries} stockReservations={snapshot.settings.wixStockReservations}
  onRegisterInternalDelivery={()=>{}} onRecipeLink={(orderId,itemId,id,remember)=>update({...record,settings:{
   ...record.settings,wixRecipeLinks:saveWixRecipeLink(record.settings.wixRecipeLinks||{},orderId,order.items.find(i=>i.id===itemId)!,id,remember)}})}
  onReserve={async(_orderId,itemId,productId,quantity)=>update(applyFinanceCommand(record,{...reserve,itemId,productId,quantity}))} />;
}
const root=createRoot(document.getElementById('app')!);
const select=()=>document.querySelector<HTMLSelectElement>('dialog select')!;
const expandOrder=async()=>{
 const summary=document.querySelector('article summary') as HTMLElement;
 assert.ok(summary);
 await act(async()=>summary.click());
};
const button=async(scope:ParentNode,label:string)=>{
 const node=[...scope.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.trim()===label);
 assert.ok(node,label);
 await act(async()=>node.click());
};
try {
 await act(async()=>root.render(<Panel/>));
 assert.equal(document.querySelector('input[type=date]'),null);
 assert.equal(document.querySelector('select')?.getAttribute('aria-label'),`Status do pedido #${order.number}`);
 await expandOrder();
 await button(document,'Abrir pedido');
 const adjustment=select().closest('details')!;
 assert.equal(adjustment.querySelector('summary')?.textContent,'Ajustes do pedido');
 assert.equal(adjustment.open,false);
 await act(async()=>adjustment.querySelector('summary')!.click());
 assert.equal(adjustment.open,true);
 await act(async()=>{select().value=product.id;select().dispatchEvent(new window.Event('change',{bubbles:true}));});
 assert.equal(record.settings.wixRecipeLinks?.['order:cube'],product.id);
 await button(document.querySelector('dialog')!,'Usar esta receita nos próximos pedidos deste produto');
 assert.equal(record.settings.wixRecipeLinks?.['catalog:cubo-wix:'],product.id);
 assert.match(document.querySelector('dialog')!.textContent!,/Receita salva para os próximos pedidos/);
 await button(document.querySelector('dialog')!,'Fechar');
 // Remount from serialized workspace to simulate leaving the tab and later reloading it.
 record=JSON.parse(JSON.stringify(record));
 await act(async()=>root.render(<Panel key="reloaded" />));
 await expandOrder();
 await button(document,'Abrir pedido');
 assert.equal(select().value,product.id);
 await button(document.querySelector('dialog')!,'Reservar');
 assert.match(document.querySelector('dialog')?.textContent||'',/1 na cesta · 11 livres/);
 assert.equal(record.products[0].currentStock,11);
 assert.ok(select().disabled);
 await button(document.querySelector('dialog')!,'Fechar');
 record=applyFinanceCommand(record,{...reserve,id:'reserve-two-for-planner',quantity:2});
 const beforePlanning=JSON.stringify(record);
 await act(async()=>root.render(<Panel key="with-three-reserved" />));
 await expandOrder();
 await button(document,'Planejar produção');
 const planner=document.querySelector('dialog')!;
 assert.equal(planner.querySelector<HTMLInputElement>('input[type="number"]')?.value,'5');
 assert.match(planner.textContent||'',/Entrega combinada: 20\/12\/2026/);
 assert.match(planner.querySelector('[data-plan-total="Cera"]')?.textContent||'',/200/);
 await button(planner,'Salvar como projeto');
 assert.equal(saved?.dueDate,deadline);
 assert.equal(saved?.lines?.[0].quantity,5);
 assert.equal(JSON.stringify(record),beforePlanning);
 assert.equal(record.products[0].currentStock,9);
 console.log('Receita persistida, data recolhida, estoque reservado e saída sem dupla baixa.');
}finally{await act(async()=>root.unmount());window.close();}
