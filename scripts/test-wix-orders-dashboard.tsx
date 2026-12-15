import React from 'react';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { HomeView } from '../src/components/HomeView';
import { WixOrdersView } from '../src/components/WixOrdersView';
import { parseWixOrderSnapshot, readWixOrderSnapshot, writeWixOrderSnapshot, clearWixOrderSnapshot } from '../src/utils/wixOrderSnapshot';
import { operationalWixItems, type WixOperationalOrder } from '../src/utils/wixOperationalOrders';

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
const panel=(orders: WixOperationalOrder[],busy:boolean,error = '') => <WixOrdersView source={{orders,checked:checkedAt,busy,cached:true,error,refresh:async()=>{}}}
 products={[]} materials={[]} projects={[]} onSaveProject={noop} onOpenProject={noop} />;
const page=renderToStaticMarkup(<HomeView artisanName="Joana" atelierName="LIARE" wixOrdersOnly openOrdersPanel={panel(cached.orders,true)}
 materials={[]} products={[]} purchases={[]} sales={[]} todos={[]} onUpdateTodos={noop} onNavigate={noop}/>);
assert.match(page,/Pedidos em aberto · 1/);
assert.match(page,/#321/);
assert.match(page,/Sincronizando/);
assert.match(page,/Planejar produção/);
assert.doesNotMatch(page,/Resumo financeiro|Vendas de|Total a receber|Próximas entregas|Cliente Reservado|informação que não entra/);
const failed=renderToStaticMarkup(panel(cached.orders,false,'Sem conexão.'));
assert.match(failed,/#321/);
assert.match(failed,/Mantive a última lista salva/);
writeWixOrderSnapshot(storage,'owner',{checkedAt, orders:[]});
assert.equal(readWixOrderSnapshot(storage,'owner')?.orders.length,0);
assert.doesNotMatch(renderToStaticMarkup(panel([],false)),/#321/);
clearWixOrderSnapshot(storage,'owner');
assert.equal(readWixOrderSnapshot(storage,'owner'),null);
console.log('Dashboard Wix: cache, sincronização, remoção de finalizados, privacidade e eliminação de totais enganosos.')
