import assert from 'node:assert/strict';
import {createRecordStore,HEAD_ID,PREVIOUS_HEAD_ID,ARCHIVE_ID,LEGACY_ID,canonicalJSON,digest,withoutRecordPhotos,decodeRecordHead,LegacyWorkspaceChangedError,WorkspaceRevisionError,type RecordAdapter} from './workspaceRecordStore';
import {syncFailureKind,retryDelay} from './syncRetryPolicy';
export class MemoryAdapter implements RecordAdapter {
 docs=new Map<string,any>(); batches:any[][]=[]; fail=false; generation=0;
 async get(id:string){return this.docs.has(id)?{data:structuredClone(this.docs.get(id))}:null;}
 async transaction<T>(operation:any):Promise<T>{
  const generation=this.generation,pending:any[]=[];const result=await operation({get:(id:string)=>this.get(id),set:(write:any)=>pending.push(structuredClone(write))});
  if(this.fail)throw Object.assign(new Error('Quota exceeded'),{code:'resource-exhausted'});
  if(generation!==this.generation)throw new Error('aborted');
  for(const write of pending)if(write.createOnly&&this.docs.has(write.id))throw new Error('already exists');
  for(const write of pending)this.docs.set(write.id,write.data);
  if(pending.length){this.batches.push(pending);this.generation++;}
  return result;
 }
}
export const fixture=()=>({userId:'owner',version:3,revision:71,updatedAt:'2026-10-20T00:00:00Z',lastModifiedBy:'Web',materials:Array.from({length:75},(_,i)=>({id:`mat_${i}`,name:`Material ${i}`,currentStock:i,unit:'g',unitCost:.1})),products:Array.from({length:35},(_,i)=>({id:`prod_${i}`,name:`Vela ${i}`,actualPrice:55,currentStock:i,imageUrl:'data:image/png;base64,'+'a'.repeat(10000),items:[{targetId:`mat_${i}`,quantity:45}]})),productions:[{id:'production',productId:'prod_1',quantity:2}],purchases:[],sales:[{id:'sale',customerId:'customer',totalRevenue:55}],customers:[{id:'customer',name:'Cliente'}],suppliers:[],todos:[{id:'todo',done:false}],stockMovements:[{id:'movement',quantity:3}],projects:[],paymentMethods:['Pix'],settings:{defaultHourlyRate:35,defaultFixedCostPercent:12},finance:{version:1,entries:[{id:'entry',amountCents:3500}],bills:[{id:'bill',amountCents:1000}],customFinanceField:'preservado'},unknownFutureField:{nested:['ç',null,true,3]}});
const a=new MemoryAdapter(),original=fixture();a.docs.set(LEGACY_ID,structuredClone(original));const store=createRecordStore(a,'owner');
assert.deepEqual((await store.read())!.data,original);assert.equal(a.batches.length,0,'read-only never migrates');
const migrated=await store.mutate(current=>current,71,'Migração');assert.equal(migrated.revision,72);
const loaded=(await store.read())!.data;
for(const key of Object.keys(original).filter(k=>!['revision','updatedAt','lastModifiedBy'].includes(k)))assert.deepEqual(loaded[key],withoutRecordPhotos(original[key]),`roundtrip ${key}`);
assert.deepEqual(a.docs.get(LEGACY_ID),original,'original remains untouched');assert.deepEqual(a.docs.get(ARCHIVE_ID),original,'archive exactly preserves legacy');
assert.deepEqual((await store.previous())!.data,original);
const changed=structuredClone(loaded);changed.products[4].actualPrice=60;
await store.mutate(()=>changed,72);const batch=a.batches.at(-1)!;
assert.equal(batch.filter(x=>/^r[45]_/.test(x.id)).length,1,'one changed product writes one record');
assert.equal(batch.length,3,'changed record plus current and previous small manifests');
assert(!batch.some(x=>[LEGACY_ID,ARCHIVE_ID].includes(x.id)));
assert.deepEqual((await store.previous())!.data,loaded);
const legacyBytes=Buffer.byteLength(JSON.stringify(original))*2,writeBytes=Buffer.byteLength(JSON.stringify(batch));
assert(writeBytes<legacyBytes*.25,`${writeBytes} should be <25% of ${legacyBytes}`);
const current=(await store.read())!.data,count=a.batches.length;
await store.mutate(()=>({...current,updatedAt:'different',revision:999}),current.revision);
assert.equal(a.batches.length,count,'identical data causes zero writes');
const reduced=structuredClone(current);reduced.materials.shift();reduced.finance.entries.push({id:'entry2',amountCents:500});
await store.mutate(()=>reduced,current.revision);
assert.equal((await store.read())!.data.materials.length,74);assert.equal((await store.previous())!.data.materials.length,75);
const beforeFailure=canonicalJSON([...a.docs]);a.fail=true;
await assert.rejects(store.mutate(c=>({...c,settings:{changed:true}}),(await store.read())!.data.revision),/Quota/);
assert.equal(canonicalJSON([...a.docs]),beforeFailure,'quota failure leaves no partial commit');a.fail=false;
await assert.rejects(store.mutate(c=>c,1),WorkspaceRevisionError);
const head=decodeRecordHead(a.docs.get(HEAD_ID),'owner'),missing=head.records[0].documentId,record=a.docs.get(missing);a.docs.delete(missing);
await assert.rejects(store.read(),/ausente/);a.docs.set(missing,record);
a.docs.set(LEGACY_ID,{...original,revision:72});await assert.rejects(store.read(),LegacyWorkspaceChangedError);assert(a.docs.get(HEAD_ID));assert(a.docs.get(ARCHIVE_ID));
a.docs.set(LEGACY_ID,original);
const duplicate=structuredClone((await store.read())!.data);duplicate.materials.push(duplicate.materials[0]);await assert.rejects(store.mutate(()=>duplicate,head.revision),/duplicado/);
const emptyAdapter=new MemoryAdapter(),empty=createRecordStore(emptyAdapter,'owner');assert.equal(await empty.read(),null);
await empty.mutate(()=>({userId:'owner',materials:[],products:[],settings:{},finance:{version:1,entries:[],bills:[]}}));assert.equal((await empty.read())!.data.revision,1);
const large=fixture();
large.materials=Array.from({length:620},(_,i)=>({id:`large_${i}`,name:`Material sintético ${i}`,currentStock:i,unit:'g',unitCost:.1}));
class InterruptedMigrationAdapter extends MemoryAdapter {
  interrupt=true;
  rewriteLegacy=false;
  override async transaction<T>(operation:any):Promise<T>{
    if(this.interrupt && this.batches.length===2)throw Object.assign(new Error('Quota exceeded'),{code:'resource-exhausted'});
    const result=await super.transaction<T>(operation);
    if(this.rewriteLegacy && this.batches.length===1){
      this.rewriteLegacy=false;
      this.docs.set(LEGACY_ID,{...large,materials:large.materials.slice(1)});
    }
    return result;
  }
}
const staged=new InterruptedMigrationAdapter();
staged.docs.set(LEGACY_ID,structuredClone(large));
const stagedStore=createRecordStore(staged,'owner');
const local=structuredClone(large);
local.materials[0].name='Alteração de teste';
await assert.rejects(stagedStore.mutate(()=>local,large.revision),/Quota/);
assert.equal(staged.batches.length,2);
assert(!staged.docs.has(HEAD_ID) && !staged.docs.has(ARCHIVE_ID));
assert.deepEqual((await stagedStore.read())!.data,large,'partial staging must not become visible');
const firstIds=new Set(staged.batches.flat().map(x=>x.id));
staged.interrupt=false;
await stagedStore.mutate(()=>local,large.revision);
assert.deepEqual(staged.batches.at(-1)!.map(x=>x.id),[ARCHIVE_ID,HEAD_ID]);
assert(staged.batches.slice(0,-1).every(group=>group.length<=64));
assert(!staged.batches.slice(2).flat().some(w=>firstIds.has(w.id)),'retry does not rewrite staged records');
assert.deepEqual((await stagedStore.read())!.data.materials,local.materials);
assert.deepEqual((await stagedStore.previous())!.data,large);
assert.deepEqual(staged.docs.get(LEGACY_ID),large);
const beforeBulk=(await stagedStore.read())!.data;
const currentManifest=canonicalJSON(staged.docs.get(HEAD_ID));
const oldArchive=canonicalJSON(staged.docs.get(ARCHIVE_ID));
const bulkEdit={...beforeBulk,materials:beforeBulk.materials.map((m:any)=>({...m,unitCost:m.unitCost+1}))};
const paused=new InterruptedMigrationAdapter();
paused.docs=new Map([...staged.docs].map(([k,v])=>[k,structuredClone(v)]));
const pausedStore=createRecordStore(paused,'owner');
await assert.rejects(pausedStore.mutate(()=>bulkEdit,beforeBulk.revision),/Quota/);
assert.equal(canonicalJSON(paused.docs.get(HEAD_ID)),currentManifest);
paused.interrupt=false;
await pausedStore.mutate(x=>({...x,materials:x.materials.map((m:any,i:number)=>i===0?bulkEdit.materials[0]:m)}),beforeBulk.revision);
assert.equal(paused.batches.at(-1)!.length,3,'a normal edit works after an interrupted bulk upload at the same revision');
const beforeBulkBatch=staged.batches.length;
const bulk=await stagedStore.mutate(()=>bulkEdit,beforeBulk.revision);
const bulkBatches=staged.batches.slice(beforeBulkBatch);
assert.equal(bulkBatches.slice(0,-1).flat().length,620,'only changed records are staged for an already converted backup');
assert(bulkBatches.slice(0,-1).every(batch=>batch.length<=64 && batch.every(w=>/^r5_/.test(w.id))));
assert.deepEqual(bulkBatches.at(-1)!.map(w=>w.id),[PREVIOUS_HEAD_ID,HEAD_ID]);
assert.equal(canonicalJSON(staged.docs.get(PREVIOUS_HEAD_ID)),currentManifest);
assert.equal(canonicalJSON(staged.docs.get(ARCHIVE_ID)),oldArchive);
assert.deepEqual((await stagedStore.read())!.data.materials,bulkEdit.materials);
assert.deepEqual((await stagedStore.previous())!.data,beforeBulk);
await stagedStore.mutate(x=>({...x,materials:x.materials.map((m:any,i:number)=>i===0?{...m,unitCost:9}:m)}),bulk.revision);
assert.equal(staged.batches.at(-1)!.length,3,'ordinary edits still write just one record plus two indexes');

class ConcurrentEditAdapter extends MemoryAdapter {
  concurrentEdit?:()=>Promise<unknown>;
  override async transaction<T>(operation:any):Promise<T>{
    const initialCount=this.batches.length;
    const result=await super.transaction<T>(operation);
    const batch=this.batches.at(-1);
    if(this.concurrentEdit && this.batches.length>initialCount && batch?.every(w=>/^r5_/.test(w.id))){
      const edit=this.concurrentEdit;
      this.concurrentEdit=undefined;
      await edit();
    }
    return result;
  }
}
const competing=new ConcurrentEditAdapter();
competing.docs=new Map([...staged.docs].map(([k,v])=>[k,structuredClone(v)]));
const competingStore=createRecordStore(competing,'owner');
const source=(await competingStore.read())!.data;
competing.concurrentEdit=()=>competingStore.mutate(x=>({...x,settings:{...x.settings,concurrent:true}}),source.revision);
await assert.rejects(competingStore.mutate(x=>({...x,materials:bulkEdit.materials.map(m=>({...m,unitCost:7}))}),source.revision),WorkspaceRevisionError);
const winner=(await competingStore.read())!.data;
assert.equal(winner.settings.concurrent,true);
assert.deepEqual(winner.materials,source.materials,'partial staged records never replace a concurrent commit');
const superseded=new InterruptedMigrationAdapter();
superseded.interrupt=false;
superseded.rewriteLegacy=true;
superseded.docs.set(LEGACY_ID,structuredClone(large));
await assert.rejects(createRecordStore(superseded,'owner').mutate(()=>local,large.revision),LegacyWorkspaceChangedError);
assert(!superseded.docs.has(HEAD_ID) && !superseded.docs.has(ARCHIVE_ID),'concurrent legacy changes cancel activation');
assert.equal(syncFailureKind({code:'resource-exhausted'}),'quota');assert.equal(syncFailureKind(new LegacyWorkspaceChangedError()),'blocked');assert.equal(syncFailureKind({code:'unavailable'}),'transient');assert.equal(syncFailureKind(new Error('Identificador duplicado')),'blocked');assert.deepEqual([1,2,3,4,5,6,7].map(retryDelay),[10000,20000,40000,80000,160000,300000,null]);
console.log(`PASS armazenamento: migração fiel, original e arquivo preservados, 1 edição = 1 registro, exclusões e histórico, no-op sem escrita, falha atômica, revisão, corrupção e aba antiga bloqueadas. Bytes na edição: ${writeBytes}/${legacyBytes} (${(100*writeBytes/legacyBytes).toFixed(1)}%).`);

// Bulk photo cleanup stages only new records; interruption must not change
// the live manifest or delete photos from the prior backup.
const photoAdapter=new InterruptedMigrationAdapter();
const photoWorkspace={...fixture(),products:Array.from({length:460},(_,i)=>({id:'photo_'+i,name:'Peça '+i,imageUrl:'data:image/png;base64,synthetic',currentStock:i}))};
const photoRows=await Promise.all(photoWorkspace.products.map(async value=>{
  const id='r4_'+(await digest(['products',value.id])).slice(0,32)+'_71';
  photoAdapter.docs.set(id,{userId:'owner',version:4,storageSchema:4,section:'products',recordId:value.id,value});
  return {section:'products',id:value.id,documentId:id,digest:await digest(value)};
}));
const photosOnly={userId:'owner',version:4,storageSchema:4,revision:71,updatedAt:photoWorkspace.updatedAt,lastModifiedBy:'Web',
  sections:['products'],records:photoRows,legacyDigest:await digest(null),
  header:{userId:'owner',version:3,revision:71,updatedAt:photoWorkspace.updatedAt,lastModifiedBy:'Web'}};
photoAdapter.docs.set(HEAD_ID,photosOnly);
const photoStore=createRecordStore(photoAdapter,'owner');
const beforePhotos=(await photoStore.read())!.data;
await assert.rejects(photoStore.mutate(data=>data,71,'Otimização de fichas',true),/Quota/);
assert.deepEqual((await photoStore.read())!.data,beforePhotos);
assert(!photoAdapter.docs.has(PREVIOUS_HEAD_ID));
photoAdapter.interrupt=false;
await photoStore.mutate(data=>data,71,'Otimização de fichas',true);
assert.deepEqual((await photoStore.read())!.data.products,withoutRecordPhotos(beforePhotos.products));
assert.deepEqual((await photoStore.previous())!.data,beforePhotos);
assert.equal(decodeRecordHead(photoAdapter.docs.get(HEAD_ID),'owner').records.length,460);
assert(photoAdapter.batches.slice(0,-1).every(batch=>batch.length<=64));
console.log('PASS bulk image cleanup: interruption preserves the active backup; retry publishes photos-free records and keeps the previous backup.');
