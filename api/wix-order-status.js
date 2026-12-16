import {readFileSync} from 'node:fs';
const target='https://liare-painel-de-pedidos.joanaslompo.chatgpt.site/api/internal/app-status';
const identityEndpoint='https://identitytoolkit.googleapis.com/v1/accounts:lookup';
const guid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const stages=new Set(['recebido','separacao','retirada','enviado','entregue']);
const timestamp=(x)=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
const secret=x=>typeof x==='string'&&/^[a-f\d]{64}$/.test(x);
export function createHandler(env, call, apiKey) {
 return async (req,res)=>{
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  const send=(status,data)=>res.status(status).json(data);
  if(req.method!=='POST'){res.setHeader('Allow','POST');return send(405,{error:'method'});}
  const token=/^Bearer ([A-Za-z0-9._-]{20,8192})$/.exec(req.headers.authorization||'')?.[1];
  if(!token)return send(401,{error:'sign_in'});
  if(req.headers.origin!=='https://app-liare-empresa.vercel.app')return send(403,{error:'not_allowed'});
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??'')||+req.headers['content-length']>900)return send(400,{error:'invalid'});
  const uid=env.VITE_LIARE_COMPANY_OWNER_UID?.trim();
  if(!uid||!apiKey||env.LIARE_WIX_ORDER_STATUS_ENABLED!=='true'||!secret(env.LIARE_APP_STATUS_KEY)||!env.LIARE_APP_STATUS_DISPATCH)return send(503,{error:'not_ready'});
  let data=req.body;
  try{if(typeof data==='string')data=JSON.parse(data);}catch{return send(400,{error:'invalid'});}
  if(typeof data?.id!=='string'||!guid.test(data.id)||!['read','stage'].includes(data.op))return send(400,{error:'invalid'});
  const action={id:data.id,op:data.op};
  if(data.op==='stage'){
   if(!stages.has(data.stage)||!stages.has(data.expectedStage)||!timestamp(data.expectedUpdatedAt))return send(400,{error:'invalid'});
   Object.assign(action,{stage:data.stage,expectedStage:data.expectedStage,expectedUpdatedAt:data.expectedUpdatedAt});
  }
  try{
   const reply=await call(identityEndpoint+'?key='+encodeURIComponent(apiKey),{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),signal:AbortSignal.timeout(5000)});
   if(!reply.ok)return send(reply.status>=500||reply.status===429?503:401,{error:'sign_in'});
   const person=await reply.json();
   if(!Array.isArray(person.users)||person.users.length!==1||person.users[0]?.localId!==uid||person.users[0]?.disabled===true)return send(403,{error:'not_allowed'});
   const panel=await call(target,{method:'POST',redirect:'error',signal:AbortSignal.timeout(24500),
    headers:{'Content-Type':'application/json','OAI-Sites-Authorization':'Bearer '+env.LIARE_APP_STATUS_DISPATCH,'X-Liare-App-Status-Key':env.LIARE_APP_STATUS_KEY},body:JSON.stringify(action)});
   if(!panel.ok)return send(panel.status===409?409:panel.status===404?404:503,{error:panel.status===409?'recheck':panel.status===404?'not_found':'temporary'});
   const r=await panel.json();
   if(!stages.has(r.stage)||!Array.isArray(r.next)||r.next.length>2||r.next.some(x=>!stages.has(x))||
      typeof r.pickup!=='boolean'||typeof r.reviewed!=='boolean'||typeof r.pending!=='boolean'||!timestamp(r.at))return send(503,{error:'temporary'});
   return send(200,{stage:r.stage,next:r.next,pickup:r.pickup,reviewed:r.reviewed,pending:r.pending,at:r.at});
  }catch{return send(503,{error:'temporary'});}
 };
}
let publicKey;
try{publicKey=JSON.parse(readFileSync(new URL('../firebase-applet-config.json',import.meta.url),'utf8')).apiKey;}catch{}
export default createHandler(process.env,(...args)=>fetch(...args),publicKey);
