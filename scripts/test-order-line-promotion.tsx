import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import assert from 'node:assert/strict';
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
for (const key of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent']) Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,alert:(m:string)=>{throw Error(m)},confirm:()=>true});
dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
const {createRoot}=await import('react-dom/client');
const {SalesView}=await import('../src/components/SalesView');
const {DEFAULT_SETTINGS,DEFAULT_PRODUCTS,DEFAULT_MATERIALS}=await import('../src/utils/storage');
const product={...DEFAULT_PRODUCTS[0],id:'p',name:'Latinha 45 g',actualPrice:35,isIntermediate:false,isCustomRecipe:false,productFamily:undefined,fragrance:undefined};
const material={...DEFAULT_MATERIALS[0],id:'m',name:'Insumo teste',unitCost:2,isVirtualRecipe:false};
let saved:any;const root=createRoot(document.querySelector('#root')!);const noop=()=>{};
await act(async()=>root.render(<SalesView finance={{version:1,entries:[],bills:[],cardReceiptFee:{creditPercent:3.5}}} settings={DEFAULT_SETTINGS} sales={[]} products={[product]} materials={[material]} customers={[]} paymentMethods={['PIX','Cartão']} discountCodes={[{id:'coupon',code:'AMOR10',type:'percentage',value:10,active:true,createdAt:'2026-10-16'}]} openNewSaleSignal={1} onSaveSale={v=>{saved=v}} onDeleteSale={noop} onReserveSaleItem={()=>null} onReleaseSaleItemReservation={()=>null} onProduceCustomItem={()=>null} onSaveCustomer={noop} onAddPaymentMethod={noop}/>));
const page=()=>document.querySelector('.liare-new-order')!;
async function click(text:string){const el=[...page().querySelectorAll('button')].find(e=>e.textContent?.trim()===text);assert(el,`Botão ${text}`);await act(async()=>el.click());}
async function fill(label:string,value:string){const el=page().querySelector(`[aria-label="${label}"]`) as HTMLInputElement;assert(el,label);await act(async()=>{const proto=el.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new dom.window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});}
async function input(selector:string,value:string){const el=page().querySelector(selector) as HTMLInputElement;assert(el,selector);await act(async()=>{el.focus();Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});}
async function labelCheck(text:string){const label=[...page().querySelectorAll('label')].find(el=>el.textContent?.includes(text));assert(label,text);await act(async()=>label.querySelector('input')!.click());}
async function search(selector:string,text:string){await input(selector,text);const option=[...page().querySelectorAll('li')].find(el=>el.textContent?.includes(text));assert(option,text);await act(async()=>option.click());}

assert(page());await fill('Nome avulso','Cliente fictícia');
await click('Continuar para produtos');
async function selectProduct(){
  const model=page().querySelector('#order-product-search-combobox-model') as HTMLSelectElement;
  await act(async()=>{model.value='product:p';model.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
}
await selectProduct();
await fill('Quantidade do produto','2');
await fill('Preço do produto','25');
const field=()=>[...page().querySelectorAll('input')].filter(el=>el.getAttribute('aria-label')==='Preço original de Latinha 45 g').at(0)!;
assert.equal(field().value,'35','Sugere preço de tabela como comparação');
await click('Adicionar');
await selectProduct();
await fill('Preço do produto','25');
await fill('Preço original de Latinha 45 g','20');
await click('Adicionar');
assert(page().querySelector('[role="alert"]')?.textContent?.includes('maior'));
await fill('Preço original de Latinha 45 g','');
await click('Adicionar');
await click('Conferir pedido');
assert(page().textContent?.includes('R$ 35,00'));
await click('Concluir Pedido');
assert(saved);assert.equal(saved.items.length,2);assert.equal(saved.items[0].originalUnitPrice,35);assert.equal(saved.items[1].originalUnitPrice,undefined);
assert.equal(saved.totalRevenue,75);assert.equal(saved.discountAmount??0,0);
await act(async()=>root.unmount());

const {OrderEditor}=await import('../src/components/OrderEditor');
const editor=createRoot(document.querySelector('#root')!);
let edited:any;
await act(async()=>editor.render(<OrderEditor sale={saved} products={[{...product,actualPrice:55}]} customers={[]} paymentMethods={['PIX']}
  discountCodes={[]} paid={0} customerLocked={false} initialStep={1} onCorrect={async()=>false} onSave={async v=>{edited=v;return true;}} onClose={noop} />));
const pay=document.querySelector('[aria-label="Preço de Latinha 45 g"]') as HTMLInputElement;
await act(async()=>{Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!.call(pay,'20');pay.dispatchEvent(new dom.window.Event('input',{bubbles:true}));});
const form=document.querySelector('form')!;
await act(async()=>form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
await act(async()=>form.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true})));
assert(edited);assert.equal(edited.items[0].originalUnitPrice,35);assert.equal(edited.items[0].unitPrice,20);assert.equal(edited.totalRevenue,65);
await act(async()=>editor.unmount());
console.log('Novo pedido e edição: sugere preço de tabela, permite remover a comparação, não agrupa preços diferentes e preserva a referência anterior.');
