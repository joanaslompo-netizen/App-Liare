import { readFileSync } from 'node:fs';

const siteId = 'cc37e8e9-92da-4249-90bb-51b6f332515e';
const wixUrl = 'https://www.wixapis.com/ecom/v1/orders/search';
const authUrl = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup';
const txt=(x,n=150)=>typeof x==='string'?x.trim().slice(0,n):'';
const safeId=x=>typeof x==='string'&&/^[a-z0-9-]{1,80}$/i.test(x)?x:'';
const iso=x=>/^[0-9]{4}-[0-9]{2}-[0-9]{2}T/.test(x??'')?txt(x,40):'';
const textValue=x=>txt(typeof x==='string'?x:x?.original??x?.translated);
const stringNumber=x=>String(x??'').match(/^\d{1,14}$/)?.[0]??'';
const allowedStatus=new Set(['APPROVED','PENDING']);
const openFulfillment=new Set(['NOT_FULFILLED','PARTIALLY_FULFILLED']);
const safeOptions=x=>{const parts=[x?.plainText,x?.colorInfo,x?.modifierChoice];return {
  name:textValue(x?.name),value:parts.map(y=>textValue(y)||textValue(y?.name)||textValue(y?.value)).find(Boolean)||''
};};
const storesApp='215238eb-22a5-4c36-9e7b-e7c08025e04e';
function stableCatalogKey(line){
 const ref=line?.catalogReference, id=safeId(ref?.catalogItemId);
 if(!id||ref.appId!==storesApp)return '';
 const options=ref.options;
 if(options!=null&&(typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(key=>key!=='variantId')))return '';
 const variant=safeId(options?.variantId);
 if(options?.variantId&&!variant)return '';
 if(!variant&&Array.isArray(line.descriptionLines)&&line.descriptionLines.some(row=>{const option=safeOptions(row);return option.name&&option.value;}))return '';
 return id.toLowerCase()+':'+(variant?variant.toLowerCase():'');
}
const postcardTitle='Cartão Postal de Natal LIARE – Brinde';
const zeroPrice=x=>typeof x?.amount==='string'&&/^0(?:\.0+)?$/.test(x.amount);
export function isChristmasPackingGift(line){
 const name=textValue(line?.productName);
 // The checkout creates this exact non-catalog, zero-original-price line.
 // Free samples, and the paid postcard even after discounts, are not this gift.
 return name===postcardTitle&&!line?.catalogReference?.catalogItemId&&
  zeroPrice(line?.priceBeforeDiscounts??line?.price)&&zeroPrice(line?.price);
}
// Billing contact is the buyer; shipping/pickup may belong to someone else.
function buyerWhatsAppNumber(value){
 const raw=typeof value==='string'?value.trim():'';
 if(!/^\+?[0-9 ()\t.-]{8,40}$/.test(raw))return '';
 let digits=raw.replace(/\D/g,'');
 const explicit=raw.startsWith('+')||digits.startsWith('00');
 if(digits.startsWith('00'))digits=digits.slice(2);
 if(!explicit&&(digits.length===10||digits.length===11))digits='55'+digits;
 if(digits.startsWith('55'))return /^55[1-9]{2}(?:9\d{8}|[2-8]\d{7})$/.test(digits)?digits:'';
 return explicit&&/^[1-9]\d{7,14}$/.test(digits)?digits:'';
}
export function summarize(raw){
  if(!safeId(raw?.id)||raw.demo||raw.archived||!allowedStatus.has(raw.status)||!openFulfillment.has(raw.fulfillmentStatus))return null;
  const date=iso(raw.purchasedDate)||iso(raw.createdDate);
  const name=txt(raw.billingInfo?.contactDetails?.firstName,60);
  const whatsappNumber=buyerWhatsAppNumber(raw.billingInfo?.contactDetails?.phone);
  const items=(Array.isArray(raw.lineItems)?raw.lineItems:[]).slice(0,150).flatMap((x,i)=>{
    const quantity=x?.quantity;
    if(!Number.isInteger(quantity)||quantity<1||quantity>100000)return [];
    const catalogKey=stableCatalogKey(x);
    return [{...(catalogKey?{catalogKey}:{}),id:safeId(x.id)||String(i+1),name:textValue(x.productName)||'Item sem nome',quantity,
      sku:txt(x.physicalProperties?.sku,100),...(isChristmasPackingGift(x)?{packingGift:true}:{}),
      options:(Array.isArray(x.descriptionLines)?x.descriptionLines:[]).slice(0,12).map(safeOptions).filter(d=>d.name&&d.value)}];
  });
  return {id:raw.id,number:stringNumber(raw.number),date,customer:name,...(whatsappNumber?{whatsappNumber}:{}),status:raw.status,fulfillment:raw.fulfillmentStatus,paid:raw.paymentStatus==='PAID',items};
}
export const createHandler = (env,call,webApiKey) => async (req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  const send=(status,payload)=>res.status(status).json(payload);
  if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{error:'method_not_allowed'});}
  const token=/^Bearer ([A-Za-z0-9._-]{20,8192})$/.exec(req.headers.authorization||'')?.[1];
  const uid=env.VITE_LIARE_COMPANY_OWNER_UID?.trim();
  const key=env.LIARE_WIX_ORDERS_READ_KEY?.trim();
  const polling=env.LIARE_WIX_ORDERS_ACTIVE==='true';
  if(!token)return send(401,{error:'sign_in_required'});
  if(!uid||!webApiKey||!key||!polling)return send(503,{error:'not_configured'});
  try{
    const identity=await call(authUrl+'?key='+encodeURIComponent(webApiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),redirect:'error',signal:AbortSignal.timeout(5500)});
    if(!identity.ok)return send(identity.status>=500||identity.status===429?502:401,{error:'sign_in_required'});
    const a=await identity.json();
    if(!Array.isArray(a.users)||a.users.length!==1||a.users[0]?.localId!==uid||a.users[0]?.disabled===true)return send(403,{error:'not_allowed'});
    const deadline=performance.now()+15200;
    const found=new Map(); let cursor; const seen=new Set();
    do {
      const search=cursor?{cursorPaging:{limit:50,cursor}}:{
        filter:{status:{$in:['APPROVED','PENDING']},fulfillmentStatus:{$in:['NOT_FULFILLED','PARTIALLY_FULFILLED']},archived:{$ne:true},demo:{$ne:true}},
        sort:[{fieldName:'createdDate',order:'ASC'}],cursorPaging:{limit:50}
      };
      const left=deadline-performance.now();if(left<100)return send(502,{error:'temporary'});
      const wix=await call(wixUrl,{method:'POST',headers:{'wix-site-id':siteId,Authorization:key,'Content-Type':'application/json'},body:JSON.stringify({search}),redirect:'error',signal:AbortSignal.timeout(Math.min(6500,Math.floor(left)))});
      if(!wix.ok)return send(502,{error:wix.status===401||wix.status===403?'wix_permission':'temporary'});
      const p=await wix.json();if(!Array.isArray(p.orders)||p.orders.length>50)return send(502,{error:'temporary'});
      for(const o of p.orders){const row=summarize(o);if(row)found.set(row.id,row);}
      const next=p.metadata?.hasNext?p.metadata?.cursors?.next:null;
      if(p.metadata?.hasNext&&(typeof next!=='string'||seen.has(next)||seen.size>=11))return send(502,{error:'temporary'});
      if(next)seen.add(next);cursor=next;
    }while(cursor);
    return send(200,{orders:[...found.values()],checkedAt:new Date().toISOString()});
  }catch{return send(502,{error:'temporary'});}
};
let publicApiKey;
try{publicApiKey=JSON.parse(readFileSync(new URL('../firebase-applet-config.json',import.meta.url),'utf8')).apiKey;}catch{}
export default createHandler(process.env,(...args)=>fetch(...args),publicApiKey);

