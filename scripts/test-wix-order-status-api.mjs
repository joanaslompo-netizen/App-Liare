import assert from 'node:assert/strict';
import {createHandler} from '../api/wix-order-status.js';
let calls=[],owner='owner';
const env={VITE_LIARE_COMPANY_OWNER_UID:'owner',LIARE_WIX_ORDER_STATUS_ENABLED:'true',LIARE_APP_STATUS_KEY:'c'.repeat(64),LIARE_APP_STATUS_DISPATCH:'synthetic'};
const id='55555555-aaaa-aaaa-aaaa-555555555555';
const at='2026-12-16T15:30:00.000Z';
const handler=createHandler(env,async(url,x)=>{
 calls.push({url,x});
 if(url.includes('identitytoolkit'))return Response.json({users:[{localId:owner}]});
 assert.ok(url.endsWith('/api/internal/app-status'));
 assert.ok(!x.headers.Authorization);
 assert.equal(x.headers['X-Liare-App-Status-Key'],'c'.repeat(64));
 const body=JSON.parse(x.body);assert.equal(body.id,id);assert.ok(!Object.hasOwn(body,'token'));
 return Response.json({stage:body.op==='stage'?body.stage:'recebido',next:body.op==='stage'?[]:['separacao','entregue'],pickup:false,reviewed:body.op==='stage',pending:false,at,_private:'NEVER'});
},'firebase-web-public');
async function run(body,headers={},method='POST'){
 const req={method,body,headers:{'authorization':'Bearer aaaaaaaaaaaaaaaaaaaaaaaaaaa','origin':'https://app-liare-empresa.vercel.app','content-type':'application/json',...headers}};
 const res={statusCode:0,setHeader:()=>{},status(n){this.statusCode=n;return this;},json(data){return {status:this.statusCode,data};}};
 return handler(req,res);
}
assert.equal((await run({id,op:'read'},{authorization:''})).status,401);
assert.equal((await run({id,op:'read'},{origin:'https://other.example'})).status,403);
assert.equal(calls.length,0);
owner='someone-else';
assert.equal((await run({id,op:'stage',stage:'entregue',expectedStage:'recebido',expectedUpdatedAt:at})).status,403);
assert.equal(calls.length,1);
owner='owner';
const view=await run({id,op:'read'});
assert.equal(view.status,200);assert.equal(view.data.stage,'recebido');assert.ok(!Object.hasOwn(view.data,'_private'));
assert.equal((await run({id,op:'stage',stage:'canceled',expectedStage:'recebido',expectedUpdatedAt:at})).status,400);
const done=await run({id,op:'stage',stage:'entregue',expectedStage:'recebido',expectedUpdatedAt:at,token:'user-data'});
assert.equal(done.status,200);assert.equal(done.data.reviewed,true);
console.log('API: origem restrita, somente dona autenticada, contrato mínimo, consulta e confirmação.');
