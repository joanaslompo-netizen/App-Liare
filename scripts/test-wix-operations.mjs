import assert from 'node:assert/strict';
import { createHandler,summarize } from '../api/wix-orders.js';
const owner='owner-fixture';
const env={VITE_LIARE_COMPANY_OWNER_UID:owner,LIARE_WIX_ORDERS_READ_KEY:'read-key-fixture',LIARE_WIX_ORDERS_ACTIVE:'true'};
const calls=[];
const order={id:'wix-123',number:'10048',status:'APPROVED',fulfillmentStatus:'NOT_FULFILLED',billingInfo:{contactDetails:{firstName:'Ana',phone:'do-not-proxy'}},buyerInfo:{email:'do-not-proxy'},purchasedDate:'2026-12-13T13:48:06Z',
 lineItems:[{id:'item-1',quantity:2,productName:{original:'Caixa de Presente — Duas Latinhas'},descriptionLines:[{name:{original:'Aroma da primeira vela'},plainText:{original:'Frutas em Festa'}},{name:{original:'Aroma da segunda vela'},plainText:{original:'Tangerina e Canela'}}]}]};
const simulate=async(t='wrong',headers={},method='GET')=>{
 const handler=createHandler(env,async(url,request)=>{
  calls.push([url,request]);
  if(url.includes('identitytoolkit'))return Response.json({users:[{localId:t}]});
  assert.equal(request.headers.Authorization,'read-key-fixture');
  return Response.json({orders:[order,{...order,id:'archived',archived:true},{...order,id:'fulfilled',fulfillmentStatus:'FULFILLED'}]});
 },'firebase-public-key-fixture');
 let body,status;
 const res={setHeader(){},status(code){status=code;return res;},json(o){body=o;}};
 await handler({method,headers},res);return {status,body};
};
assert.equal((await simulate()).status,401);assert.equal(calls.length,0);
const headers={authorization:'Bearer abcdefghijklmnopqrstuvw'};
assert.equal((await simulate('wrong',headers)).status,403);assert.equal(calls.length,1);
assert.equal((await simulate(owner,headers,'POST')).status,405);assert.equal(calls.length,1);
const result=await simulate(owner,headers);
assert.equal(result.status,200);assert.equal(result.body.orders.length,1);
assert.equal(result.body.orders[0].items[0].options[1].value,'Tangerina e Canela');
assert.ok(!JSON.stringify(result).includes('do-not-proxy'));
assert.equal(summarize({...order,demo:true}),null);
const line={id:'milk',productName:{original:'Milk-shake de Morango'},quantity:1};
const imported=(ref,descriptionLines)=>summarize({...order,lineItems:[{...line,catalogReference:ref,descriptionLines}]}).items[0];
const ref={appId:'215238eb-22a5-4c36-9e7b-e7c08025e04e',catalogItemId:'product-milk'};
assert.equal(imported(ref).catalogKey,'product-milk:');
assert.equal(imported({...ref,options:{variantId:'Chocolate'}}).catalogKey,'product-milk:chocolate');
assert.equal(imported({...ref,options:{variantId:'Morango'}}).catalogKey,'product-milk:morango');
assert.equal(imported({...ref,options:{choices:{Aroma:'Chocolate'}}}).catalogKey,undefined);
assert.equal(imported(ref,[{name:'Aroma',plainText:'Chocolate'}]).catalogKey,undefined);
assert.equal(imported({...ref,appId:'other'}).catalogKey,undefined);
assert.equal(imported(undefined).catalogKey,undefined);
console.log('PASS owner authorization, read-only Wix method, archive skip, options, and privacy.');
