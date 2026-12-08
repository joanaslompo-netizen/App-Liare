import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { workspaceStorage } from '../src/utils/workspaceStorage';
import { readPurchaseDrafts } from '../src/utils/purchaseDrafts';
import { DEFAULT_SETTINGS, DEFAULT_MATERIALS } from '../src/utils/storage';
import { emptyFinance } from '../src/utils/financeLedger';
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url:'http://localhost/' });
for(const k of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent','localStorage'])
  Object.defineProperty(globalThis,k,{value:dom.window[k],configurable:true});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
const alerts:string[]=[];
let confirmReceipt = false;
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,alert:(message:string)=>alerts.push(message),confirm:()=>confirmReceipt,
  requestAnimationFrame:(f:()=>void)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout});
dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
dom.window.scrollTo=()=>{};
const existing={...DEFAULT_MATERIALS[0],id:'wax',name:'Cera de coco',currentStock:1000,unit:'g' as const,packageUnit:'kg' as const,packageQuantity:1,packagePrice:50,unitCost:.05};
const finance = { ...emptyFinance(), cards: [{ id:'nubank',name:'Nubank',closingDay:25,dueDay:1,paymentAccount:'Principal' }] };
const fixture={materials:[existing],products:[],purchases:[],productions:[],sales:[],customers:[],paymentMethods:[],suppliers:[],todos:[],projects:[],settings:DEFAULT_SETTINGS,finance,stockMovements:[]};
assert(workspaceStorage.setItem('atelie_workspace_finance_v1',JSON.stringify(fixture)));
const {createRoot}=await import('react-dom/client');
const {default:App}=await import('../src/App');
let root=createRoot(document.querySelector('#root')!);
const saved=()=>JSON.parse(workspaceStorage.getItem('atelie_workspace_finance_v1')!);
const field=(s:string)=>document.querySelector<HTMLInputElement>(s)!;
async function click(selector:string){const node=field(selector);assert(node,selector);await act(async()=>node.click());}
async function button(text:string){
 const node=[...document.querySelectorAll('button')].find(b=>b.textContent?.trim()===text);assert(node,text);await act(async()=>node.click());
}
async function fill(selector:string,value:string) {
 const node=field(selector);assert(node,selector);
 await act(async()=>{const proto=node.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;
   Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(node,value);node.dispatchEvent(new dom.window.Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));});
}

async function reloadOnHome(){
 await act(async()=>root.unmount());
 root=createRoot(document.querySelector('#root')!);
 await act(async()=>root.render(<App/>));
}
const incoming = () => document.querySelector('[aria-label="Compras aguardando entrega"]');
await act(async()=>root.render(<App/>));
assert.equal(incoming(),null);
await click('#btn-home-quick-purchase');
await fill('[aria-label="Nome do fornecedor avulso"]','Mercado Livre');
await fill('#purchase-date','2025-12-04');
await fill('[aria-label="Pagamento da compra"]','card');
await fill('[aria-label="Cartão da compra"]','nubank');
const search=field('#combobox-material-search');
await act(async()=>search.focus());await fill('#combobox-material-search','Cera de coco');
const opt=[...document.querySelectorAll<HTMLElement>('ul li')].find(n=>n.textContent?.includes('Cera de coco'));
assert(opt);await act(async()=>opt.click());
await fill('#purchase-quantity','2');
await fill('#purchase-item-total','95');
await button('Inserir Item');
const pending = [...document.querySelectorAll('label')].find(l=>l.textContent?.trim()==='Deixar aguardando entrega');
assert(pending?.control);
await act(async()=>pending.control!.click());
await fill('[aria-label="Previsão de entrega"]','2025-12-06');
await button('Salvar rascunho');
assert.equal(saved().purchases.length,0);
assert.equal(readPurchaseDrafts('offline')[0].expectedDeliveryDate,'2025-12-06');
await button('Continuar rascunho');
assert.equal(field('[aria-label="Previsão de entrega"]').value,'2025-12-06');
await button('Salvar Compra');
assert.equal(alerts.length,0,alerts.join('; '));
assert.equal(saved().materials[0].currentStock,1000);
assert.equal(saved().stockMovements.length,0);
assert(saved().purchases[0].awaitingReceipt);
assert.equal(saved().finance.bills.length,1);
assert.equal(saved().finance.bills[0].amountCents,9500);
assert.equal(saved().finance.bills[0].cardId,'nubank');
await reloadOnHome();
assert.match(incoming()?.textContent || '',/Mercado Livre.*Cera de coco.*Atrasada.*06\/12\/2025/);
await click('[aria-label="Compras aguardando entrega"] li button');
assert(document.body.textContent?.includes('Detalhes da Compra'));
await button('Registrar recebimento');
assert.equal(saved().materials[0].currentStock,1000);
await click('dialog[open] button[aria-label="Fechar janela"]');
const trigger = document.querySelector<HTMLButtonElement>('tbody button[aria-haspopup="dialog"]');
assert.equal(trigger?.textContent?.trim(),'Entrega atrasada');
await act(async()=>trigger!.click());
assert.match(document.querySelector('dialog[open] h3')?.textContent || '', /Registrar recebimento/);
assert.match(document.querySelector('dialog[open]')?.textContent || '', /Cera de coco/);
assert.equal(saved().materials[0].currentStock,1000);
assert.equal(saved().stockMovements.length,0);
await button('Voltar');
assert.equal(document.querySelector('dialog[open]'),null);
assert.equal(saved().materials[0].currentStock,1000);
await act(async()=>trigger!.click());
const submit = [...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent?.trim()==='Confirmar recebimento') as HTMLButtonElement;
assert(submit);
await act(async()=>{submit.click();submit.click()});
assert.equal(alerts.length,0,alerts.join('; '));
assert.equal(saved().materials[0].currentStock,3000);
assert.equal(saved().stockMovements.length,1);
assert.equal(saved().finance.bills.length,1);
assert.equal(saved().purchases[0].awaitingReceipt,false);
assert(document.body.textContent?.includes('Recebida em'));
assert.equal(document.querySelector('tbody button[aria-haspopup="dialog"]'),null);
await reloadOnHome();
assert.equal(incoming(),null);
await act(async()=>root.unmount());
console.log('Compras: previsão persiste no rascunho, atraso aparece no início e a confirmação dá entrada sem duplicar a fatura.');
