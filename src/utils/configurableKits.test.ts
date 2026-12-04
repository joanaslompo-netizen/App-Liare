import assert from 'node:assert/strict';
import type { Product, Sale, SaleItem, StockMovement } from '../types';
import { combineComponents, kitLineFields, kitSignature, pickKit, stockReservations } from './configurableKits';
import { applyFinanceCommand, emptyFinance, type FinanceCommand } from './financeLedger';
import { buildInvoiceHtml } from './invoice';
import { DEFAULT_MATERIALS, DEFAULT_PRODUCTS, DEFAULT_SETTINGS } from './storage';
import { availableAtelier } from './consignments';

const product = (id:string,name:string,productFamily?:string,fragrance?:string,currentStock=2): Product => ({
  ...DEFAULT_PRODUCTS[0],id,name,customName:name,productFamily,fragrance,currentStock,
  isCustomRecipe:false,isIntermediate:false,isFamilyMother:false,isPaused:false,parentRecipeId:undefined,
  items:[],batchYield:1,unitCostFromBatch:5,totalCost:5,actualPrice:20,inventoryBusinessCost:4,inventoryLaborCost:1,
});
export const candle = product('vela1','Latinha Brisa','Latinha de 45 g','Brisa de Dezembro',2);
export const candle2 = product('vela2','Latinha Frutas','Latinha de 45 g','Frutas em Festa',2);
export const diffuser = product('dif1','Difusor Violeta','Difusor para carro','Violeta',3);
export const diffuser2 = product('dif2','Difusor Lavanda','Difusor para carro','Lavanda',0);
const packaging = {...DEFAULT_MATERIALS[0],id:'caixa',name:'Caixa',unit:'un' as const,unitCost:2,currentStock:4};
export const kit: Product = {...product('kit','Kit Presente',undefined,undefined,0),actualPrice:65,items:[{id:'caixa',type:'material',targetId:'caixa',quantity:1,unit:'un',name:'Caixa',unitCost:2,totalCost:2}],
  kitSlots:[{id:'candle',label:'Latinha de 45 g',modelId:'family:Latinha de 45 g',quantity:1},
    {id:'diffuser',label:'Difusor para carro',modelId:'family:Difusor para carro',quantity:1}]};
const products = [kit,candle,candle2,diffuser,diffuser2];
const initial = () => ({sales: [] as Sale[], products:structuredClone(products),materials:[{...packaging}],stockMovements:[] as StockMovement[],settings:DEFAULT_SETTINGS,finance:emptyFinance(),productions:[]});
function line(c=candle.id,d=diffuser.id,quantity=2):SaleItem {
  const row={id:'row',productId:kit.id,productName:kit.name,quantity,unitPrice:65,unitCost:0,totalCost:0};
  const f=kitLineFields(kit,pickKit(kit,{candle:c,diffuser:d},products),products);
  return {...row,...f,totalCost:quantity*(f.unitCost||0)};
}
function order(id:string, item=line()):Sale {
  return {id,date:'2026-12-04',createdAt:'2026-12-04',customerName:'Cliente fictícia',financialTracking:true,
    productId:item.productId,productName:item.productName,quantity:item.quantity,unitPrice:item.unitPrice,unitCost:item.unitCost,
    totalRevenue:item.quantity*item.unitPrice,totalCost:item.totalCost,totalProfit:0,marginPercent:0,deliveryStatus:'pendente_entrega',items:[item]};
}
const save=(w:ReturnType<typeof initial>,sale:Sale)=>applyFinanceCommand(w,{type:'save_order',sale});
const movement=(kind:'delivery'|'return',id:string,quantity=1):Extract<FinanceCommand,{type:'deliver'}>=>({type:'deliver',id,itemId:'row',saleId:'order',kind,quantity,date:'2026-12-04',restock:true});
const stock=(w:ReturnType<typeof initial>, id:string)=>w.products.find(p=>p.id===id)?.currentStock;
assert.throws(()=>pickKit(kit,{candle:candle.id},products),/Difusor/);
assert.throws(()=>pickKit(kit,{candle:diffuser.id,diffuser:diffuser.id},products),/Latinha/);
assert.notEqual(kitSignature(line()),kitSignature(line(candle2.id)));
assert.deepEqual([...combineComponents(line().kitComponents!)],[[candle.id,1],[diffuser.id,1]]);
assert.throws(()=>save(initial(),order('bad',{...line(),kitComponents:undefined})),/Latinha/);
const draft=save(initial(),{...order('order'),commercialStatus:'draft'});
assert.equal(draft.sales[0].items![0].reservedQuantity,0);
const first=save(initial(),order('order'));
assert.deepEqual(stockReservations(first.sales[0].items![0]), [[candle.id,2],[diffuser.id,2]]);
assert.equal(first.sales[0].items![0].reservedQuantity,2);
assert.equal(stock(first,candle.id),2);
assert.equal(availableAtelier(candle,first.sales),0);
const taken=save(first,order('another', {...line(),productId:candle.id,productName:candle.name,kitComponents:undefined,kitPackaging:undefined}));
assert.equal(taken.sales.find(s=>s.id==='another')?.items![0].reservedQuantity,0);
const edited=save(first,order('order',line(candle2.id,diffuser2.id)));
assert.equal(edited.sales[0].items![0].reservedQuantity,0,'Um componente disponível não torna o kit completo.');
assert.deepEqual(stockReservations(edited.sales[0].items![0]),[[candle2.id,2],[diffuser2.id,0]]);
assert.equal(availableAtelier(candle,edited.sales),2);
assert.throws(()=>applyFinanceCommand(edited,movement('delivery','blocked')),/Lavanda/);
assert.equal(stock(edited,candle2.id),2);
assert.equal(edited.stockMovements.length,0);
assert.throws(()=>applyFinanceCommand({...first,materials:[{...packaging,currentStock:0}]},movement('delivery','no-box')),/embalagem/i);
const delivered=applyFinanceCommand(first,movement('delivery','delivery'));
assert.equal(stock(delivered,candle.id),1);assert.equal(stock(delivered,diffuser.id),2);assert.equal(stock(delivered,kit.id),0);
assert.equal(delivered.materials[0].currentStock,3);
assert.equal(delivered.sales[0].deliveryStatus,'parcial');
assert.deepEqual(stockReservations(delivered.sales[0].items![0]),[[candle.id,1],[diffuser.id,1]]);
assert.equal(applyFinanceCommand(delivered,movement('delivery','delivery')),delivered);
assert.throws(()=>save(delivered,order('order',line(candle2.id))),/histórico/);
const returned=applyFinanceCommand(delivered,movement('return','return'));
assert.equal(stock(returned,candle.id),2);assert.equal(stock(returned,diffuser.id),3);assert.equal(returned.materials[0].currentStock,3,'Embalagem consumida não retorna ao estoque.');
const cancelled=applyFinanceCommand(edited,{type:'cancel_order',saleId:'order',date:'2026-12-04',destination:'refund',id:'cancel'});
assert.deepEqual(stockReservations(cancelled.sales[0].items![0]),[[candle2.id,0],[diffuser2.id,0]]);
const html=buildInvoiceHtml(first.sales[0],DEFAULT_SETTINGS,[],products);
assert(html.includes('Latinha de 45 g: Brisa de Dezembro') && html.includes('Difusor para carro: Violeta'));
console.log('Kits: variantes independentes, reserva por SKU, troca e falta de estoque, baixa sem duplicação, embalagem, devolução, cancelamento e fatura.');
