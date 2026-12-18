import type { Product, Sale, SaleItem } from '../types';
import { isAgreedDeliveryDate } from './wixAgreedDelivery';
import { deliveredCounts, deliveriesForOrder, type WixInternalDeliveries } from './wixInternalDeliveries';
import type { WixStockReservation } from './wixStockReservations';
export type WixOperationalItem={id:string;name:string;quantity:number;sku:string;catalogKey?:string;packingGift?:true;options:{name:string;value:string}[]};
export type WixOperationalOrder={id:string;number:string;date:string;customer:string;whatsappNumber?:string;status:string;fulfillment:string;paid:boolean;items:WixOperationalItem[]};
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
  .replace(/\b45g\b/g,'45 g')
  .replace(/^vela (aromatica 190 g|botanica) /,'botanica ')
  .replace(/^classica ambar /,'classico ambar ');
export const eligibleWixRecipe=(p:Product)=>!p.isPaused&&!p.isIntermediate&&!p.isFamilyMother&&!p.kitSlots?.length&&!!p.items.length;
export function findWixRecipe(item:WixOperationalItem,products:Product[]) {
 const variants=item.options.filter(x=>/^aroma(s)?$/i.test(x.name.trim())).map(x=>x.value);
 // Configurable kits require an explicit breakdown. Never guess the fragrance.
 if(variants.length>1)return undefined;
 const name=normalize(item.name);
 const names=variants.length?[normalize(item.name+' '+variants[0]),...(name.endsWith(' '+normalize(variants[0]))?[name]:[])]:[name];
 const matches=products.filter(p=>{
   const candidate=normalize(p.name);
   return eligibleWixRecipe(p)&&(names.includes(candidate)||
     (name.startsWith('latinha 45 g ')&&names.includes(candidate.replace(/^latinha 45 g natal /,'latinha 45 g '))));
 });
 return matches.length===1?matches[0]:undefined;
}
export function operationalWixItems(order:WixOperationalOrder):WixOperationalItem[]{
 return order.items.flatMap(i=>{
  const isDuo=/^caixa (de )?presente duas latinhas(?: 45 g)?$/.test(normalize(i.name));
  const first=i.options.find(x=>normalize(x.name)==='aroma da primeira vela')?.value;
  const second=i.options.find(x=>normalize(x.name)==='aroma da segunda vela')?.value;
  if(!isDuo||!first||!second)return [i];
  return [first,second].map((aroma,index)=>({
    id:i.id+'-vela-'+index,name:'Latinha 45 g — '+aroma,quantity:i.quantity,sku:'',options:[],
  }));
 });
}
type WixPlanningProgress = {
 internalDeliveries?: WixInternalDeliveries;
 stockReservations?: readonly WixStockReservation[];
 agreedDeliveryDate?: string;
};
export function wixOrderForPlanning(order:WixOperationalOrder,products:Product[], overrides:Record<string,string>={}, progress:WixPlanningProgress={}):Sale{
 const delivered=deliveredCounts(deliveriesForOrder(progress.internalDeliveries,order.id));
 const reservations=new Map((progress.stockReservations ?? []).filter(row=>row.orderId===order.id).map(row=>[row.itemId,row]));
 const items:SaleItem[]=wixStockLines(order).filter(({item})=>item.packingGift!==true).map(({item:i,parentId})=>{
    const reservation=reservations.get(i.id);
    const linked=linkedWixProduct(i,order.id,products,overrides,reservation?.productId);
    const selected=linked?.items.length ? linked : undefined;
    return {id:i.id,productId:selected?.id||'',productName:i.name+(i.options.length?' · '+i.options.map(o=>o.value).join(' / '):''),quantity:i.quantity,unitPrice:0,unitCost:0,totalCost:0,deliveredQuantity:delivered.get(parentId)??0,
      reservedQuantity:reservation?.parentId===parentId ? reservation.quantity : 0};
 });
 const date=order.date?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(order.date)):'';
 return {id:'wix:'+order.id,orderNumber:order.number?Number(order.number):undefined,date,createdAt:order.date,deliveryScheduledDate:isAgreedDeliveryDate(progress.agreedDeliveryDate)?progress.agreedDeliveryDate:undefined,items,productId:items[0]?.productId||'',
  productName:items.map(x=>x.productName).join(', '),customerName:order.customer,quantity:items.reduce((n,x)=>n+x.quantity,0),
  unitPrice:0,unitCost:0,totalRevenue:0,totalCost:0,totalProfit:0,marginPercent:0,commercialStatus:'confirmed',deliveryStatus:'pendente_entrega',channel:'Wix'};
}

export const eligibleWixStockProduct=(p:Product)=>!p.isPaused&&!p.isIntermediate&&!p.isFamilyMother&&!p.kitSlots?.length;
export const wixLineKey=(orderId:string,itemId:string)=>orderId+':'+itemId;
export function wixStockLines(order:WixOperationalOrder) {
 return order.items.flatMap(parent=>operationalWixItems({...order,items:[parent]}).map(item=>({item,parentId:parent.id})));
}
export const wixCatalogRecipeKey=(item:WixOperationalItem)=>item.packingGift!==true&&typeof item.catalogKey==='string'&&
 /^[a-z0-9-]{1,80}:[a-z0-9-]{0,80}$/.test(item.catalogKey) ? 'catalog:'+item.catalogKey : '';
export function wixCatalogRecipe(item:WixOperationalItem,products:Product[],links:Record<string,string>) {
 const key=wixCatalogRecipeKey(item);
 const id=key&&Object.hasOwn(links,key)?links[key]:'';
 return id?products.find(p=>p.id===id&&eligibleWixStockProduct(p)):undefined;
}
export function linkedWixProduct(item:WixOperationalItem,orderId:string,products:Product[],links:Record<string,string>,reservedProductId?:string) {
 const key=wixLineKey(orderId,item.id);
 const saved=reservedProductId||(Object.hasOwn(links,key)?links[key]:'');
 if(saved)return products.find(p=>p.id===saved&&eligibleWixStockProduct(p));
 return wixCatalogRecipe(item,products,links)??findWixRecipe(item,products);
}
export function saveWixRecipeLink(links:Record<string,string>,orderId:string,item:WixOperationalItem,productId:string,remember=false){
 const key=wixLineKey(orderId,item.id), catalog=remember&&wixCatalogRecipeKey(item);
 if(links[key]===productId&&(!catalog||!productId||links[catalog]===productId))return links;
 return {...links,[key]:productId,...(catalog&&productId?{[catalog]:productId}:{})};
}

