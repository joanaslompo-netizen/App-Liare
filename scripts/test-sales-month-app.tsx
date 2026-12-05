import React, { act } from 'react';
import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';
import { workspaceStorage } from '../src/utils/workspaceStorage';
import { recordedSalesReport, salesReportLines } from '../src/utils/salesReports';
import { salesMonthFixture } from './sales-month-fixture';

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
for (const key of ['window','document','HTMLElement','HTMLInputElement','HTMLSelectElement','Event','MouseEvent','localStorage'])
  Object.defineProperty(globalThis,key,{value:dom.window[key],configurable:true});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true,requestAnimationFrame:(f:()=>void)=>setTimeout(f,0),cancelAnimationFrame:clearTimeout});
dom.window.scrollTo=()=>{};
dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
const { month, priorMonth, data } = salesMonthFixture();
const grouped = recordedSalesReport(data.sales, month);
assert.equal(grouped.totalCents, 17540);
assert.deepEqual(grouped.records.map(sale => sale.id), ['consigned','direct','direct2']);
assert.equal(salesReportLines(data.sales, data.products, data.finance, month, 'delivered').reduce((sum,line)=>sum+line.revenueCents,0), 32505);
workspaceStorage.setItem('atelie_workspace_finance_v1',JSON.stringify(data));
const { createRoot } = await import('react-dom/client');
const { default: App } = await import('../src/App');
const root = createRoot(document.querySelector('#root')!);
const get = <T extends HTMLElement>(selector: string) => {
  const node = document.querySelector<T>(selector);
  assert(node, selector);
  return node;
};
const click = async (selector: string) => act(async()=>get(selector).click());
async function byText(text: string, host: ParentNode = document) {
  const node = [...host.querySelectorAll('button')].find(button=>button.textContent?.includes(text));
  assert(node, text);
  await act(async()=>node.click());
}
async function setValue(selector: string, value: string) {
  const node = get<HTMLInputElement>(selector);
  await act(async()=>{
    const proto = node.tagName === 'SELECT' ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(node,value);
    node.dispatchEvent(new dom.window.Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));
  });
}
const list = () => get('section[aria-label="Lançamentos que compõem o total"]');
const total = () => get('[data-testid="reported-sales-total"]').textContent;
await act(async()=>root.render(<App/>));
const home = get('#btn-home-month-sales').querySelector('strong')?.textContent;
await click('#btn-home-month-sales');
assert.equal(total(), home);
assert.match(total()!, /175,40/);
assert.equal(list().querySelectorAll('li').length,3);
assert.match(list().textContent!, /Loja Parceira/);
assert.doesNotMatch(list().textContent!, /Ignorar|Entregue este mês/);
assert(!document.querySelector('.liare-sales-report dl'),'As análises ficam fechadas por padrão');
await setValue('[aria-label="Buscar lançamento"]', 'marcia');
assert.equal(list().querySelectorAll('li').length,1);
assert.match(total()!, /175,40/);
assert.match(list().textContent!, /110,25 na busca/);
await byText('Márcia', list());
assert.match(get('[data-testid="order-detail"]').textContent!, /Pedido #000012/);
await byText('Voltar',get('[data-testid="order-detail"]'));
assert.equal(get<HTMLInputElement>('[aria-label="Buscar lançamento"]').value,'marcia');
await setValue('[aria-label="Buscar lançamento"]', '');
await byText('Loja Parceira', list());
assert.match(document.body.textContent!, /Venda em consignação/);
assert(document.querySelector('details[open]'));
await byText('Voltar ao relatório');
await setValue('[aria-label="Período de vendas"]',priorMonth);
assert.match(total()!, /300,00/);
assert.equal(list().querySelectorAll('li').length,1);
await setValue('[aria-label="Período de vendas"]','all');
assert.match(total()!, /475,40/);
const saved=JSON.parse(workspaceStorage.getItem('atelie_workspace_finance_v1')!);
assert.deepEqual(saved.sales.map((sale:any)=>sale.totalRevenue),data.sales.map(sale=>sale.totalRevenue));
assert.equal(saved.finance.entries.length,0);
await act(async()=>root.unmount());
console.log('Vendas do mês: total idêntico ao início, com centavos e frete; busca, período, pedido e consignação funcionando sem alterar os lançamentos.');
