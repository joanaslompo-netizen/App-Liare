import type { Product, Sale, StockMovement } from '../types';
import { stockReservations } from './configurableKits';
import { deliveredCounts, deliveriesForOrder, registerWixInternalDelivery, type WixInternalDeliveries } from './wixInternalDeliveries';
import { isAgreedDeliveryDate } from './wixAgreedDelivery';
import { linkedWixProduct, wixStockLines, type WixOperationalOrder } from './wixOperationalOrders';

export interface WixStockReservation {
 orderId:string;orderNumber:string;itemId:string;parentId:string;productId:string;name:string;quantity:number;
}
export interface WixOrderOperationsSettings {
 wixRecipeLinks?:Record<string,string>;
 wixStockReservations?:WixStockReservation[];
 wixInternalDeliveries?:WixInternalDeliveries;
}
type Workspace = {
 settings: WixOrderOperationsSettings & {lastOrderNumber?:number}; products:Product[]; sales:Sale[]; stockMovements?:StockMovement[];
};
export type WixOrderCommand =
 | {type:'wix_reserve';id:string;date:string; order:WixOperationalOrder;itemId:string;productId:string;quantity:number}
 | {type:'wix_reservation_release';id:string;date:string;orderId:string;itemId:string;quantity:number;disposition:'shelf'|'delivered'}
 | {type:'wix_internal_delivery';order:WixOperationalOrder;request:{id:string;date:string;quantities:Record<string,number>};today:string};

export function activeWixReservations(settings:WixOrderOperationsSettings):WixStockReservation[] {
 const rows=settings.wixStockReservations;
 return Array.isArray(rows)?rows.filter(row=>row&&typeof row.orderId==='string'&&typeof row.itemId==='string'&&
  typeof row.productId==='string'&&Number.isSafeInteger(row.quantity)&&row.quantity>0):[];
}

export function legacyStockHold(sales:Sale[],productId:string) {
 return sales.reduce((total,sale)=>total+
  (sale.deliveryStatus==='entregue'||sale.commercialStatus==='cancelled'||sale.commercialStatus==='draft'?0:
   (sale.items||[]).reduce((n,item)=>n+stockReservations(item).reduce((k,[id,qty])=>k+(id===productId?qty:0),0),0)),0);
}
export function reservableStock(product:Product,sales:Sale[]) {
 return Math.max(0,Math.floor((product.currentStock||0)-legacyStockHold(sales,product.id)));
}

export function applyWixOrderCommand<T extends Workspace>(source:T,command:WixOrderCommand):T {
 const rows=activeWixReservations(source.settings);
 if (command.type==='wix_internal_delivery') {
  const wixInternalDeliveries=registerWixInternalDelivery(source.settings.wixInternalDeliveries,command.order,command.request,command.today);
  if(wixInternalDeliveries===source.settings.wixInternalDeliveries)return source;
  const wixStockReservations=rows.map(row=>{
   if(row.orderId!==command.order.id||!Object.hasOwn(command.request.quantities,row.parentId))return row;
   return {...row,quantity:Math.max(0,row.quantity-command.request.quantities[row.parentId])};
  }).filter(row=>row.quantity>0);
  return {...source,settings:{...source.settings,wixInternalDeliveries,wixStockReservations}};
 }
 const moves=source.stockMovements||[];
 const movementId='wix-reservation:'+command.id;
 if(moves.some(move=>move.id===movementId))return source;
 if(!command.id||!isAgreedDeliveryDate(command.date)||!Number.isSafeInteger(command.quantity)||command.quantity<1)
  throw new Error('Informe uma quantidade válida.');
 const orderId=command.type==='wix_reserve'?command.order.id:command.orderId;
 const row=rows.find(value=>value.orderId===orderId&&value.itemId===command.itemId);
 let next:WixStockReservation[];
 let productId:string;
 let delta:number;
 let reason:string;
 if(command.type==='wix_reserve'){
  const order=command.order;
  if(!orderId||!['APPROVED','PENDING'].includes(order.status)||!['NOT_FULFILLED','PARTIALLY_FULFILLED'].includes(order.fulfillment))
   throw new Error('Este pedido não está mais em aberto.');
  const matches=wixStockLines(order).filter(value=>value.item.id===command.itemId);
  const line=matches[0];
  if(matches.length!==1||!line||!Number.isSafeInteger(line.item.quantity))throw new Error('Confira a linha do pedido.');
  const product=linkedWixProduct(line.item,order.id,source.products,source.settings.wixRecipeLinks||{},row?.productId);
  if(!product||product.id!==command.productId||row&&row.productId!==product.id)throw new Error('Vincule o produto correto antes de reservar.');
  const delivered=deliveredCounts(deliveriesForOrder(source.settings.wixInternalDeliveries,order.id)).get(line.parentId)??0;
  const left=line.item.quantity-delivered-(row?.quantity??0);
  if(command.quantity>left)throw new Error('A reserva não pode passar do que ainda falta separar.');
  if(command.quantity>reservableStock(product,source.sales))throw new Error('Não há essa quantidade livre na prateleira.');
  productId=product.id;
  delta=-command.quantity;
  reason=`Separado para pedido Wix #${order.number}`;
  const updated={orderId,orderNumber:order.number,itemId:line.item.id,parentId:line.parentId,
    productId,name:line.item.name,quantity:(row?.quantity??0)+command.quantity};
  next=row?rows.map(value=>value===row?updated:value):[...rows,updated];
 }else{
  if(!row||command.quantity>row.quantity)throw new Error('Essa quantidade não está mais separada.');
  productId=row.productId;
  delta=command.disposition==='shelf'?command.quantity:0;
  reason=command.disposition==='shelf'?`Devolução da cesta do pedido Wix #${row.orderNumber}`:`Baixa da reserva do pedido Wix #${row.orderNumber}, sem retorno à prateleira`;
  if(delta&&!source.products.some(product=>product.id===productId))throw new Error('Não encontrei o produto original no estoque. A reserva foi preservada.');
  next=rows.map(value=>value===row?{...value,quantity:value.quantity-command.quantity}:value).filter(value=>value.quantity>0);
 }
 return {...source,
  products:delta?source.products.map(product=>product.id===productId?{...product,currentStock:(product.currentStock||0)+delta,updatedAt:command.date}:product):source.products,
  stockMovements:[...moves,{id:movementId,date:command.date,targetId:productId,type:'product',quantity:delta,reason,referenceId:'wix:'+orderId}],
  settings:{...source.settings,wixStockReservations:next},
 };
}
