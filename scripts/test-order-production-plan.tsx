import { workspaceStorage as localStorage } from '../src/utils/workspaceStorage';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import assert from 'node:assert/strict';
const dom=new JSDOM('<!doctype html><div id="root"></div>',{url:'http://localhost/'});
for(const key of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent','localStorage'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,alert:(m:string)=>{throw Error(m)},confirm:()=>true,requestAnimationFrame:(f:()=>void)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout});
dom.window.HTMLElement.prototype.scrollIntoView=()=>{};dom.window.scrollTo=()=>{};
const {DEFAULT_SETTINGS,DEFAULT_PRODUCTS,DEFAULT_MATERIALS}=await import('../src/utils/storage');
const wax={...DEFAULT_MATERIALS[0],id:'plan_wax',name:'Cera de coco',category:'Ceras & Parafinas',unit:'g',currentStock:1000};
const fragrance={...wax,id:'plan_perfume',name:'Essência Raspberry Pepper',category:'Essências & Aromas',currentStock:200};
const product=(id:string,name:string,w:number,e:number)=>({
  ...DEFAULT_PRODUCTS[0],id,name,customName:name,batchYield:1,currentStock:0,isFamilyMother:false,isIntermediate:false,productFamily:undefined,fragrance:undefined,
  items:[{id:id+'_w',type:'material',targetId:wax.id,name:wax.name,unit:'g',quantity:w,unitCost:1,totalCost:w},
    {id:id+'_e',type:'material',targetId:fragrance.id,name:fragrance.name,unit:'g',quantity:e,unitCost:1,totalCost:e}]
});
const products=[product('cubo','Cubo Essence',90,10),product('lata','Latinha',40.5,4.5),product('mini','Amostrinha',18,2)];
const line=(p: typeof products[number],quantity:number)=>({id:p.id,productId:p.id,productName:p.name,quantity,unitPrice:20,unitCost:10,totalCost:10*quantity});
const sale=(id:string,n:number,customerName:string,items:ReturnType<typeof line>[])=>({
  ...items[0],id,orderNumber:n,date:'2026-11-19',orderType:'encomenda',deliveryStatus:'pendente_entrega',financialTracking:true,
  totalRevenue:100,totalCost:50,totalProfit:50,customerName,items,createdAt:'2026-11-19',deliveryScheduledDate:'2026-12-20'
});
const fixture={materials:[wax,fragrance],products,purchases:[],productions:[],sales:[sale('one',8,'Pedido de Velas',[line(products[0],2),line(products[1],4)]),sale('two',9,'Pedido de Amostras',[line(products[2],5)])],customers:[],paymentMethods:['Pix'],suppliers:[],settings:DEFAULT_SETTINGS,todos:[],projects:[],finance:{version:1,entries:[],bills:[]},stockMovements:[]};
localStorage.setItem('atelie_workspace_finance_v1',JSON.stringify(fixture));
const {createRoot}=await import('react-dom/client');
const {default:App}=await import('../src/App');
let root=createRoot(document.querySelector('#root')!);
const saved=()=>JSON.parse(localStorage.getItem('atelie_workspace_finance_v1')!);
async function click(text:string,exact=true){
  const element=[...document.querySelectorAll('button')].find(e=>exact?e.textContent?.trim()===text:e.textContent?.includes(text));
  assert(element,text);await act(async()=>element.click());
}
async function setField(label:string,value:string){
  const element=document.querySelector<HTMLInputElement|HTMLSelectElement>(`[aria-label="${label}"]`);assert(element,label);
  const select=element.tagName==='SELECT';
  const proto=select?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;
  await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(element,value);element.dispatchEvent(new dom.window.Event(select?'change':'input',{bubbles:true}));});
}
const dialog=()=>document.querySelector('dialog[aria-label="Planejar produção"]');
const total=(kind:string)=>dialog()?.querySelector(`[data-plan-total="${kind}"]`)?.textContent;
await act(async()=>root.render(<App/>));
const before=saved();
await click('Pedido de Velas',false);
await click('Planejar produção');
assert.equal(total('Cera'),'342 g');
assert.equal(total('Essência'),'38 g');
await setField('Outro pedido','two');
await click('Adicionar pedido');
assert.equal(total('Cera'),'432 g');
assert.equal(total('Essência'),'48 g');
await setField('Receita do catálogo','mini');
await click('Adicionar receita');
assert.equal(total('Cera'),'450 g');
assert.match(dialog()?.textContent||'',/Pode preparar junto/);
assert.match(dialog()?.textContent||'',/Extra do catálogo/);
await setField('Quantidade de Latinha','2');
assert.equal(total('Cera'),'369 g');
assert.equal(total('Essência'),'41 g');
await click('Salvar como projeto');
assert(!dialog());
assert(document.querySelector('[aria-label="Insumos do orçamento"]'));
assert.match(document.querySelector('[aria-label="Preparo do projeto"]')?.textContent||'',/369 g/);
await click('Pedido de Amostras',false);
assert.match(document.querySelector('[data-testid=order-detail] h2')?.textContent||'',/Pedido #0*9/);
await click('Voltar');
assert(document.querySelector('[aria-label="Preparo do projeto"]'));
assert.equal(saved().projects.length,1);
assert.deepEqual(saved().projects[0].sourceSaleIds,['one','two']);
assert.deepEqual(saved().projects[0].lines.map((l:{quantity:number})=>l.quantity),[2,2,5,1]);
for(const key of ['materials','products','sales','finance','productions','stockMovements']){
  assert.deepEqual(saved()[key],before[key],key+' não deve ser alterado');
}
await act(async()=>root.unmount());
root=createRoot(document.querySelector('#root')!);
await act(async()=>root.render(<App/>));
assert.equal(saved().projects[0].lines.length,4);
await act(async()=>root.unmount());
console.log('OK: fluxo real no app, seleção de outros pedidos e avulsos, totais, projeto salvo e nenhum movimento');
