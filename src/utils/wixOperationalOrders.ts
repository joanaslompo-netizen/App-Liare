import type { Product, Sale, SaleItem } from '../types';
export type WixOperationalItem={id:string;name:string;quantity:number;sku:string;options:{name:string;value:string}[]};
export type WixOperationalOrder={id:string;number:string;date:string;customer:string;status:string;fulfillment:string;paid:boolean;items:WixOperationalItem[]};
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
  .replace(/\b45g\b/g,'45 g')
  .replace(/^vela (aromatica 190 g|botanica) /,'botanica ')
  .replace(/^classica ambar /,'classico ambar ');
export const eligibleWixRecipe=(p:Product)=>!p.isPaused&&!p.isIntermediate&&!p.isCustomRecipe&&!p.isFamilyMother&&!p.kitSlots?.length&&!!p.items.length;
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
export function wixOrderForPlanning(order:WixOperationalOrder,products:Product[], overrides:Record<string,string>={}):Sale{
 const items:SaleItem[]=operationalWixItems(order).map(i=>{
    const linked=linkedWixProduct(i,order.id,products,overrides);
    const selected=linked?.items.length ? linked : undefined;
    return {id:i.id,productId:selected?.id||'',productName:i.name+(i.options.length?' · '+i.options.map(o=>o.value).join(' / '):''),quantity:i.quantity,unitPrice:0,unitCost:0,totalCost:0,deliveredQuantity:0};
 });
 const date=order.date?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(order.date)):'';
 return {id:'wix:'+order.id,orderNumber:order.number?Number(order.number):undefined,date,createdAt:order.date,items,productId:items[0]?.productId||'',
  productName:items.map(x=>x.productName).join(', '),customerName:order.customer,quantity:items.reduce((n,x)=>n+x.quantity,0),
  unitPrice:0,unitCost:0,totalRevenue:0,totalCost:0,totalProfit:0,marginPercent:0,commercialStatus:'confirmed',deliveryStatus:'pendente_entrega',channel:'Wix'};
}

export const eligibleWixStockProduct=(p:Product)=>!p.isPaused&&!p.isIntermediate&&!p.isFamilyMother&&!p.kitSlots?.length;
export const wixLineKey=(orderId:string,itemId:string)=>orderId+':'+itemId;
export function wixStockLines(order:WixOperationalOrder) {
 return order.items.flatMap(parent=>operationalWixItems({...order,items:[parent]}).map(item=>({item,parentId:parent.id})));
}
export function linkedWixProduct(item:WixOperationalItem,orderId:string,products:Product[],links:Record<string,string>) {
 const key=wixLineKey(orderId,item.id);
 if (Object.hasOwn(links,key)) return products.find(product=>product.id===links[key]&&eligibleWixStockProduct(product));
 return findWixRecipe(item,products);
}
