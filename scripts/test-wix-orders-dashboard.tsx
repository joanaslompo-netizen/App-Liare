import React from 'react';
import assert from 'node:assert/strict';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { HomeView } from '../src/components/HomeView';
import { WixOrdersView } from '../src/components/WixOrdersView';
import { parseWixOrderSnapshot, readWixOrderSnapshot, writeWixOrderSnapshot, clearWixOrderSnapshot } from '../src/utils/wixOrderSnapshot';
import { operationalWixItems, type WixOperationalOrder } from '../src/utils/wixOperationalOrders';

import { changeAgreedDeliveryDate, deliveryCountdown, isAgreedDeliveryDate, saoPauloCalendarDate } from '../src/utils/wixAgreedDelivery';

assert.equal(saoPauloCalendarDate(new Date('2026-12-16T02:59:59Z')), '2026-12-15');
assert.equal(saoPauloCalendarDate(new Date('2026-12-16T03:00:00Z')), '2026-12-16');
assert.deepEqual(deliveryCountdown('2026-12-16','2026-12-15'), { overdue:false,label:'Amanhã' });
assert.deepEqual(deliveryCountdown('2026-12-15','2026-12-15'), { overdue:false,label:'Entrega hoje' });
assert.deepEqual(deliveryCountdown('2026-12-13','2026-12-15'), { overdue:true,label:'2 dias em atraso' });
assert.equal(isAgreedDeliveryDate('2026-02-29'),false);
assert.equal(isAgreedDeliveryDate('2028-02-29'),true);
assert.equal(isAgreedDeliveryDate('2026-12-15T12:00:00Z'),false);

const dom = new JSDOM('', { url: 'http://localhost' });
const storage = dom.window.localStorage;
const checkedAt = '2026-12-14T18:00:00.000Z';
const order: WixOperationalOrder = {
  id:'mock', number:'321', date:checkedAt, customer:'Cliente Reservado', status:'APPROVED', fulfillment:'NOT_FULFILLED', paid:true,
  items:[{id:'kit', name:'Caixa de Presente — Duas Latinhas', quantity:2, sku:'', options:[
    {name:'Aroma da primeira vela', value:'Frutas em Festa'},
    {name:'Aroma da segunda vela', value:'Tangerina e Canela'},
    {name:'Mensagem',value:'informação que não entra na cópia'},
  ]}],
};
const verified = parseWixOrderSnapshot({checkedAt, orders:[order,{...order,id:'attended',fulfillment:'FULFILLED'}]})!;
assert.equal(verified.orders.length,1);
assert.equal(parseWixOrderSnapshot({checkedAt, orders:[{...order,items:[null]}]}),null);
writeWixOrderSnapshot(storage,'owner',verified);
const cached=readWixOrderSnapshot(storage,'owner')!;
assert.equal(readWixOrderSnapshot(storage,'another-owner'),null);
assert.equal(cached.orders[0].customer,'');
assert.deepEqual(operationalWixItems(cached.orders[0]).map(i=>[i.name,i.quantity]), [
  ['Latinha 45 g — Frutas em Festa',2], ['Latinha 45 g — Tangerina e Canela',2],
]);
const noop = () => {};
const panel=(orders: WixOperationalOrder[],busy:boolean,error = '', agreedDeliveryDates?:Record<string,string>, onSaveAgreedDeliveryDate?:(id:string,date:string)=>void) => <WixOrdersView source={{orders,checked:checkedAt,busy,cached:true,error,refresh:async()=>{}}}
 onRegisterInternalDelivery={noop} agreedDeliveryDates={agreedDeliveryDates} onSaveAgreedDeliveryDate={onSaveAgreedDeliveryDate}
 products={[]} materials={[]} projects={[]} onSaveProject={noop} onOpenProject={noop} />;
const page=renderToStaticMarkup(<HomeView artisanName="Joana" atelierName="LIARE" wixOrdersOnly openOrdersPanel={panel(cached.orders,true)}
 materials={[]} products={[]} purchases={[]} sales={[]} todos={[]} onUpdateTodos={noop} onNavigate={noop}/>);
assert.match(page,/Pedidos em aberto · 1/);
assert.match(page,/#321/);
assert.match(page,/Sincronizando/);
assert.match(page,/Planejar produção/);
assert.doesNotMatch(page,/Resumo financeiro|Vendas de|Total a receber|Próximas entregas|Cliente Reservado|informação que não entra/);
let dates=changeAgreedDeliveryDate(undefined,'other','2026-12-25');
const today=saoPauloCalendarDate();
dates=changeAgreedDeliveryDate(dates,'mock',today);
assert.equal(JSON.parse(JSON.stringify({settings:{wixAgreedDeliveryDates:dates}})).settings.wixAgreedDeliveryDates.mock,today);
assert.match(renderToStaticMarkup(panel(cached.orders,false,'',dates,noop)),/Entrega hoje/);
const dayAhead = (days:number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0,10);
assert.match(renderToStaticMarkup(panel(cached.orders,false,'',{mock:dayAhead(1)},noop)),/<strong class="font-bold">Amanhã<\/strong>/);
assert.match(renderToStaticMarkup(panel(cached.orders,false,'',{mock:dayAhead(2)},noop)),/Faltam 2 dias/);
assert.doesNotMatch(renderToStaticMarkup(panel([],false,'',dates,noop)),/Entrega combinada/);
assert.equal(changeAgreedDeliveryDate(dates,'mock','2026-02-31'),dates);

Object.assign(globalThis,{window:dom.window,document:dom.window.document});
const host=dom.window.document.createElement('div') as HTMLDivElement;
const root=createRoot(host);
const render=()=>root.render(panel(cached.orders,false,'',dates,saveDate));
function saveDate(id:string,date:string) {
 dates=changeAgreedDeliveryDate(dates,id,date);
 render();
}
flushSync(render);
assert.match(host.querySelector('summary')?.textContent ?? '', /Entrega hoje/);
assert.equal(host.querySelector('input[type=date]'),null);
const card=host.querySelector('article')!;
const summary=card.querySelector('summary')!;
const details=summary.parentElement as HTMLDetailsElement;
assert.equal(details.open,false);
assert.equal(card.querySelector('[aria-label="Status do pedido #321"]')?.closest('details'),null);
assert.ok(details.querySelector('[aria-label="Abrir pedido #321"]'));
flushSync(()=>summary.click());
assert.equal(details.open,true);
const editDate=Array.from(host.querySelectorAll('button')).find(button=>button.textContent==='Editar data de entrega')!;
flushSync(()=>editDate.click());
assert.equal(host.querySelector<HTMLInputElement>('input[type=date]')?.value,today);
const remove=Array.from(host.querySelectorAll('button')).find(button=>button.textContent==='Remover data')!;
flushSync(()=>remove.click());
assert.equal(dates?.mock,undefined);
assert.equal(dates?.other,'2026-12-25');
assert.doesNotMatch(host.querySelector('summary')?.textContent ?? '', /Entrega hoje/);
assert.equal(host.querySelector('input[type=date]'),null);
assert.match(host.textContent||'',/Adicionar data de entrega/);
flushSync(()=>root.unmount());

const failed=renderToStaticMarkup(panel(cached.orders,false,'Sem conexão.'));
assert.match(failed,/#321/);
assert.match(failed,/Mantive a última lista salva/);
writeWixOrderSnapshot(storage,'owner',{checkedAt, orders:[]});
assert.equal(readWixOrderSnapshot(storage,'owner')?.orders.length,0);
assert.doesNotMatch(renderToStaticMarkup(panel([],false)),/#321/);
clearWixOrderSnapshot(storage,'owner');
assert.equal(readWixOrderSnapshot(storage,'owner'),null);
console.log('Dashboard Wix: cache, sincronização, remoção de finalizados, privacidade e eliminação de totais enganosos.')
