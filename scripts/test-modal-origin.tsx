import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { Purchase } from '../src/types';

const dom = new JSDOM('<div id="app"></div>', { url: 'http://localhost', pretendToBeVisual:true });
const { window } = dom;
Object.assign(globalThis,{window,document:window.document,localStorage:window.localStorage,HTMLElement:window.HTMLElement,IS_REACT_ACT_ENVIRONMENT:true});
const alerts:string[]=[];
Object.assign(globalThis,{alert:(text:string)=>alerts.push(text),confirm:()=>true,fetch:async()=>{throw new Error('No network in UI tests');}});
window.scrollTo=()=>{};
Object.defineProperty(window.navigator,'onLine',{value:false});
Object.defineProperty(globalThis,'navigator',{value:window.navigator,configurable:true});
const {default:React,act}=await import('react');
const {createRoot}=await import('react-dom/client');
const {default:App}=await import('../src/App');
const {saveWorkspaceSnapshot,loadStoredData,DEFAULT_SETTINGS}=await import('../src/utils/storage');
const {emptyFinance}=await import('../src/utils/financeLedger');
const purchase:Purchase={id:'purchase-mock',supplierName:'Fornecedor de teste',date:'2020-01-01',createdAt:'2020-01-01',
 awaitingReceipt:true,stockApplied:false,shippingCost:0,totalAmount:20,
 items:[{id:'line',materialId:'wax',materialName:'Cera de teste',quantity:2,unit:'kg',packagePrice:10,totalPrice:20,baseQuantity:2,landedCost:20}]};
saveWorkspaceSnapshot({materials:[{id:'wax',name:'Cera de teste',unit:'kg',currentStock:0,minStock:0,category:'Ceras',unitCost:10}],
 products:[],purchases:[purchase],productions:[],sales:[],customers:[],suppliers:[],settings:DEFAULT_SETTINGS,todos:[],
 finance:emptyFinance(),stockMovements:[]});
const root=createRoot(document.getElementById('app')!);
const click=async (button:HTMLElement|null|undefined)=>{assert.ok(button);await act(async()=>button.click());};
const find=(scope:ParentNode, pattern:RegExp)=>Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
 .find(button=>pattern.test(button.textContent?.trim()||''));
const dialog=()=>document.querySelector<HTMLDialogElement>('dialog[open]');
const home=()=>document.querySelector('#btn-home-quick-purchase');
try {
 await act(async()=>root.render(<App/>));
 const origin=home();
 assert.ok(origin,'render home');
 const homePurchase=()=>find(document,/^Fornecedor de teste/);
 await click(homePurchase());
 assert.match(dialog()?.textContent||'',/Detalhes da Compra/);
 assert.ok(home()===origin,'home stays mounted at open');
 await click(find(dialog()!,/^Registrar recebimento$/));
 await click(find(dialog()!,/^Voltar$/));
 assert.ok(!dialog()&&home()===origin,'home stays mounted after cancel');
 assert.equal(loadStoredData().purchases[0].stockApplied,false);
 await click(homePurchase());
 await click(find(dialog()!,/^Registrar recebimento$/));
 await click(dialog()!.querySelector<HTMLInputElement>('input[type=checkbox]'));
 await click(find(dialog()!,/^Confirmar recebimento$/));
 assert.deepEqual(alerts,[]);
 assert.ok(!dialog()&&home()===origin,'home stays mounted after receipt');
 assert.equal(loadStoredData().purchases[0].stockApplied,true);
 assert.equal(loadStoredData().materials[0].currentStock,2);

 await click(origin as HTMLElement);
 assert.ok(dialog()?.querySelector('form'));
 await act(async()=>dialog()!.dispatchEvent(new window.Event('cancel',{cancelable:true})));
 assert.ok(!dialog()&&home()===origin,'new purchase closes with Escape');

 await click(document.querySelector('#btn-home-quick-production'));
 assert.match(dialog()?.textContent||'',/Nova produção/);
 await click(find(dialog()!,/^Fechar$/));
 assert.ok(!dialog()&&home()===origin,'home stays mounted after production close');

 await click(find(document.querySelector('nav[aria-label="Navegação principal"]')!,/^Gestão$/));
 const management=document.querySelector('main h2');
 assert.ok(management);
 await click(document.querySelector('button[aria-label="Abrir atalhos rápidos"]'));
 await click(find(dialog()!,/^Novo material$/));
 assert.match(dialog()?.textContent||'',/Cadastrar Novo Material/);
 await act(async()=>dialog()!.dispatchEvent(new window.Event('cancel',{cancelable:true})));
 assert.ok(!dialog()&&document.querySelector('main h2')===management,'same management page after material modal');
 console.log('App: abrir, cancelar e confirmar recebimento, compra, produção e material preservam a tela de origem.');
} finally {
 await act(async()=>root.unmount());
 window.close();
}
