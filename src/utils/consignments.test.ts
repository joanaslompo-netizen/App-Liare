import assert from 'node:assert/strict';
import { applyFinanceCommand, cashEffect, emptyFinance, makeEntry, orderBalance, orderPaid, type FinanceCommand } from './financeLedger';
import { applyConsignmentStockCommand, consignmentChecks, consignmentFingerprint, consignmentLots, consignmentStock, consignmentStockFingerprint, previewConsignmentCheck } from './consignments';
import { DEFAULT_PRODUCTS, DEFAULT_SETTINGS } from './storage';
import { salesReportLines } from './salesReports';
import type { ConsignmentLocation, Sale } from '../types';
const location: ConsignmentLocation = { id:'store',name:'Loja de teste',contact:'',commissionPercent:20,notes:'',updatedAt:'2026-11-03' };
const initial = () => ({sales:[] as Sale[],products:[{...DEFAULT_PRODUCTS[0],id:'p',name:'Vela teste',currentStock:30,isIntermediate:false,isCustomRecipe:false,isPaused:false,inventoryBusinessCost:10,inventoryLaborCost:5}],settings:{...DEFAULT_SETTINGS},finance:emptyFinance(),stockMovements:[]});
const base = () => applyFinanceCommand(initial(),{type:'consignment_location',location,expected:null});
const send: FinanceCommand = {type:'consignment_send',id:'send',locationId:'store',date:'2026-11-03',opening:false,items:[{productId:'p',quantity:10,unitPriceCents:2500}]};
let workspace = applyFinanceCommand(base(),send);
assert.equal(workspace.products[0].currentStock,20);assert.equal(consignmentStock(workspace.stockMovements,'store')[0].quantity,10);
assert.equal(workspace.sales.length,0);assert.equal(workspace.finance.entries.length,0);
assert.equal(applyFinanceCommand(workspace,send),workspace,'A retried shipment does not transfer twice.');
assert.throws(()=>applyFinanceCommand(workspace,{...send,id:'bad',items:[{productId:'p',quantity:21,unitPriceCents:2500}]}),/insuficiente/);
const unchanged = structuredClone(workspace);
const check: FinanceCommand = {type:'consignment_check',id:'week-one',locationId:'store',date:'2026-11-03',periodStart:'2026-11-03',expectedStock:consignmentStockFingerprint(workspace.stockMovements,'store'),expectedCommission:20,rows:[{productId:'p',sold:3,returned:0,lost:0}],note:'Conferência de teste'};
workspace=applyFinanceCommand(workspace,check);
assert.equal(workspace.products[0].currentStock,20,'Sales use the local stock, with no second atelier deduction.');
assert.equal(consignmentStock(workspace.stockMovements,'store')[0].quantity,7);
const first=workspace.sales[0];assert.equal(first.totalRevenue,75);assert.equal(first.consignmentCommissionCents,1500);assert.equal(orderBalance(first,workspace.finance),6000);assert.equal(first.discountAmount,undefined);
assert.equal(workspace.finance.entries.length,0,'Confirming sales does not invent a received transfer.');
const report=salesReportLines(workspace.sales,workspace.products,workspace.finance,'all','delivered');
assert.equal(report[0].revenueCents,7500);assert.equal(report[0].commissionCents,1500);assert.equal(report[0].businessCostCents,3000);assert.equal(report[0].laborCents,1500);
assert.equal(applyFinanceCommand(workspace,check),workspace);
assert.throws(()=>applyFinanceCommand(workspace,{...check,id:'stale'}),/estoque.*mudou/);
assert.throws(()=>applyFinanceCommand(unchanged,{...check,id:'invalid',rows:[{productId:'p',sold:11,returned:0,lost:0}]}),/supera o estoque/);
assert.throws(()=>applyFinanceCommand(unchanged,{...check,id:'missing',rows:[]}),/todos os produtos/);
assert.throws(()=>applyFinanceCommand(unchanged,{...check,id:'fractional',rows:[{productId:'p',sold:1.5,returned:0,lost:0}]}),/inteiras/);
assert.throws(()=>applyFinanceCommand(workspace,{type:'consignment_location',location:{...location,archived:true},expected:consignmentFingerprint(location)}),/Retire as peças/);
const payment:FinanceCommand={type:'consignment_payment',id:'payment',locationId:'store',date:'2026-11-03',amountCents:2000,account:'Principal',method:'PIX'};
workspace=applyFinanceCommand(workspace,payment);
assert.equal(orderPaid(first,workspace.finance),2000);assert.equal(orderBalance(first,workspace.finance),4000);assert.equal(workspace.finance.entries.reduce((n,e)=>n+cashEffect(e,workspace.finance),0),2000);
assert.equal(applyFinanceCommand(workspace,payment),workspace);
assert.throws(()=>applyFinanceCommand(workspace,{...payment,amountCents:3000}),/outros dados/);
assert.throws(()=>applyFinanceCommand(workspace,{...payment,id:'over',amountCents:4001}),/supera/);
assert.throws(()=>applyFinanceCommand(workspace,{type:'consignment_undo',id:'undo-paid',locationId:'store',date:'2026-11-03',originalId:'week-one',expectedStock:consignmentStockFingerprint(workspace.stockMovements,'store')}),/Estorne/);
workspace=applyFinanceCommand(workspace,{type:'entry',entry:makeEntry('reversal',20,{referenceId:workspace.finance.entries[0].id,date:'2026-11-03'})});
const undo:FinanceCommand={type:'consignment_undo',id:'undo',locationId:'store',date:'2026-11-03',originalId:'week-one',expectedStock:consignmentStockFingerprint(workspace.stockMovements,'store')};
workspace=applyFinanceCommand(workspace,undo);
assert.equal(consignmentStock(workspace.stockMovements,'store')[0].quantity,10);assert.equal(workspace.products[0].currentStock,20);assert.equal(workspace.sales[0].commercialStatus,'cancelled');
assert.equal(salesReportLines(workspace.sales,workspace.products,workspace.finance,'all','delivered').length,0);assert.equal(workspace.finance.entries.reduce((n,e)=>n+cashEffect(e,workspace.finance),0),0);
assert.equal(applyFinanceCommand(workspace,undo),workspace);

let lots=applyFinanceCommand(base(),send);
lots.products[0]={...lots.products[0],inventoryBusinessCost:12,inventoryLaborCost:6};
lots=applyFinanceCommand(lots,{...send,id:'second-send',items:[{productId:'p',quantity:2,unitPriceCents:3000}]});
const preview=previewConsignmentCheck(lots.stockMovements,'store',[{productId:'p',sold:10,returned:1,lost:1}],20);
assert.equal(preview.grossCents,25000,'Oldest prices and costs are used first.');
lots=applyFinanceCommand(lots,{...check,id:'all',expectedStock:consignmentStockFingerprint(lots.stockMovements,'store'),rows:[{productId:'p',sold:10,returned:1,lost:1}]});
assert.equal(lots.sales[0].totalRevenue,250);assert.equal(lots.sales[0].totalBusinessCost,100);assert.equal(lots.products[0].currentStock,19);assert.equal(consignmentStock(lots.stockMovements,'store').length,0);
assert.equal(lots.stockMovements.filter(m=>m.locationId==='store'&&m.consignment?.kind==='loss').reduce((n,m)=>n-m.quantity*(m.businessUnitCost||0),0),12);
lots=applyFinanceCommand(lots,{type:'consignment_undo',id:'restore-all',locationId:'store',date:'2026-11-03',originalId:'all',expectedStock:consignmentStockFingerprint(lots.stockMovements,'store')});
assert.equal(lots.products[0].currentStock,18);assert.equal(consignmentStock(lots.stockMovements,'store')[0].quantity,12);
assert.equal(lots.stockMovements.filter(m=>m.locationId==='store'&&m.consignment?.kind==='loss').reduce((n,m)=>n-m.quantity*(m.businessUnitCost||0),0),0);
const opened=applyFinanceCommand(base(),{...send,opening:true});assert.equal(opened.products[0].currentStock,30);assert.equal(consignmentStock(opened.stockMovements,'store')[0].quantity,10);
const reserved=base();reserved.sales=[{...first,id:'reserved',consignmentLocationId:undefined,items:[{...first.items![0],reservedQuantity:25}]}];
assert.throws(()=>applyFinanceCommand(reserved,send),/reservadas/);
for(const percent of [0,100,33.33]){
 let candidate=applyFinanceCommand(initial(),{type:'consignment_location',location:{...location,commissionPercent:percent},expected:null});
 candidate=applyFinanceCommand(candidate,{...send,items:[{productId:'p',quantity:3,unitPriceCents:101}]});
 candidate=applyFinanceCommand(candidate,{...check,expectedStock:consignmentStockFingerprint(candidate.stockMovements,'store'),expectedCommission:percent,rows:[{productId:'p',sold:3,returned:0,lost:0}]});
 assert.equal(candidate.sales[0].consignmentCommissionCents,Math.round(303*percent/100));assert.equal(orderBalance(candidate.sales[0],candidate.finance),303-Math.round(303*percent/100));
}
let changed=applyFinanceCommand(base(),send);changed=applyFinanceCommand(changed,{type:'consignment_location',location:{...location,commissionPercent:30,updatedAt:'changed'},expected:consignmentFingerprint(location)});
assert.throws(()=>applyFinanceCommand(changed,{...check,expectedStock:consignmentStockFingerprint(changed.stockMovements,'store')}),/comissão.*mudou/);
assert.throws(()=>applyFinanceCommand(changed,{type:'consignment_location',location:{...location,commissionPercent:40},expected:consignmentFingerprint(location)}),/outro aparelho/);
assert.throws(()=>applyFinanceCommand(base(),{...send,items:[{productId:'p',quantity:1,unitPriceCents:NaN}]}),/inválido/);
assert.deepEqual(unchanged.sales,[],'Previews and failed operations preserve the original workspace.');
// Two conferences closed on the same day still collect the older one first.
let periods=applyFinanceCommand(base(),send);
periods=applyFinanceCommand(periods,check);
periods.sales=periods.sales.map(sale=>({...sale,createdAt:'2026-11-03T10:00:00.000Z'}));
periods=applyFinanceCommand(periods,{...check,id:'aaa-newer',expectedStock:consignmentStockFingerprint(periods.stockMovements,'store'),rows:[{productId:'p',sold:1,returned:0,lost:0}]});
periods.sales=periods.sales.map(sale=>sale.id==='consignment:aaa-newer'?{...sale,createdAt:'2026-11-03T11:00:00.000Z'}:sale);
periods=applyFinanceCommand(periods,{...payment,id:'oldest-first',amountCents:6500});
assert.equal(orderBalance(periods.sales.find(sale=>sale.id==='consignment:week-one')!,periods.finance),0);
assert.equal(orderBalance(periods.sales.find(sale=>sale.id==='consignment:aaa-newer')!,periods.finance),1500);
assert.equal(periods.finance.entries.reduce((n,entry)=>n+cashEffect(entry,periods.finance),0),6500);
// A retirada é uma transferência independente da conferência e do financeiro.
const sent = applyFinanceCommand(base(), send);
const withdraw: FinanceCommand = { type:'consignment_withdraw', id:'withdraw', locationId:'store', date:'2026-11-03', expectedStock:consignmentStockFingerprint(sent.stockMovements,'store'), items:[{productId:'p',quantity:3}], note:'Retirada de teste' };
const withdrawn = applyFinanceCommand(sent,withdraw);
assert.equal(withdrawn.products[0].currentStock,23);assert.equal(consignmentStock(withdrawn.stockMovements,'store')[0].quantity,7);
assert.deepEqual(withdrawn.sales,sent.sales);assert.deepEqual(withdrawn.finance,sent.finance);assert.equal(consignmentChecks(withdrawn.stockMovements,'store').length,0);
assert.equal(applyFinanceCommand(withdrawn,withdraw),withdrawn,'Retry never returns stock twice.');
assert.throws(()=>applyFinanceCommand(withdrawn,{...withdraw,items:[{productId:'p',quantity:2}]}),/outros dados/);
assert.throws(()=>applyFinanceCommand(withdrawn,{...withdraw,id:'stale-withdraw'}),/estoque.*mudou/);
assert.equal(withdrawn.stockMovements.filter(move=>move.consignment?.operationId==='withdraw').length,2);
assert.equal(withdrawn.stockMovements.at(-2)!.note,'Retirada de teste');assert.equal(withdrawn.stockMovements.at(-1)!.locationId,undefined);
for(const items of [[],[{productId:'p',quantity:0}],[{productId:'p',quantity:-1}],[{productId:'p',quantity:1.5}],[{productId:'p',quantity:11}],[{productId:'missing',quantity:1}],[{productId:'p',quantity:1},{productId:'p',quantity:1}],[{productId:'p',quantity:1},{productId:'missing',quantity:1}]]){
 assert.throws(()=>applyFinanceCommand(sent,{...withdraw,items}));
}
assert.equal(sent.products[0].currentStock,20,'Failed withdrawals never partially change the original.');assert.equal(sent.stockMovements.length,2);
const returnedOpening=applyFinanceCommand(opened,{...withdraw,expectedStock:consignmentStockFingerprint(opened.stockMovements,'store'),items:[{productId:'p',quantity:10}]});
assert.equal(returnedOpening.products[0].currentStock,40);assert.deepEqual(consignmentStock(returnedOpening.stockMovements,'store'),[]);
let mixed=applyFinanceCommand(base(),send);
mixed.products[0]={...mixed.products[0],inventoryBusinessCost:20,inventoryLaborCost:8};
mixed=applyFinanceCommand(mixed,{...send,id:'new-lot',items:[{productId:'p',quantity:2,unitPriceCents:3000}]});
mixed=applyFinanceCommand(mixed,{...withdraw,expectedStock:consignmentStockFingerprint(mixed.stockMovements,'store'),items:[{productId:'p',quantity:11}]});
assert.equal(mixed.products[0].currentStock,29);assert.ok(Math.abs(mixed.products[0].inventoryBusinessCost!-480/29)<1e-9);assert.ok(Math.abs(mixed.products[0].inventoryLaborCost!-202/29)<1e-9);
assert.equal(consignmentStock(mixed.stockMovements,'store')[0].quantity,1);assert.equal(consignmentLots(mixed.stockMovements,'store').find(lot=>lot.quantity)!.businessCost,20);
let twoLocations=applyFinanceCommand(sent,{type:'consignment_location',location:{...location,id:'other'},expected:null});
twoLocations=applyFinanceCommand(twoLocations,{...send,id:'other-send',locationId:'other',items:[{productId:'p',quantity:2,unitPriceCents:2500}]});
const otherStock=consignmentStock(twoLocations.stockMovements,'other');
twoLocations=applyFinanceCommand(twoLocations,withdraw);assert.deepEqual(consignmentStock(twoLocations.stockMovements,'other'),otherStock);
const afterSales=applyFinanceCommand(periods,{...withdraw,expectedStock:consignmentStockFingerprint(periods.stockMovements,'store'),items:[{productId:'p',quantity:6}]});
assert.deepEqual(afterSales.sales,periods.sales);assert.deepEqual(afterSales.finance,periods.finance);assert.deepEqual(consignmentChecks(afterSales.stockMovements,'store'),consignmentChecks(periods.stockMovements,'store'));
assert.equal(afterSales.products[0].currentStock,26);assert.deepEqual(consignmentStock(afterSales.stockMovements,'store'),[]);
assert.throws(()=>applyFinanceCommand(afterSales,{...undo,id:'undo-after-withdraw',originalId:'aaa-newer',expectedStock:consignmentStockFingerprint(afterSales.stockMovements,'store')}),/antes de uma nova movimentação/);
console.log('Consignações: envios, reservas, lotes/custos, conferência/comissão, repasses e correção; retirada parcial/total, saldo inicial, histórico, financeiro preservado, validação e repetição passaram.');

// The old remaining-only command cannot silently turn a count into a sale.
const three = applyFinanceCommand(base(), { ...send, items: [{ ...send.items[0], quantity: 3 }] });
const check3 = { ...check, id: 'check-three', expectedStock: consignmentStockFingerprint(three.stockMovements, 'store') };
assert.throws(() => applyFinanceCommand(three, { ...check3, rows: [{ productId: 'p', remaining: 0, returned: 0, lost: 0 }] } as unknown as FinanceCommand), /Informe quantidades inteiras/);
const noSales = applyFinanceCommand(three, { ...check3, rows: [{ productId: 'p', sold: 0, returned: 0, lost: 3 }] });
assert.equal(noSales.sales.length, 0);
assert.equal(noSales.stockMovements.filter(move => move.consignment?.kind === 'loss').reduce((sum, move) => sum - move.quantity, 0), 3);
assert.equal(consignmentStock(noSales.stockMovements, 'store').length, 0);
assert.deepEqual(noSales.finance, three.finance);
assert.deepEqual(noSales.products, three.products);

const fixBalance = { type: 'consignment_adjust', id: 'balance-zero', locationId: 'store', date: '2026-11-03', productId: 'p', counted: 0,
  expectedStock: check3.expectedStock } satisfies FinanceCommand;
const fixed = applyFinanceCommand(three, fixBalance);
assert.equal(consignmentStock(fixed.stockMovements, 'store').length, 0);
assert.equal(fixed.stockMovements.at(-1)!.consignment?.kind, 'adjustment');
assert.deepEqual(fixed.sales, three.sales);
assert.deepEqual(fixed.finance, three.finance);
assert.deepEqual(fixed.products, three.products);
assert.equal(applyFinanceCommand(fixed, fixBalance), fixed);
const increased = applyFinanceCommand(fixed, { ...fixBalance, id: 'balance-increase', counted: 2,
  expectedStock: consignmentStockFingerprint(fixed.stockMovements, 'store') });
assert.equal(consignmentStock(increased.stockMovements, 'store')[0].quantity, 2);
assert.equal(consignmentStock(increased.stockMovements, 'store')[0].valueCents, 5000);
assert.deepEqual(increased.products, three.products);
assert.throws(() => applyFinanceCommand(increased,{ ...fixBalance, id:'stale-adjust' }), /estoque.*mudou/);

const mistake = applyFinanceCommand(three, { ...check3, rows: [{ productId: 'p', sold: 3, returned: 0, lost: 0 }] });
const refilled = applyFinanceCommand(mistake, { ...send, id: 'replenished', date: '2026-11-04', items: [{...send.items[0], quantity: 2 }] });
const correction = { type:'consignment_reclassify', id:'correct-three', locationId:'store', date:'2026-11-05',
  expectedStock:consignmentStockFingerprint(refilled.stockMovements,'store'), saleId:mistake.sales[0].id, expectedSale:consignmentFingerprint(mistake.sales[0]),
  items:[{ itemId:mistake.sales[0].items![0].id!, quantity:3 }], destination:'loss', note:'Três velas descartadas por lote ruim' } satisfies FinanceCommand;
const reclassified = applyFinanceCommand(refilled, correction);
assert.equal(reclassified.sales[0].commercialStatus,'cancelled');
assert.equal(salesReportLines(reclassified.sales,reclassified.products,reclassified.finance,'all','delivered').length,0);
assert.equal(orderBalance(reclassified.sales[0],reclassified.finance),6000,'O pedido cancelado mantém seu valor original de auditoria.');
assert.deepEqual(consignmentStock(reclassified.stockMovements,'store'),consignmentStock(refilled.stockMovements,'store'));
assert.deepEqual(reclassified.products,refilled.products);
assert.deepEqual(reclassified.finance,refilled.finance);
assert.deepEqual(reclassified.stockMovements.slice(0,refilled.stockMovements.length),refilled.stockMovements);
assert.equal(reclassified.stockMovements.at(-1)?.consignment?.kind,'loss');
assert.equal(reclassified.stockMovements.at(-1)?.quantity,-3);
assert.equal(reclassified.stockMovements.at(-1)?.date,mistake.sales[0].date);
assert.equal(applyFinanceCommand(reclassified,correction),reclassified);
assert.throws(()=>applyFinanceCommand(reclassified,{...correction,id:'new-correction',
  expectedStock:consignmentStockFingerprint(reclassified.stockMovements,'store')}),/já corrigida/);
const paid = applyFinanceCommand(refilled, { ...payment, id: 'paid-mistake', date:'2026-11-04' });
assert.throws(()=>applyFinanceCommand(paid,{...correction,expectedSale:consignmentFingerprint(paid.sales[0])}),/repasse/);
const neutral = applyFinanceCommand(refilled,{...correction,destination:'adjustment'});
assert.equal(neutral.stockMovements.at(-1)?.consignment?.kind,'adjustment');
assert.deepEqual(neutral.finance,refilled.finance);

// A checkout with two products keeps the valid line and recalculates only its commission.
let pair = base();
pair.products.push({ ...pair.products[0], id:'q', name:'Vela válida' });
pair = applyFinanceCommand(pair,{...send,items:[{ ...send.items[0],quantity:3 },{ productId:'q',quantity:2,unitPriceCents:1700 }]});
pair = applyFinanceCommand(pair,{...check3,expectedStock:consignmentStockFingerprint(pair.stockMovements,'store'),
  rows:[{productId:'p',sold:3,returned:0,lost:0},{productId:'q',sold:2,returned:0,lost:0}]});
const editedPair = applyFinanceCommand(pair,{...correction,expectedStock:consignmentStockFingerprint(pair.stockMovements,'store'),
  saleId:pair.sales[0].id,expectedSale:consignmentFingerprint(pair.sales[0]),items:[{itemId:pair.sales[0].items![0].id!,quantity:3}]});
assert.equal(editedPair.sales[0].totalRevenue,34);
assert.equal(editedPair.sales[0].consignmentCommissionCents,680);
assert.deepEqual(editedPair.sales[0].items,pair.sales[0].items?.filter(item=>item.productId==='q'));
assert.equal(editedPair.sales[0].commercialStatus,'confirmed');
assert.deepEqual(consignmentStock(editedPair.stockMovements,'store'),consignmentStock(pair.stockMovements,'store'));
console.log('Conferência explícita: descarte puro, ajuste neutro e correção de venda antiga sem mudar saldo ou caixa passaram.');

const pLine = pair.sales[0].items![0], qLine = pair.sales[0].items![1];
const changeSome = { ...correction, id:'correct-some', expectedStock:consignmentStockFingerprint(pair.stockMovements,'store'),
  saleId:pair.sales[0].id, expectedSale:consignmentFingerprint(pair.sales[0]), note: undefined,
  items:[{itemId:pLine.id!,quantity:1},{itemId:qLine.id!,quantity:2}] };
const fewer = applyFinanceCommand(pair,changeSome);
assert.equal(fewer.sales[0].totalRevenue,50);
assert.equal(fewer.sales[0].quantity,2);
assert.equal(fewer.sales[0].items![0].deliveredQuantity,2);
assert.equal(fewer.sales[0].items![0].totalCost,30);
assert.equal(fewer.sales[0].consignmentCommissionCents,1000);
assert.deepEqual(fewer.finance,pair.finance);
assert.deepEqual(consignmentStock(fewer.stockMovements,'store'),[]);
assert.deepEqual(fewer.stockMovements.slice(-4).map(move=>move.quantity),[1,-1,2,-2]);
assert.equal(fewer.stockMovements.at(-1)?.note,undefined);
assert.throws(()=>applyFinanceCommand(pair,{...changeSome,items:[{itemId:pLine.id!,quantity:4}]}),/supera/);
assert.throws(()=>applyFinanceCommand(pair,{...changeSome,items:[{itemId:pLine.id!,quantity:1},{itemId:pLine.id!,quantity:1}]}),/repetições/);
assert.throws(()=>applyFinanceCommand(fewer,{...changeSome,id:'stale'}),/estoque.*mudou/);
assert.equal(applyFinanceCommand(fewer,changeSome),fewer);

// One product can have two original lots with different prices. Selecting the
// second line must reduce only that lot, even after another line is removed.
let priced = applyFinanceCommand(base(),{...send,items:[{...send.items[0],quantity:2}]});
priced = applyFinanceCommand(priced,{...send,id:'different-price',items:[{...send.items[0],quantity:3,unitPriceCents:3500}]});
priced = applyFinanceCommand(priced,{...check3,expectedStock:consignmentStockFingerprint(priced.stockMovements,'store'),
  rows:[{productId:'p',sold:5,returned:0,lost:0}]});
const [firstLot, secondLot] = priced.sales[0].items!;
const oneLot = applyFinanceCommand(priced,{...changeSome,id:'correct-first-price',saleId:priced.sales[0].id,
  expectedSale:consignmentFingerprint(priced.sales[0]),expectedStock:consignmentStockFingerprint(priced.stockMovements,'store'),
  items:[{itemId:firstLot.id!,quantity:2}]});
const later = applyFinanceCommand(oneLot,{...changeSome,id:'correct-second-price',saleId:oneLot.sales[0].id,
  expectedSale:consignmentFingerprint(oneLot.sales[0]),expectedStock:consignmentStockFingerprint(oneLot.stockMovements,'store'),
  items:[{itemId:secondLot.id!,quantity:1}]});
assert.deepEqual(later.sales[0].items!.map(it=>[it.id,it.quantity,it.unitPrice]),[[secondLot.id,2,35]]);
assert.equal(later.sales[0].totalRevenue,70);
assert.equal(later.stockMovements.at(-1)?.consignment?.lotId,'different-price:lot:0');
assert.equal(later.stockMovements.at(-1)?.consignment?.originalSaleItemId,secondLot.id);
console.log('Correção parcial em lote: quantidades, limites, preços, ausência de nota e idempotência passaram.');
