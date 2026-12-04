import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { workspaceStorage } from '../src/utils/workspaceStorage';
import { readPurchaseDrafts, makeQuickPurchaseMaterial } from '../src/utils/purchaseDrafts';
import { DEFAULT_SETTINGS, DEFAULT_MATERIALS } from '../src/utils/storage';
import { emptyFinance } from '../src/utils/financeLedger';
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url:'http://localhost/' });
for(const k of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent','localStorage'])
  Object.defineProperty(globalThis,k,{value:dom.window[k],configurable:true});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
const alerts:string[]=[];
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,alert:(message:string)=>alerts.push(message),confirm:()=>true,
  requestAnimationFrame:(f:()=>void)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout});
dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
dom.window.scrollTo=()=>{};
const existing={...DEFAULT_MATERIALS[0],id:'pavio',name:'Pavio de madeira',currentStock:0,unit:'un' as const,packageUnit:'un' as const,packageQuantity:1,packagePrice:1,unitCost:1};
assert.throws(()=>makeQuickPurchaseMaterial({name:' Pávio de madeira ',category:'',unit:'un'},'dup',[existing]),/duplicidade/);
const fixture={materials:[existing],products:[],purchases:[],productions:[],sales:[],customers:[],paymentMethods:[],suppliers:[],todos:[],projects:[],settings:DEFAULT_SETTINGS,finance:emptyFinance(),stockMovements:[]};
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
async function openPurchases(){
 await button('Materiais');
 const disclosure=[...document.querySelectorAll('summary')].find(n=>n.textContent?.includes('Mais opções: histórico'));
 if(disclosure&&!disclosure.closest('details')?.open) await act(async()=>disclosure.click());
 await button('Compras de Materiais');
}
await act(async()=>root.render(<App/>));await openPurchases();
await click('#btn-add-purchase');
await fill('[aria-label="Nome do fornecedor avulso"]','Fornecedor do teste');
await fill('[aria-label="Número da nota fiscal"]','NF-123');
await fill('[aria-label="Observações da compra"]','Manter ao alternar');
await fill('[aria-label="Valor do frete"]','8');
await fill('#purchase-date','2026-12-04');
await fill('[aria-label="Pagamento da compra"]','later');
await fill('[aria-label="Número de parcelas"]','2');
await fill('[aria-label="Primeiro vencimento"]','2026-12-15');
const search=field('#combobox-material-search');
await act(async()=>search.focus());await fill('#combobox-material-search','Pavio de madeira');
const opt=[...document.querySelectorAll<HTMLElement>('ul li')].find(n=>n.textContent?.includes('Pavio de madeira'))!;
assert(opt);await act(async()=>opt.click());
await button('Inserir Item');
await fill('#purchase-quantity','2.5');
await fill('#purchase-item-total','100');
await button('Novo material');
await fill('[aria-label="Nome do novo material"]','Cera rápida');
await fill('[aria-label="Categoria do novo material"]','Ceras');
await fill('[aria-label="Unidade do novo material"]','kg');
await button('Salvar rascunho');
assert(!document.querySelector('.liare-form-dialog'));
assert.equal(saved().purchases.length,0);assert.equal(saved().finance.bills.length,0);assert.equal(saved().materials[0].currentStock,0);
const draft = readPurchaseDrafts('offline')[0];
assert(draft);assert.equal(draft.items.length,1);assert.equal(draft.qty,'2.5');assert.equal(draft.pricePaid,'100');
assert.equal(draft.quickMaterial?.name,'Cera rápida');assert.equal(draft.invoiceNumber,'NF-123');assert.equal(draft.dueDate,'2026-12-15');
assert.equal(readPurchaseDrafts('another-user').length,0);
await act(async()=>root.unmount());root=createRoot(document.querySelector('#root')!);
await act(async()=>root.render(<App/>));await openPurchases();await button('Continuar rascunho');
assert.equal(field('[aria-label="Nome do novo material"]').value,'Cera rápida');
assert.equal(field('#purchase-item-total').value,'100');
assert.equal(field('[aria-label="Número da nota fiscal"]').value,'NF-123');
assert.equal(field('[aria-label="Número de parcelas"]').value,'2');
assert.equal(field('[aria-label="Primeiro vencimento"]').value,'2026-12-15');
await button('Cadastrar e selecionar');
const added=saved().materials.find(m=>m.name==='Cera rápida');
assert(added);assert.equal(added.currentStock,0);assert.equal(added.category,'Ceras');assert.equal(added.unit,'g');assert.equal(added.packageUnit,'kg');
assert(document.body.textContent?.includes('Entrarão +2.500 g no estoque.'));
assert.equal(field('#purchase-item-total').value,'100','O cadastro rápido não apaga um valor já informado');
await button('Salvar Compra');
assert(document.querySelector('[role="alert"]')?.textContent?.includes('em preenchimento'));assert.equal(saved().purchases.length,0);
await button('Inserir Item');await button('Salvar Compra');
assert.equal(alerts.length,0,alerts.join('; '));
assert.equal(saved().purchases.length,1);assert.equal(saved().purchases[0].id,draft.id);assert.equal(saved().purchases[0].items.length,2);
assert.equal(saved().purchases[0].invoiceNumber,'NF-123');assert.equal(saved().purchases[0].totalAmount,109);
assert.equal(saved().materials.find(m=>m.id===added.id).currentStock,2500);
assert.equal(saved().finance.entries.length,0);assert.equal(saved().finance.bills.length,2);assert.equal(saved().finance.bills[0].dueDate,'2026-12-15');
assert.equal(readPurchaseDrafts('offline').length,0);
await click('#btn-add-purchase');await fill('[aria-label="Nome do fornecedor avulso"]','Fecha com dados');
await click('[aria-label="Fechar janela"]');assert.equal(readPurchaseDrafts('offline').length,1);
await button('Descartar');assert.equal(readPurchaseDrafts('offline').length,0);assert.equal(saved().purchases.length,1);
await act(async()=>root.unmount());
console.log('Compras: rascunho incompleto e cadastro rápido sobrevivem à reabertura; kg convertido em g, estoque e parcelas atualizados uma vez na confirmação.');
