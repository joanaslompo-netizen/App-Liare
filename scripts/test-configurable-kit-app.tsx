import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import assert from 'node:assert/strict';
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
for (const key of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent']) Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,alert:(m:string)=>{lastAlert=m},confirm:()=>true});
dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
const {createRoot}=await import('react-dom/client');
const {SalesView}=await import('../src/components/SalesView');
const {DEFAULT_SETTINGS,DEFAULT_PRODUCTS,DEFAULT_MATERIALS}=await import('../src/utils/storage');
const base={...DEFAULT_PRODUCTS[0],isIntermediate:false,isCustomRecipe:false,isFamilyMother:false,isPaused:false,parentRecipeId:undefined,items:[],currentStock:2};
const one={...base,id:'vela',name:'Latinha Brisa',productFamily:'Latinha de 45 g',fragrance:'Brisa',actualPrice:25};
const two={...base,id:'difusor',name:'Difusor Lavanda',productFamily:'Difusor para carro',fragrance:'Lavanda',actualPrice:40};
const three={...base,id:'difusor2',name:'Difusor Violeta',productFamily:'Difusor para carro',fragrance:'Violeta',actualPrice:40};
const product={...base,id:'kit',name:'Kit Presente',productFamily:undefined,fragrance:undefined,currentStock:0,actualPrice:65,
  kitSlots:[{id:'latinha',label:'Latinha de 45 g',modelId:'family:Latinha de 45 g',quantity:1},
    {id:'difusor',label:'Difusor para carro',modelId:'family:Difusor para carro',quantity:1}]};
const material={...DEFAULT_MATERIALS[0],id:'m',name:'Embalagem'};
let saved:any, lastAlert='';const root=createRoot(document.querySelector('#root')!);const noop=()=>{};
await act(async()=>root.render(<SalesView finance={{version:1,entries:[],bills:[],cardReceiptFee:{creditPercent:3.5}}} settings={DEFAULT_SETTINGS} sales={[]} products={[product,one,two,three]} materials={[material]} customers={[]} paymentMethods={['PIX','Cartão']} discountCodes={[{id:'coupon',code:'AMOR10',type:'percentage',value:10,active:true,createdAt:'2026-10-16'}]} openNewSaleSignal={1} onSaveSale={v=>{saved=v}} onDeleteSale={noop} onReserveSaleItem={()=>null} onReleaseSaleItemReservation={()=>null} onProduceCustomItem={()=>null} onSaveCustomer={noop} onAddPaymentMethod={noop}/>));
const page=()=>document.querySelector('.liare-new-order')!;
async function click(text:string){const el=[...page().querySelectorAll('button')].find(e=>e.textContent?.trim()===text);assert(el,`Botão ${text}`);await act(async()=>el.click());}
async function fill(label:string,value:string){const el=page().querySelector(`[aria-label="${label}"]`) as HTMLInputElement;assert(el,label);await act(async()=>{const proto=el.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new dom.window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});}
async function input(selector:string,value:string){const el=page().querySelector(selector) as HTMLInputElement;assert(el,selector);await act(async()=>{el.focus();Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});}
async function labelCheck(text:string){const label=[...page().querySelectorAll('label')].find(el=>el.textContent?.includes(text));assert(label,text);await act(async()=>label.querySelector('input')!.click());}
async function search(selector:string,text:string){await input(selector,text);const option=[...page().querySelectorAll('li')].find(el=>el.textContent?.includes(text));assert(option,text);await act(async()=>option.click());}

assert(page());
await fill('Nome avulso','Cliente do teste');
await click('Continuar para produtos');
async function selectKit(){ await act(async()=>{
  const model=page().querySelector('#order-product-search-combobox-model') as HTMLSelectElement;
  model.value='product:kit'; model.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
});}
await selectKit();
await fill('Aroma: Latinha de 45 g','vela');
await click('Adicionar');assert.match(lastAlert,/Difusor/);
await fill('Aroma: Difusor para carro','difusor');
await click('Adicionar');
await selectKit();
await fill('Aroma: Latinha de 45 g','vela');
await fill('Aroma: Difusor para carro','difusor2');
await click('Adicionar'); // Different combinations must not merge.
await click('Conferir pedido');
assert(page().textContent?.includes('Difusor para carro: Lavanda'));assert(page().textContent?.includes('Difusor para carro: Violeta'));
await click('Concluir Pedido');
assert(saved);assert.equal(saved.totalRevenue,130);assert.equal(saved.items.length,2);
assert.deepEqual(saved.items.map(item=>item.kitComponents.map(c=>c.productId)),[['vela','difusor'],['vela','difusor2']]);
await act(async()=>root.unmount());
console.log('Novo pedido: dois campos obrigatórios e kits com combinações diferentes em linhas separadas.');

const {ProductsView}=await import('../src/components/ProductsView');
const recipe = createRoot(document.querySelector('#root')!);
let savedRecipe:any;
await act(async()=>recipe.render(<ProductsView products={[one,two,three]} materials={[material]} defaultHourlyRate={0} defaultFixedCostPercent={0} defaultProfitMargin={0}
  onSaveProduct={p=>{savedRecipe=p}} onDeleteProduct={noop} onDuplicateProduct={noop} />));
const open=[...document.querySelectorAll('button')].find(x=>x.textContent?.includes('Nova Peça ou Receita'))!;
await act(async()=>open.click());
const form=document.querySelector('.liare-form-dialog form')!;
const toggle=[...form.querySelectorAll('label')].find(x=>x.textContent?.includes('Kit com aromas escolhidos no pedido'))!.querySelector('input')!;
await act(async()=>toggle.click());
async function change(node:Element, value:string) {
  await act(async()=>{
    const proto=node.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(node,value);
    node.dispatchEvent(new dom.window.Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));
  });
}
await change(form.querySelector('#input-product-name')!,'Kit a montar');
await change(form.querySelector('[aria-label="Modelo do componente 1"]')!,'family:Latinha de 45 g');
await change(form.querySelector('[aria-label="Modelo do componente 2"]')!,'family:Difusor para carro');
await act(async()=>form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
assert(savedRecipe,lastAlert);
assert.deepEqual(savedRecipe.kitSlots.map(x=>x.modelId),['family:Latinha de 45 g','family:Difusor para carro']);
assert.equal(savedRecipe.currentStock,0);
assert.equal(savedRecipe.isIntermediate,false);
await act(async()=>recipe.unmount());
console.log('Cadastro de receita: kit fica disponível para pedidos sem fixar o aroma nem criar estoque.');

const {OrderEditor}=await import('../src/components/OrderEditor');
const editor=createRoot(document.querySelector('#root')!);
let edited:any;
await act(async()=>editor.render(<OrderEditor sale={saved} products={[product,one,two,three]} customers={[]}
  paymentMethods={['PIX']} discountCodes={[]} paid={0} customerLocked={false} initialStep={1}
  onCorrect={async()=>false} onSave={async v=>{edited=v;return true;}} onClose={noop} />));
const editButton=name=>[...document.querySelectorAll('button')].find(b=>!b.closest('[hidden]') && b.textContent?.trim()===name);
await act(async()=>editButton('Trocar aromas')!.click());
await change(document.querySelector('[aria-label="Aroma: Difusor para carro"]')!,'difusor2');
await act(async()=>editButton('Substituir item')!.click());
const sform=document.querySelector('form')!;
await act(async()=>sform.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
await act(async()=>sform.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
assert(edited);assert.equal(edited.items[0].id,saved.items[0].id);assert.equal(edited.items[0].kitComponents[1].productId,'difusor2');assert.equal(edited.totalRevenue,130);
await act(async()=>editor.unmount());
console.log('Edição do pedido: troca de aroma mantém o item, quantidade e preço.');

const retrofit = createRoot(document.querySelector('#root')!);
const existing={...product,id:'existing',actualPrice:40,kitSlots:undefined,batchYield:1,useProductionStages:false};
let converted:any;
await act(async()=>retrofit.render(<ProductsView products={[existing,one,two,three]} materials={[material]} defaultHourlyRate={0} defaultFixedCostPercent={0} defaultProfitMargin={0}
  canConvertToKit={p=>p.id===existing.id} onSaveProduct={value=>{converted=value;}} onDeleteProduct={noop} onDuplicateProduct={noop} />));
await act(async()=>(document.querySelector('#btn-edit-product-existing') as HTMLButtonElement).click());
const editForm=document.querySelector('.liare-form-dialog form')!;
await act(async()=>[...editForm.querySelectorAll('label')].find(e=>e.textContent?.includes('Kit com aromas escolhidos no pedido'))!.querySelector('input')!.click());
await change(editForm.querySelector('[aria-label="Modelo do componente 1"]')!,'family:Latinha de 45 g');
await change(editForm.querySelector('[aria-label="Modelo do componente 2"]')!,'family:Difusor para carro');
await act(async()=>editForm.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
assert(converted,lastAlert);assert.equal(converted.id,existing.id);assert.equal(converted.actualPrice,40);assert.equal(converted.kitSlots.length,2);
await act(async()=>retrofit.unmount());
console.log('Receita existente elegível mantém seu cadastro e preço na conversão.');
