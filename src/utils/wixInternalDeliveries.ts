import type { WixOperationalOrder } from './wixOperationalOrders';
import { isAgreedDeliveryDate } from './wixAgreedDelivery';

export interface InternalDeliveryLine {
  itemId: string;
  name: string;
  quantity: number;
}

export interface InternalDelivery {
  id: string;
  date: string;
  items: InternalDeliveryLine[];
}

export type WixInternalDeliveries = Record<string, InternalDelivery[]>;

export function deliveriesForOrder(deliveries: WixInternalDeliveries | undefined, orderId: string): InternalDelivery[] {
  const rows=deliveries && Object.hasOwn(deliveries,orderId) ? deliveries[orderId] : null;
  return Array.isArray(rows) ? rows.filter(row=>row && typeof row.id==='string' &&
    isAgreedDeliveryDate(row.date) && Array.isArray(row.items) && row.items.length>0 &&
    row.items.every(item=>item && typeof item.itemId==='string' && typeof item.name==='string' &&
      Number.isSafeInteger(item.quantity) && item.quantity>0)) : [];
}

export function deliveredCounts(deliveries: InternalDelivery[]) {
  const counts=new Map<string,number>();
  deliveries.forEach(batch=>batch.items.forEach(item=>counts.set(item.itemId,(counts.get(item.itemId)??0)+item.quantity)));
  return counts;
}

export function registerWixInternalDelivery(
  current: WixInternalDeliveries | undefined,
  order: WixOperationalOrder,
  request: {id:string;date:string;quantities:Record<string,number>},
  today: string,
): WixInternalDeliveries {
  if (!order.id || !request.id) throw new Error('Confira o pedido antes de registrar.');
  const history=deliveriesForOrder(current,order.id);
  if (history.some(r=>r.id===request.id)) return current!;
  if (!isAgreedDeliveryDate(request.date)||request.date>today) throw new Error('Informe a data em que a entrega aconteceu.');
  if (!['PENDING','APPROVED'].includes(order.status) || !['NOT_FULFILLED','PARTIALLY_FULFILLED'].includes(order.fulfillment))
    throw new Error('Só é possível registrar em um pedido em aberto.');
  const requested=Object.entries(request.quantities);
  if (!requested.length) throw new Error('Informe quantas unidades você entregou.');
  const counts=deliveredCounts(history);
  const items=requested.map(([itemId,quantity])=>{
    const matches=order.items.filter(item=>item.id===itemId);
    const item=matches[0];
    if (!itemId||matches.length!==1) throw new Error('A lista de itens mudou. Confira o pedido antes de registrar.');
    if (!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(item.quantity)||quantity>item.quantity-(counts.get(item.id)??0)) {
      throw new Error(`Confira a quantidade de ${item.name}: não pode passar do que falta entregar.`);
    }
    return {itemId,name:item.name,quantity};
  });
  return {...current,[order.id]:[...history,{id:request.id,date:request.date,items}]};
}
