import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import * as protocol from './workspaceRecordStore';
import { syncFailureKind } from './syncRetryPolicy';
import { withoutReservations } from '../utils/configurableKits';
import * as workspaceConfig from '../config/workspace';
import * as ledger from '../utils/financeLedger';
import { consignmentFingerprint, consignmentStock, consignmentStockFingerprint } from '../utils/consignments';
import { purchaseFingerprint } from '../utils/purchaseEditing';
import { orderQuantityFingerprint } from '../utils/orderQuantityCorrection';
import {DEFAULT_SETTINGS,DEFAULT_PRODUCTS} from '../utils/storage';
import {autoMaterials,autoProducts} from '../../scripts/automaticManufacturingFixtures';
const docs=new Map<string,any>(),versions=new Map<string,number>();
const legacy=`users/test/workspaces/${workspaceConfig.WORKSPACE_ID}`;
let cloud:any={userId:'test',version:3,materials:[],products:[{...DEFAULT_PRODUCTS[0],id:'p',currentStock:10}],sales:[],purchases:[],customers:[{id:'c',name:'Cliente'}],suppliers:[],settings:DEFAULT_SETTINGS,finance:ledger.emptyFinance(),revision:1};
const sale=(id:string)=>({id,date:'2026-10-14',productId:'p',productName:'Vela',quantity:1,unitPrice:250,totalRevenue:250,totalCost:20,items:[{id:`line_${id}`,productId:'p',productName:'Vela',quantity:1,unitPrice:250,unitCost:20,totalCost:20}],customerId:'c',financialTracking:true,legacyPaidCents:0});
cloud.sales=[sale('a'),sale('b')];cloud.finance.entries=[ledger.makeEntry('receipt',300,{id:'advance',customerId:'c'})];docs.set(legacy,structuredClone(cloud));
const snapshot=(ref:string)=>({exists:()=>docs.has(ref),data:()=>structuredClone(docs.get(ref)),metadata:{hasPendingWrites:false}});
let serverReadCount=0;
let serverQuota=false;
const quotaError=()=>Object.assign(new Error('Free daily read units per project'),{code:'resource-exhausted'});
const listeners=new Map<(data:any)=>void,string>();
const firestore:any={
  collection:(_:unknown,...path:string[])=>path.join('/'),
  documentId:()=> '__name__',
  where:(_field:unknown,_operation:string,ids:string[])=>ids,
  query:(path:string,ids:string[])=>ids.map(id=>`${path}/${id}`),
  getDocsFromCache:async()=>({docs:[]}),
  getDocsFromServer:async(refs:string[])=>{
    serverReadCount++;
    return {docs:refs.filter(ref=>docs.has(ref)).map(ref=>({...snapshot(ref),id:ref.split('/').at(-1)}))};
  },
  doc:(_:unknown,...path:string[])=>path.join('/'),getDocFromCache:async()=>{throw Error('Cache miss');},getDocFromServer:async(ref:string)=>{serverReadCount++;if(serverQuota)throw quotaError();return snapshot(ref);},onSnapshot:(ref:any,callback:any)=>{listeners.set(callback,ref);return ()=>listeners.delete(callback);},runTransaction:async(_:unknown,callback:any)=>{
 for(let attempt=0;attempt<5;attempt++){
  // Firestore reads one consistent snapshot throughout each transaction attempt.
  const transactionDocs=structuredClone(docs),transactionVersions=new Map(versions);
  const reads=new Map<string,number>(),writes=new Map<string,any>();
  const tx={get:async(ref:string)=>{reads.set(ref,transactionVersions.get(ref)||0);await new Promise(r=>setTimeout(r,0));return {exists:()=>transactionDocs.has(ref),data:()=>structuredClone(transactionDocs.get(ref)),metadata:{hasPendingWrites:false}};},set:(ref:string,value:any)=>writes.set(ref,value)};
  const result=await callback(tx);
  if([...reads].some(([ref,version])=>(versions.get(ref)||0)!==version))continue;
  for(const [ref,value] of writes){docs.set(ref,structuredClone(value));versions.set(ref,(versions.get(ref)||0)+1);}
  return result;
 }
 throw Error('Transaction retry limit');
}};
function compile(path:string,imports:Record<string,any>){const source=fs.readFileSync(new URL(path,import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;const exports:any={};new Function('require','exports',compiled)((name:string)=>name in imports?imports[name]:assert.fail(`Unexpected import ${name}`),exports);return exports;}
const adapter=compile('./firestoreRecordAdapter.ts',{'firebase/firestore':firestore,'./workspaceRecordStore':protocol,'./syncRetryPolicy':{syncFailureKind}});
const service=compile('./cloudSync.ts',{'firebase/firestore':firestore,'../lib/firebase':{db:{}},'../utils/financeLedger':ledger,'../utils/configurableKits':{withoutReservations},'../config/workspace':workspaceConfig,'./workspaceRecordStore':protocol,'./firestoreRecordAdapter':adapter,'./syncRetryPolicy':{syncFailureKind}});
const local=structuredClone(cloud),base=service.createWorkspaceSyncBase(local);
const results=await Promise.allSettled(['a','b'].map(id=>service.executeFinanceInCloud('test',local,base,{type:'entry',entry:ledger.makeEntry('credit_use',250,{id:`use_${id}`,saleId:id,customerId:'c'})})));
assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
cloud=await service.fetchWorkspaceFromCloud('test');assert.equal(ledger.creditBalance(cloud.finance,'c'),5000);assert.equal(cloud.finance.entries.filter((e:any)=>e.kind==='credit_use').length,1);
assert.deepEqual(docs.get(legacy),local,'finance migration never modifies legacy source');
const merged=service.mergeWorkspaceData(base,{...local,finance:ledger.emptyFinance()},cloud);assert.equal(ledger.creditBalance(merged.finance,'c'),5000);
const device=structuredClone(cloud),remote=structuredClone(cloud);device.suppliers=[{id:'local_supplier',name:'Fornecedor local'}];remote.products.push({...remote.products[0],id:'chatgpt_recipe',name:'Receita da conexão'});
const combined=service.mergeWorkspaceData(service.createWorkspaceSyncBase(cloud),device,remote);assert(combined.products.some((p:any)=>p.id==='chatgpt_recipe'));assert(combined.suppliers.some((p:any)=>p.id==='local_supplier'));assert.deepEqual(combined.finance,remote.finance);
const configured=structuredClone(cloud);
configured.finance.accounts=[{id:'bank',name:'Conta LIARE'}];
configured.finance.cards=[{id:'card',name:'Cartão LIARE',closingDay:5,dueDay:12,paymentAccount:'bank'}];
const bankDevice=structuredClone(configured),bankRemote=structuredClone(configured);
bankDevice.finance.cards[0].name='Cartão novo nome';
bankRemote.finance.accounts.push({id:'another-bank',name:'Outra conta'});
const bankMerged=service.mergeWorkspaceData(service.createWorkspaceSyncBase(configured),bankDevice,bankRemote);
assert.equal(bankMerged.finance.cards[0].name,'Cartão novo nome');
assert.equal(bankMerged.finance.accounts.length,2,'Contas e cartões sobrevivem à mesclagem de alterações independentes');
// A queued edit merges unrelated changes, but never overwrites newer order history.
const editBase = structuredClone(cloud), editSyncBase = service.createWorkspaceSyncBase(editBase);
let offlineEdit = ledger.applyFinanceCommand(editBase, {type:'save_order',sale:{...editBase.sales[0],notes:'Entregar na portaria'}});
let remoteStock = structuredClone(editBase);
remoteStock.products[0].currentStock = 0;
remoteStock.suppliers.push({id:'new-supplier',name:'Outro fornecedor'});
const editedMerge = service.mergeWorkspaceData(editSyncBase, offlineEdit, remoteStock);
assert.equal(editedMerge.sales[0].notes,'Entregar na portaria');
assert.equal(editedMerge.sales[0].items[0].reservedQuantity,0,'Reserva acompanha estoque atual ao sincronizar');
assert(editedMerge.suppliers.some((s:any)=>s.id==='new-supplier'));
assert.deepEqual(editedMerge.finance.entries,editBase.finance.entries);
for (const change of ['delivery','cancellation','receipt','competing-edit']) {
  const newer=structuredClone(editBase), order=newer.sales[0];
  if(change==='delivery')order.deliveryHistory=[{id:'remote-delivery',date:'2026-10-23',kind:'delivery',items:[]}];
  if(change==='cancellation')order.commercialStatus='cancelled';
  if(change==='receipt')newer.finance.entries.push(ledger.makeEntry('receipt',10,{id:'remote-receipt',saleId:order.id,allocatedCents:1000}));
  if(change==='competing-edit')order.notes='Alteração em outro aparelho';
  const unchanged=structuredClone(newer);
  assert.throws(()=>service.mergeWorkspaceData(editSyncBase,offlineEdit,newer),service.OrderSyncConflictError,change);
  assert.deepEqual(newer,unchanged,'Conflito preserva a nuvem');
  assert.equal(offlineEdit.sales[0].notes,'Entregar na portaria','Conflito preserva a edição local');
}
// A price reduction releases the excess just once across retries and acknowledgements.
const paidBase=structuredClone(editBase);
paidBase.finance.entries=[ledger.makeEntry('receipt',100,{id:'paid-before-edit',saleId:paidBase.sales[0].id,customerId:'c',allocatedCents:10000})];
const priceEdit=ledger.applyFinanceCommand(paidBase,{type:'save_order',sale:{...paidBase.sales[0],totalRevenue:80}});
const priceBase=service.createWorkspaceSyncBase(paidBase);
const priceMerge=service.mergeWorkspaceData(priceBase,priceEdit,paidBase);
assert.equal(priceMerge.finance.entries.filter((e:any)=>e.kind==='credit_release').length,1);
assert.equal(ledger.creditBalance(priceMerge.finance,'c'),2000);
const afterAck=service.mergeWorkspaceData(priceBase,priceEdit,priceMerge);
assert.deepEqual(afterAck.finance.entries,priceMerge.finance.entries);
assert.equal(ledger.orderPaid(afterAck.sales[0],afterAck.finance),8000);
const competingPrice=ledger.applyFinanceCommand(paidBase,{type:'save_order',sale:{...paidBase.sales[0],totalRevenue:80}});
assert.throws(()=>service.mergeWorkspaceData(priceBase,priceEdit,competingPrice),service.OrderSyncConflictError,'Duas reduções iguais não duplicam crédito');
console.log('PASS edição pendente: reserva atualizada, alterações não relacionadas mescladas, crédito sem duplicação e conflito com entrega/cancelamento/recebimento/edição preservando as duas versões.');
await service.uploadWorkspaceToCloud('test',combined,'Web',cloud.revision);const uploaded=await service.fetchWorkspaceFromCloud('test');assert.equal(uploaded.products.length,2);assert.equal(uploaded.suppliers.length,1);
assert.equal((await service.fetchPreviousWorkspaceFromCloud('test')).products.length,1);
await assert.rejects(service.uploadWorkspaceToCloud('test',local,'Web',1),service.CloudSyncConflictError);
console.log('PASS fluxo SDK: migração + sincronização, conflito entre dispositivos, backup anterior, receita remota com fornecedor local e dois usos concorrentes de R$250 sobre crédito R$300 permitem só um.');
cloud=await service.executeFinanceInCloud('test',uploaded,service.createWorkspaceSyncBase(uploaded),{type:'save_account',account:{id:'bank-race',name:'Conta de teste'},date:'2026-01-01',openingBalanceCents:100000});
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'save_card',card:{id:'card-race',name:'Cartão de teste',closingDay:5,dueDay:12,paymentAccount:'bank-race'}});
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'bill',bill:{id:'card-bill-race',name:'Parcela de teste',category:'Materiais',amountCents:5000,dueDate:'2026-10-12',competenceDate:'2026-10-01',createdAt:'2026-10-01',cardId:'card-race'}});
const beforeInvoice=structuredClone(cloud),invoiceBase=service.createWorkspaceSyncBase(beforeInvoice);
const invoiceRace=await Promise.allSettled(['one','two'].map(id=>service.executeFinanceInCloud('test',beforeInvoice,invoiceBase,{type:'pay_card_invoice',id,cardId:'card-race',month:'2026-10',billIds:['card-bill-race'],amountCents:5000,account:'bank-race',date:'2026-10-12'})));
assert.equal(invoiceRace.filter(result=>result.status==='fulfilled').length,1,'Pagamento concorrente da fatura só é aceito uma vez');
cloud=await service.fetchWorkspaceFromCloud('test');
assert.equal(ledger.accountBalance(cloud.finance,'bank-race'),95000);
assert.equal(cloud.finance.cards[0].name,'Cartão de teste');
assert.equal(cloud.finance.entries.filter((entry:any)=>entry.billId==='card-bill-race').length,1);
console.log('PASS fatura concorrente: duas tentativas simultâneas quitam uma vez, preservando contas e cartões na nuvem.');
const automaticOrder=(id:string)=>({...sale(id),productId:'candle',productName:'Vela teste',totalRevenue:100,unitPrice:100,items:[{id:`auto_line_${id}`,productId:'candle',productName:'Vela teste',quantity:1,unitPrice:100,unitCost:70,totalCost:70}]});
cloud=await service.uploadWorkspaceToCloud('test',{...cloud,materials:autoMaterials.map(material=>material.id==='wax'?{...material,currentStock:70}:material),products:[...cloud.products,...autoProducts],sales:[...cloud.sales,automaticOrder('auto-a'),automaticOrder('auto-b')],productions:[]},'Teste de fabricação automática',cloud.revision);
const autoLocal=structuredClone(cloud),autoBase=service.createWorkspaceSyncBase(autoLocal);
const autoRace=await Promise.allSettled(['auto-a','auto-b'].map(id=>service.executeFinanceInCloud('test',autoLocal,autoBase,{type:'deliver',id:`delivery_${id}`,saleId:id,itemId:`auto_line_${id}`,quantity:1,date:'2026-10-23',kind:'delivery'})));
assert.equal(autoRace.filter(result=>result.status==='fulfilled').length,1,'Não fabricar duas vezes sobre o mesmo saldo de matéria-prima');
cloud=await service.fetchWorkspaceFromCloud('test');
assert.equal(cloud.materials.find((material:any)=>material.id==='wax').currentStock,34);
assert.equal(cloud.sales.filter((order:any)=>order.id.startsWith('auto-')&&order.deliveryHistory?.length).length,1);
console.log('PASS fabricação concorrente: entregas revalidam insumos na transação, somente uma usa o saldo disponível e falha não deixa baixa parcial.');
const customOrder = { ...sale('custom_delivery'), productId: 'custom_placeholder', productName: 'Personalizado',
  items: [{ id: 'custom_delivery_line', productId: 'custom_placeholder', productName: 'Personalizado',
    isCustom: true, quantity: 1, unitPrice: 250, unitCost: 0, totalCost: 0 }] };
cloud = await service.uploadWorkspaceToCloud('test', { ...cloud, sales: [...cloud.sales, customOrder] }, 'Teste de entrega personalizada', cloud.revision);
const customLocal = structuredClone(cloud), customBase = service.createWorkspaceSyncBase(customLocal);
const customMaterialsBefore = JSON.stringify(cloud.materials), customEntriesBefore = JSON.stringify(cloud.finance.entries);
const customRace = await Promise.allSettled(['one', 'two'].map(id => service.executeFinanceInCloud('test', customLocal, customBase,
  { type: 'deliver', id: `custom_delivery_${id}`, saleId: 'custom_delivery', itemId: 'custom_delivery_line', quantity: 1, date: '2026-10-25', kind: 'delivery' })));
assert.equal(customRace.filter(result => result.status === 'fulfilled').length, 1);
cloud = await service.fetchWorkspaceFromCloud('test');
const deliveredCustom = cloud.sales.find((order: any) => order.id === 'custom_delivery');
const customProduct = cloud.products.find((product: any) => product.id === deliveredCustom.items[0].customProductId);
assert(customProduct);
assert.equal(customProduct.currentStock, 0);
assert.equal(deliveredCustom.deliveryStatus, 'entregue');
assert.equal(deliveredCustom.deliveryHistory.length, 1);
assert.equal(cloud.products.filter((product: any) => product.sourceSaleId === 'custom_delivery').length, 1);
assert.deepEqual(cloud.stockMovements.filter((move: any) => move.targetId === customProduct.id).map((move: any) => move.quantity), [1, -1]);
assert.equal(JSON.stringify(cloud.materials), customMaterialsBefore);
assert.equal(JSON.stringify(cloud.finance.entries), customEntriesBefore);
console.log('PASS personalizado na nuvem simulada: receita interna, fabricação e entrega atômicas; concorrência não duplica produto nem entrega.');
const batchProduct = { ...DEFAULT_PRODUCTS[0], id: 'batch-product', currentStock: 6 };
const batchOrder = { ...sale('batch-order'), productId: batchProduct.id, items: [
  { id: 'batch-a', productId: batchProduct.id, productName: 'Vela A', quantity: 1, unitPrice: 50, unitCost: 10, totalCost: 10 },
  { id: 'batch-b', productId: batchProduct.id, productName: 'Vela B', quantity: 2, unitPrice: 50, unitCost: 10, totalCost: 20 },
] };
const failingOrder = { ...batchOrder, id: 'failing-batch', items: [batchOrder.items[0], { ...batchOrder.items[1], productId: 'missing-product' }] };
cloud = await service.uploadWorkspaceToCloud('test', { ...cloud, products: [...cloud.products, batchProduct], sales: [...cloud.sales, batchOrder, failingOrder] }, 'Teste de entrega conjunta', cloud.revision);
const batchLocal = structuredClone(cloud), batchBase = service.createWorkspaceSyncBase(batchLocal);
const batchCommands = ['one', 'two'].map(id => ({ type: 'deliver_items', id: `batch-${id}`, saleId: batchOrder.id, date: '2026-10-28', items: [{ itemId: 'batch-a', quantity: 1 }, { itemId: 'batch-b', quantity: 2 }] }));
const batchRace = await Promise.allSettled(batchCommands.map(command => service.executeFinanceInCloud('test', batchLocal, batchBase, command)));
assert.equal(batchRace.filter(result => result.status === 'fulfilled').length, 1);
cloud = await service.fetchWorkspaceFromCloud('test');
assert.equal(cloud.sales.find((order: any) => order.id === batchOrder.id).deliveryHistory.length, 2);
assert.equal(cloud.products.find((product: any) => product.id === batchProduct.id).currentStock, 3);
const batchWinner = batchCommands[batchRace.findIndex(result => result.status === 'fulfilled')];
const beforeRetry = JSON.stringify([...versions]);
await service.executeFinanceInCloud('test', cloud, service.createWorkspaceSyncBase(cloud), batchWinner);
assert.equal(JSON.stringify([...versions]), beforeRetry, 'Repetir a entrega de vários itens não gera nova escrita');
const beforeFailure = JSON.stringify([...docs]);
await assert.rejects(service.executeFinanceInCloud('test', cloud, service.createWorkspaceSyncBase(cloud), { ...batchWinner, id: 'failing-batch', saleId: failingOrder.id }));
assert.equal(JSON.stringify([...docs]), beforeFailure, 'Falha no segundo produto preserva todos os documentos da transação');
console.log('PASS entrega conjunta na nuvem simulada: concorrência conclui uma vez; repetição sem escrita; falha de um produto não registra os demais.');
const correctedBase = structuredClone(cloud), correctionBase = service.createWorkspaceSyncBase(correctedBase);
const toCorrect = correctedBase.sales.find((order: any) => order.id === batchOrder.id);
const correctedProposal = { ...toCorrect, quantity: 2, totalRevenue: 100, items: toCorrect.items.map((item: any) => ({ ...item, quantity: 1, totalCost: item.unitCost })) };
const quantityCommands = ['one', 'two'].map(id => ({ type: 'correct_order_quantity', id: `quantity-${id}`, date: '2026-10-29', sale: correctedProposal,
  restoreStock: true, expectedFingerprint: orderQuantityFingerprint(toCorrect) }));
const quantityRace = await Promise.allSettled(quantityCommands.map(command => service.executeFinanceInCloud('test', correctedBase, correctionBase, command)));
assert.equal(quantityRace.filter(result => result.status === 'fulfilled').length, 1);
cloud = await service.fetchWorkspaceFromCloud('test');
assert.equal(cloud.sales.find((order: any) => order.id === batchOrder.id).items[1].deliveredQuantity, 1);
assert.equal(cloud.sales.find((order: any) => order.id === batchOrder.id).quantityCorrections.length, 1);
assert.equal(cloud.products.find((product: any) => product.id === batchProduct.id).currentStock, 4);
const correctionWinner = quantityCommands[quantityRace.findIndex(result => result.status === 'fulfilled')];
const correctionVersions = JSON.stringify([...versions]);await service.executeFinanceInCloud('test', cloud, service.createWorkspaceSyncBase(cloud), correctionWinner);
assert.equal(JSON.stringify([...versions]), correctionVersions, 'Reenvio da correção não repõe o estoque duas vezes');
console.log('PASS correção concorrente: só uma edição corrige a entrega e repõe estoque; reenvio sem novas escritas; versão anterior arquivada.');
// Two devices editing the same purchase cannot both reapply a stock entry.
cloud=await service.uploadWorkspaceToCloud('test',{...cloud,materials:[...cloud.materials,{...autoMaterials[0],id:'purchase-race-material',name:'Material de teste',unit:'g',packageUnit:'g',packageQuantity:1,unitCost:2,currentStock:0}]},'Teste de compra',cloud.revision);
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'purchase',purchase:{id:'purchase-race',date:'2026-10-01',supplierName:'Fornecedor de teste',createdAt:'2026-10-01',shippingCost:0,totalAmount:20,items:[{id:'purchase-race-line',materialId:'purchase-race-material',materialName:'Material de teste',quantity:10,unit:'g',totalPrice:20,packagePrice:20}]},updateStock:true,paidNow:false,dueDate:'2026-11-01',account:'bank-race'});
const purchaseLocal=structuredClone(cloud),purchaseBase=service.createWorkspaceSyncBase(purchaseLocal),purchaseOriginal=purchaseLocal.purchases.find((purchase:any)=>purchase.id==='purchase-race');
const edits=[2,3].map(multiplier=>({type:'edit_purchase',purchase:{...purchaseOriginal,items:[{...purchaseOriginal.items[0],quantity:10*multiplier,totalPrice:20*multiplier}],totalAmount:20*multiplier},operationId:`purchase-edit-${multiplier}`,expectedFingerprint:purchaseFingerprint(purchaseOriginal),date:'2026-10-27',updateStock:true,paidNow:false,dueDate:'2026-11-01',account:'bank-race',installments:1}));
const purchaseRace=await Promise.allSettled(edits.map(command=>service.executeFinanceInCloud('test',purchaseLocal,purchaseBase,command)));
assert.equal(purchaseRace.filter(result=>result.status==='fulfilled').length,1);
cloud=await service.fetchWorkspaceFromCloud('test');
const editedPurchase=cloud.purchases.find((purchase:any)=>purchase.id==='purchase-race');
assert.equal(editedPurchase.edits.length,1);
assert.equal(cloud.materials.find((material:any)=>material.id==='purchase-race-material').currentStock,editedPurchase.items[0].baseQuantity);
const winner=edits[purchaseRace.findIndex(result=>result.status==='fulfilled')],purchaseAfter=JSON.stringify(cloud);
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),winner);
assert.equal(JSON.stringify(cloud),purchaseAfter,'Reenvio da edição não grava uma segunda entrada ou parcela.');
console.log('PASS edição de compra na nuvem simulada: conflito entre aparelhos, parcelas/estoque atômicos e reenvio sem duplicação.');
// Fee settings survive stale devices; automatic rates are checked inside the transaction.
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'save_receipt_fee',creditPercent:3.5,expectedPercent:null});
const feeDevice=structuredClone(cloud),feeBase=service.createWorkspaceSyncBase(feeDevice);
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'save_receipt_fee',creditPercent:4,expectedPercent:3.5});
assert.equal(service.mergeWorkspaceData(feeBase,feeDevice,cloud).finance.cardReceiptFee.creditPercent,4);
const olderFeeBase={...feeBase};delete olderFeeBase.cardReceiptFee;
assert.equal(service.mergeWorkspaceData(olderFeeBase,feeDevice,cloud).finance.cardReceiptFee.creditPercent,4,'An old sync checkpoint cannot restore a stale fee.');
const feeOrder={...sale('fee-order'),quantity:1,unitPrice:100,totalRevenue:100,items:[{id:'fee-line',productId:'p',productName:'Vela',quantity:1,unitPrice:100,unitCost:20,totalCost:20}]};
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'save_order',sale:feeOrder});
const feeBeforeFailure=JSON.stringify([...docs]);
await assert.rejects(service.executeFinanceInCloud('test',feeDevice,feeBase,{type:'entry',entry:ledger.makeEntry('receipt',100,{id:'fee-stale',saleId:'fee-order',method:'Cartão de crédito',feeCalculation:'automatic',feeRatePercent:3.5,date:'2026-11-02'})}),/taxa da maquininha foi atualizada/);
assert.equal(JSON.stringify([...docs]),feeBeforeFailure);
const feeCommand={type:'entry',entry:ledger.makeEntry('receipt',100,{id:'fee-retry',saleId:'fee-order',method:'Cartão de crédito',feeCalculation:'automatic',feeRatePercent:4,pendingSettlement:true,date:'2026-11-02'})};
const feeLocal=structuredClone(cloud),feeLocalBase=service.createWorkspaceSyncBase(feeLocal);
await Promise.all([service.executeFinanceInCloud('test',feeLocal,feeLocalBase,feeCommand),service.executeFinanceInCloud('test',feeLocal,feeLocalBase,feeCommand)]);
cloud=await service.fetchWorkspaceFromCloud('test');
assert.equal(cloud.finance.entries.filter((entry:any)=>entry.id==='fee-retry').length,1);
assert.equal(cloud.finance.entries.find((entry:any)=>entry.id==='fee-retry').feeCents,400);
assert.equal(ledger.orderBalance(cloud.sales.find((order:any)=>order.id==='fee-order'),cloud.finance),0);
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'save_receipt_fee',creditPercent:6,expectedPercent:4});
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'entry',entry:ledger.makeEntry('settlement',100,{id:'fee-deposit',referenceId:'fee-retry',date:'2026-11-03',account:'Principal'})});
const deposit=cloud.finance.entries.find((entry:any)=>entry.id==='fee-deposit');
assert.equal(deposit.feeCents,400);assert.equal(deposit.feeRatePercent,4);assert.equal(ledger.cashEffect(deposit,cloud.finance),9600);
const feeRetryVersions=JSON.stringify([...versions]);
await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),feeCommand);
assert.equal(JSON.stringify([...versions]),feeRetryVersions);
console.log('PASS taxas na nuvem simulada: configuração atual preservada entre aparelhos, taxa antiga recusada sem escrita, pagamento repetido uma vez e depósito com o desconto original.');
// Consignment settings, stock, reports and receipts share the same atomic record store.
cloud=await service.uploadWorkspaceToCloud('test',{...cloud,products:[...cloud.products,{...DEFAULT_PRODUCTS[0],id:'cloud-consigned-product',name:'Vela consignada de teste',currentStock:10,isIntermediate:false,isCustomRecipe:false,isPaused:false}]},'Teste de consignação',cloud.revision);
const point={id:'cloud-point',name:'Local fictício',contact:'',commissionPercent:20,notes:'',updatedAt:'2026-11-03'};
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'consignment_location',location:point,expected:null});
const consignedAtelierStock=cloud.products.find((product:any)=>product.id==='cloud-consigned-product').currentStock;
const consignedFinanceBefore=cloud.finance.entries.length;
const consignedSend={type:'consignment_send',id:'cloud-send',locationId:point.id,date:'2026-11-03',opening:false,items:[{productId:'cloud-consigned-product',quantity:5,unitPriceCents:2500}]};
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),consignedSend);
assert.equal(consignmentStock(cloud.stockMovements,point.id)[0].quantity,5);
assert.equal(cloud.finance.entries.length,consignedFinanceBefore);
const consignedLocal=structuredClone(cloud),consignedBase=service.createWorkspaceSyncBase(consignedLocal);
const consignedCheck={type:'consignment_check',id:'cloud-check',locationId:point.id,date:'2026-11-03',periodStart:'2026-11-03',expectedStock:consignmentStockFingerprint(cloud.stockMovements,point.id),expectedCommission:20,rows:[{productId:'cloud-consigned-product',sold:2,returned:0,lost:0}],note:''};
const consignedRace=await Promise.allSettled(['one','two'].map(id=>service.executeFinanceInCloud('test',consignedLocal,consignedBase,{...consignedCheck,id:`cloud-check-${id}`})));
assert.equal(consignedRace.filter(result=>result.status==='fulfilled').length,1,'Two devices cannot sell the same local pieces twice.');
cloud=await service.fetchWorkspaceFromCloud('test');
assert.equal(consignmentStock(cloud.stockMovements,point.id)[0].quantity,3);
assert.equal(cloud.products.find((product:any)=>product.id==='cloud-consigned-product').currentStock,consignedAtelierStock-5);
const consignedOrder=cloud.sales.find((order:any)=>order.consignmentLocationId===point.id);
assert.equal(consignedOrder.totalRevenue,50);assert.equal(consignedOrder.consignmentCommissionCents,1000);assert.equal(ledger.orderBalance(consignedOrder,cloud.finance),4000);
const consignedWritesBefore=JSON.stringify([...versions]);
await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{...consignedCheck,id:`cloud-check-${consignedRace[0].status==='fulfilled'?'one':'two'}`});
assert.equal(JSON.stringify([...versions]),consignedWritesBefore,'Retrying a conference changes no record.');
const paymentLocal=structuredClone(cloud),paymentBase=service.createWorkspaceSyncBase(paymentLocal);
const consignedPayment={type:'consignment_payment',id:'cloud-pay',locationId:point.id,date:'2026-11-03',amountCents:4000,method:'PIX',account:'Principal'};
const consignedPaymentRace=await Promise.allSettled(['one','two'].map(id=>service.executeFinanceInCloud('test',paymentLocal,paymentBase,{...consignedPayment,id:`cloud-pay-${id}`})));
assert.equal(consignedPaymentRace.filter(result=>result.status==='fulfilled').length,1,'The same receivable cannot be collected twice.');
cloud=await service.fetchWorkspaceFromCloud('test');assert.equal(ledger.orderBalance(cloud.sales.find((order:any)=>order.id===consignedOrder.id),cloud.finance),0);
assert.equal(cloud.finance.entries.filter((entry:any)=>entry.saleId===consignedOrder.id).length,1);
assert.equal(cloud.finance.entries.find((entry:any)=>entry.saleId===consignedOrder.id).amountCents,4000);
const locationDevice=structuredClone(cloud),locationBase=service.createWorkspaceSyncBase(locationDevice);
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{type:'consignment_location',location:{...point,commissionPercent:30,updatedAt:'new'},expected:consignmentFingerprint(point)});
assert.equal(service.mergeWorkspaceData(locationBase,locationDevice,cloud).finance.consignmentLocations.find((value:any)=>value.id===point.id).commissionPercent,30);
assert.equal(cloud.sales.find((order:any)=>order.id===consignedOrder.id).consignmentCommissionCents,1000);
console.log('PASS consignação na nuvem simulada: local, estoque/lotes, comissão, conferências e repasses atômicos; dois aparelhos não duplicam vendas nem recebimentos; reenvio não grava e a comissão histórica permanece.');
const withdrawalLocal=structuredClone(cloud),withdrawalBase=service.createWorkspaceSyncBase(withdrawalLocal);
const financialBeforeWithdrawal=JSON.stringify({finance:cloud.finance,sales:cloud.sales});
const cloudWithdrawal={type:'consignment_withdraw',id:'cloud-withdraw',locationId:point.id,date:'2026-11-03',expectedStock:consignmentStockFingerprint(cloud.stockMovements,point.id),items:[{productId:'cloud-consigned-product',quantity:2}],note:'Retirada fictícia'};
const withdrawalRace=await Promise.allSettled(['one','two'].map(id=>service.executeFinanceInCloud('test',withdrawalLocal,withdrawalBase,{...cloudWithdrawal,id:`cloud-withdraw-${id}`})));
assert.equal(withdrawalRace.filter(result=>result.status==='fulfilled').length,1,'Two devices cannot return the same pieces twice.');
cloud=await service.fetchWorkspaceFromCloud('test');
assert.equal(consignmentStock(cloud.stockMovements,point.id)[0].quantity,1);assert.equal(cloud.products.find((product:any)=>product.id==='cloud-consigned-product').currentStock,consignedAtelierStock-3);
assert.equal(JSON.stringify({finance:cloud.finance,sales:cloud.sales}),financialBeforeWithdrawal);
const withdrawalWrites=JSON.stringify([...versions]);
await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{...cloudWithdrawal,id:`cloud-withdraw-${withdrawalRace[0].status==='fulfilled'?'one':'two'}`});
assert.equal(JSON.stringify([...versions]),withdrawalWrites,'Retried withdrawal writes no records.');
await assert.rejects(service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),{...cloudWithdrawal,id:'stale-withdrawal'}),/estoque.*mudou/);
assert.equal(JSON.stringify([...versions]),withdrawalWrites,'Stale withdrawal writes no records.');
const lastWithdrawal={...cloudWithdrawal,id:'withdraw-last',expectedStock:consignmentStockFingerprint(cloud.stockMovements,point.id),items:[{productId:'cloud-consigned-product',quantity:1}]};
const lastWithdrawalLocal=structuredClone(cloud),lastWithdrawalBase=service.createWorkspaceSyncBase(cloud);
await Promise.all([service.executeFinanceInCloud('test',lastWithdrawalLocal,lastWithdrawalBase,lastWithdrawal),service.executeFinanceInCloud('test',lastWithdrawalLocal,lastWithdrawalBase,lastWithdrawal)]);
cloud=await service.fetchWorkspaceFromCloud('test');
assert.deepEqual(consignmentStock(cloud.stockMovements,point.id),[]);assert.equal(cloud.products.find((product:any)=>product.id==='cloud-consigned-product').currentStock,consignedAtelierStock-2);
assert.equal(cloud.stockMovements.filter((move:any)=>move.consignment?.operationId==='withdraw-last').length,2);assert.equal(JSON.stringify({finance:cloud.finance,sales:cloud.sales}),financialBeforeWithdrawal);
console.log('PASS retirada na nuvem simulada: transferência atômica, histórico persistido, financeiro preservado, estoque desatualizado recusado e concorrência/repetição sem duplicar devoluções.');
const adjustment={type:'consignment_adjust',id:'cloud-adjust',locationId:point.id,date:'2026-11-03',
  expectedStock:consignmentStockFingerprint(cloud.stockMovements,point.id),productId:'cloud-consigned-product',counted:3,note:'Contagem corrigida'};
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),adjustment);
assert.equal(consignmentStock(cloud.stockMovements,point.id)[0].quantity,3);
assert.equal(JSON.stringify({finance:cloud.finance,sales:cloud.sales}),financialBeforeWithdrawal);
const badCheck={...consignedCheck,id:'cloud-incorrect-check',expectedCommission:30,expectedStock:consignmentStockFingerprint(cloud.stockMovements,point.id),
  rows:[{productId:'cloud-consigned-product',sold:3,returned:0,lost:0}]};
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),badCheck);
const incorrect=cloud.sales.find((sale:any)=>sale.id==='consignment:cloud-incorrect-check');
const correction={type:'consignment_reclassify',id:'cloud-correction',locationId:point.id,date:'2026-11-03',
  expectedStock:consignmentStockFingerprint(cloud.stockMovements,point.id),saleId:incorrect.id,expectedSale:consignmentFingerprint(incorrect),
  items:[{itemId:incorrect.items[0].id,quantity:1}],destination:'loss'};
cloud=await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),correction);
assert.equal(cloud.sales.find((sale:any)=>sale.id===incorrect.id).quantity,2);
assert.equal(cloud.sales.find((sale:any)=>sale.id===incorrect.id).totalRevenue,50);
assert.equal(cloud.sales.find((sale:any)=>sale.id===consignedOrder.id).totalRevenue,consignedOrder.totalRevenue);
assert.equal(cloud.stockMovements.filter((move:any)=>move.consignment?.operationId==='cloud-correction').length,2);
assert.deepEqual(consignmentStock(cloud.stockMovements,point.id),[]);
const correctedWrites=JSON.stringify([...versions]);
await service.executeFinanceInCloud('test',cloud,service.createWorkspaceSyncBase(cloud),correction);
assert.equal(JSON.stringify([...versions]),correctedWrites);
console.log('PASS ajuste e correção de venda na nuvem simulada: saldo neutro na correção, histórico preservado e reenvio único.');

const before=serverReadCount;
const concurrent=await Promise.all([service.fetchWorkspaceFromCloud('test'),service.fetchWorkspaceFromCloud('test')]);
assert.equal(serverReadCount-before,2,'Buscas simultâneas compartilham a leitura do índice e da proteção antiga.');
assert.deepEqual(concurrent[0],concurrent[1]);
let delivered=0;
let finish!:()=>void;
const received=new Promise<void>(resolve=>{finish=resolve;});
const stop=service.subscribeToWorkspace('test',()=>{delivered++;finish();},(error:any)=>assert.fail(error));
const beforeSnapshots=serverReadCount;
for(const [listener,ref] of listeners)listener(snapshot(ref));
await new Promise(resolve=>setTimeout(resolve,20));
assert.equal(serverReadCount-beforeSnapshots,0,'Snapshots iniciais já conhecidos não baixam o índice e a base antiga novamente.');
assert.equal(delivered,0);
// A genuinely new head still causes a verified refresh, with rapid events grouped.
for(const listener of listeners.keys())listener({metadata:{hasPendingWrites:false}});
await received;
assert.equal(serverReadCount-beforeSnapshots,2,'Os dois snapshots iniciais geram uma única leitura da base.');
assert.equal(delivered,1);
stop();
assert.equal(listeners.size,0);
console.log('PASS consultas: leituras concorrentes e eventos iniciais agrupados sem listeners remanescentes.');
let quotaErrors=0, reportQuota!:()=>void;
const quotaObserved = new Promise<void>(resolve=>{reportQuota=resolve;});
serverQuota=true;
const stopQuota=service.subscribeToWorkspace('test',()=>assert.fail('Unexpected quota data'),(error:any)=>{
  assert.equal(error.code,'resource-exhausted');quotaErrors++;reportQuota();
});
for(const listener of listeners.keys())listener({metadata:{hasPendingWrites:false}});
await quotaObserved;
assert.equal(listeners.size,0,'Uma recusa real encerra só os listeners daquela tentativa.');
assert.equal(quotaErrors,1);
stopQuota();
serverQuota=false;
const beforeRetryRead=serverReadCount;
assert(await service.fetchWorkspaceFromCloud('test'));
assert(serverReadCount>beforeRetryRead,'O próximo acesso chega ao Firebase sem trava até o fim do dia.');
const stopReopened=service.subscribeToWorkspace('test',()=>{},()=>assert.fail('Unexpected quota error'));
assert.equal(listeners.size,2);
stopReopened();
console.log('PASS cota de leitura: as tentativas encerram sem repetição e a próxima abertura funciona quando o servidor libera.');

// A locally cancelled order is historical data, not a second save_order.
const cancelBase = await service.uploadWorkspaceToCloud('cancel-test', {
  ...editBase, userId:'cancel-test',
  finance:{...ledger.emptyFinance(),entries:[ledger.makeEntry('receipt',30,{
    id:'cancel-test-paid',saleId:'a',customerId:'c',allocatedCents:3000,
  })]},
}, 'Web');
const cancelSyncBase = service.createWorkspaceSyncBase(cancelBase);
const localCancel = ledger.applyFinanceCommand(cancelBase, {
  type:'cancel_order',id:'cancel-test-refund',saleId:'a',date:'2026-12-07',destination:'refund',
});
localCancel.settings = {...localCancel.settings,atelierName:'Alteração junto do cancelamento'};
const cancelMerged = service.mergeWorkspaceData(cancelSyncBase, localCancel, cancelBase);
const canceledOrder = cancelMerged.sales.find((s:any)=>s.id==='a');
assert.equal(canceledOrder.commercialStatus,'cancelled');
assert.equal(canceledOrder.cancelledAt,'2026-12-07');
assert.equal(canceledOrder.items[0].reservedQuantity ?? 0,0);
assert.equal(cancelMerged.settings.atelierName,'Alteração junto do cancelamento');
assert.equal(cancelMerged.finance.entries.filter((e:any)=>e.kind==='refund').length,1);
assert.throws(()=>ledger.applyFinanceCommand(cancelMerged,{type:'save_order',sale:canceledOrder}),/permanecem no histórico/);
await service.uploadWorkspaceToCloud('cancel-test',cancelMerged,'Web',cancelBase.revision);
const afterCancel = await service.fetchWorkspaceFromCloud('cancel-test');
assert.equal(afterCancel.sales.length,2,'Nenhum pedido foi apagado');
assert.equal(afterCancel.sales.find((s:any)=>s.id==='a').commercialStatus,'cancelled');
assert.equal(afterCancel.settings.atelierName,'Alteração junto do cancelamento');
assert.equal(afterCancel.finance.entries.filter((e:any)=>e.kind==='refund').length,1);
const cancelRetry = service.mergeWorkspaceData(cancelSyncBase,localCancel,afterCancel);
assert.deepEqual(cancelRetry.finance.entries,afterCancel.finance.entries,'Uma repetição não estorna duas vezes');
assert.equal(cancelRetry.sales.find((s:any)=>s.id==='a').commercialStatus,'cancelled');
// Normalizing a historic cancellation while saving unrelated data also must
// not try to edit the cancelled order or add financial movements.
const normalizedHistory = structuredClone(afterCancel);
normalizedHistory.sales.find((s:any)=>s.id==='a').notes = '';
normalizedHistory.todos = [{id:'local-after-cancel',title:'Alteração pendente'}];
const historyMerge = service.mergeWorkspaceData(service.createWorkspaceSyncBase(afterCancel),normalizedHistory,afterCancel);
assert.equal(historyMerge.todos[0].id,'local-after-cancel');
assert.equal(historyMerge.sales.find((s:any)=>s.id==='a').commercialStatus,'cancelled');
assert.deepEqual(historyMerge.finance.entries,afterCancel.finance.entries);
const concurrentReceipt=structuredClone(cancelBase);
concurrentReceipt.finance.entries.push(ledger.makeEntry('receipt',1,{id:'other-receipt',saleId:'a',customerId:'c',allocatedCents:100}));
assert.throws(()=>service.mergeWorkspaceData(cancelSyncBase,localCancel,concurrentReceipt),service.OrderSyncConflictError);
console.log('PASS cancelamento: histórico, estorno único, reservas, nova sincronização e conflito financeiro preservados.');
