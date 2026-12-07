import React, {act} from 'react';
import {JSDOM} from 'jsdom';
import assert from 'node:assert/strict';
import {workspaceStorage} from '../src/utils/workspaceStorage';

const dom = new JSDOM('<!doctype html><div id="root"></div>', {url:'http://localhost/'});
for (const key of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent','FileReader','localStorage']) {
  Object.defineProperty(globalThis,key,{value:(dom.window as any)[key],configurable:true});
}
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,requestAnimationFrame:(f:()=>void)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout});
dom.window.scrollTo=()=>{};
dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
const {createRoot}=await import('react-dom/client');
const {default:App}=await import('../src/App');
const root=createRoot(document.getElementById('root')!);
const btn=(pattern:RegExp, host: ParentNode=document) => {
  const value=[...host.querySelectorAll('button')].find(b=>pattern.test((b.getAttribute('aria-label')||b.title||b.textContent||'').trim()));
  assert(value,String(pattern));return value;
};
const click=async(pattern:RegExp,host?:ParentNode)=>act(async()=>btn(pattern,host).click());
const dialog=()=>{const d=document.querySelector('[role="dialog"], dialog');assert(d);return d;};
await act(async()=>root.render(<App/>));
await click(/^Configurações$/i);
assert.match(dialog().textContent!, /Sincronização/);
assert.match(dialog().textContent!, /Exportar Backup.*Importar Backup/);
assert.doesNotMatch(dialog().textContent!, /Precificação|Nome do Ateliê|Chave Pix|Temas de Exemplos|integridade/i);
await click(/^Fechar janela$/,dialog());
await click(/^Gestão$/);
await click(/^Dados do ateliê$/);
const panel=document.getElementById('management-panel');
assert(panel);
assert.match(panel.textContent!, /Chave Pix/);
assert.match(panel.textContent!, /Nome da Artesã/);
assert.match(panel.textContent!, /Custos Fixos Padrão/);
const name=panel.querySelector<HTMLInputElement>('#atelier-atelierName');
const fixedCost=panel.querySelector<HTMLInputElement>('#atelier-defaultFixedCostPercent');
assert(name&&fixedCost);
await act(async()=>{
  const set=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value')!.set!;
  for (const [input,value] of [[name,'Ateliê de teste'],[fixedCost,'0']] as const) {
    set.call(input,value);input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  }
});
await click(/^Salvar dados do ateliê$/,panel);
const saved=JSON.parse(workspaceStorage.getItem('atelie_workspace_finance_v1')!);
assert.equal(saved.settings.atelierName,'Ateliê de teste');
assert.equal(saved.settings.defaultFixedCostPercent,0);
assert.match(panel.textContent!, /Alterações salvas/);
await click(/^Visão geral$/);
assert(!document.querySelector('#atelier-atelierName'));
await act(async()=>root.unmount());
console.log('Configurações limitadas à conta e backup; Gestão permite editar e salvar os dados do ateliê.');
