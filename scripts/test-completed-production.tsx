import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { workspaceStorage } from '../src/utils/workspaceStorage';
import { productionWorkspace } from './productionFixtures';
const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
for(const key of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent'])Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
let allowShortage=false;const confirmations:string[]=[],alerts:string[]=[];
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,alert:(message:string)=>alerts.push(message),confirm:()=>true,requestAnimationFrame:(fn:()=>void)=>setTimeout(fn,0),cancelAnimationFrame:clearTimeout});
dom.window.confirm=(message:string)=>{confirmations.push(message);return allowShortage;};
dom.window.HTMLElement.prototype.scrollIntoView=()=>{};dom.window.scrollTo=()=>{};
workspaceStorage.setItem('atelie_workspace_finance_v1',JSON.stringify(productionWorkspace()));
const {createRoot}=await import('react-dom/client');const {default:App}=await import('../src/App');let root=createRoot(document.querySelector('#root')!);
const saved=()=>JSON.parse(workspaceStorage.getItem('atelie_workspace_finance_v1')!);
const material=(id:string)=>saved().materials.find((item:any)=>item.id===id).currentStock;
const stock=(id:string)=>saved().products.find((item:any)=>item.id===id).currentStock;
async function click(selector:string){const element=document.querySelector<HTMLElement>(selector);assert(element,selector);await act(async()=>element.click());}
async function button(text:string){const element=[...document.querySelectorAll('button')].find(item=>item.textContent?.trim()===text);assert(element,text);await act(async()=>element.click());}
async function fill(element:HTMLInputElement|HTMLSelectElement,value:string){assert(element);await act(async()=>{const proto=element.tagName==='SELECT'?dom.window.HTMLSelectElement.prototype:dom.window.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(element,value);element.dispatchEvent(new dom.window.Event(element.tagName==='SELECT'?'change':'input',{bubbles:true}));});}
async function open(){await click('[aria-label="Abrir atalhos rápidos"]');await button('Produções');await click('#btn-add-production');}
async function choose(index:number,product:string,quantity:string){const row=document.querySelectorAll('[data-production-row]')[index];const model=row.querySelector<HTMLInputElement>('input[id$="-model"]')!;await act(async()=>model.focus());await act(async()=>(row.querySelector('[data-model-id="mother:mother"]') as HTMLButtonElement).click());await fill(row.querySelector('select[id$="-aroma"]')!,product);await fill(row.querySelector('input[type=number]')!,quantity);}
await act(async()=>root.render(<App/>));await open();assert.equal((document.querySelector('#production-already-completed') as HTMLInputElement).checked,false);await choose(0,'mother','4');await click('#btn-add-production-item');await choose(1,'child','3');await click('#production-already-completed');assert(document.body.textContent?.includes('Registrar produção concluída'));assert(!document.body.textContent?.includes('pois estas receitas não têm etapas'));
await fill(document.querySelector('[aria-label="Data de conclusão da produção"]')!,'2026-11-08');await fill(document.querySelector('[aria-label="Observação da produção"]')!,'Registro de teste já concluído');await click('#btn-start-productions');
let data=saved();assert.equal(data.productions.length,2);assert(data.productions.every((item:any)=>item.status==='completed'&&item.recordedAsCompleted&&item.completedAt==='2026-11-08'&&item.notes==='Registro de teste já concluído'));assert.equal(stock('mother'),4);assert.equal(stock('child'),3);assert.equal(material('wax'),930);assert.equal(material('vanilla'),96);assert.equal(material('tea'),97);assert.equal(material('label'),93);assert.equal(data.productions.reduce((sum:number,item:any)=>sum+item.totalCost,0),101);assert.equal(data.stockMovements.filter((item:any)=>item.reason==='Produto finalizado').length,2);assert(data.products.find((item:any)=>item.id==='mother').useProductionStages);
await click('#production-tab-completed');assert(document.body.textContent?.includes('Registrada já concluída'));assert(!document.querySelector('[data-advance-production]'));
const history=[...document.querySelectorAll('[data-production-list-row]')];
assert.equal(history.length,2);
assert(history.every(row=>!row.querySelector('details')));
const historyNames=history.map(row=>row.querySelector('button span span')!.textContent!);
assert.deepEqual(historyNames,[...historyNames].sort((a,b)=>a.localeCompare(b,'pt-BR',{sensitivity:'base',numeric:true})));
const recordButton=history[0].querySelector('button')!;
await act(async()=>recordButton.click());
assert(document.body.textContent?.includes('Detalhes da Ordem de Produção'));
assert([...document.querySelectorAll('button')].some(button=>button.textContent?.trim()==='Excluir e estornar'));
await act(async()=>[...document.querySelectorAll('button')].find(button=>button.textContent?.trim()==='Voltar para produção')!.click());
const beforeReload=JSON.stringify(saved());await act(async()=>root.unmount());root=createRoot(document.querySelector('#root')!);await act(async()=>root.render(<App/>));assert.equal(JSON.stringify(saved()),beforeReload);await open();assert.equal((document.querySelector('#production-already-completed') as HTMLInputElement).checked,false,'Uma nova produção começa sem a opção marcada.');await choose(0,'mother','2');await click('#production-already-completed');await click('#production-already-completed');await click('#btn-start-productions');assert.equal(material('wax'),930);assert.equal(stock('mother'),4);assert.equal(saved().productions.filter((item:any)=>item.status==='in_progress').length,1,'Desmarcar mantém o fluxo por etapas.');
await click('#btn-add-production');await choose(0,'mother','1');await click('#production-already-completed');const update=[...document.querySelectorAll('label')].find(label=>label.textContent?.includes('Atualizar estoque automaticamente'))!.querySelector('input')!;await act(async()=>update.click());const beforeNoStock=saved();await click('#btn-start-productions');assert.equal(saved().productions[0].status,'completed');assert.equal(saved().productions[0].stockTrackingEnabled,false);assert.deepEqual(saved().stockMovements,beforeNoStock.stockMovements);assert.equal(stock('mother'),4);assert.equal(material('wax'),930);
await click('#btn-add-production');await choose(0,'mother','94');await click('#production-already-completed');const beforeCancel=JSON.stringify(saved());await click('#btn-start-productions');assert(confirmations.at(-1)?.includes('produção concluída'));assert.equal(JSON.stringify(saved()),beforeCancel,'Cancelar o aviso não registra nem movimenta estoque.');allowShortage=true;await click('#btn-start-productions');assert.equal(material('wax'),0);assert.equal(stock('mother'),98);assert.equal(saved().productions[0].recordedAsCompleted,true);
assert.deepEqual(alerts,[]);await act(async()=>root.unmount());console.log('App: check de produção já concluída, múltiplos aromas, todos os materiais/peças/custos, data/observações, histórico/reabertura, volta ao fluxo por etapas, estoque opcional e falta de materiais com cancelamento/aceite passaram.');process.exit(0);
