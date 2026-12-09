import assert from 'node:assert/strict';
import { createRecordStore, canonicalJSON, digest, splitWorkspace, HEAD_ID, LEGACY_ID, PREVIOUS_HEAD_ID, decodeRecordHead, withoutRecordPhotos, type RecordAdapter } from './workspaceRecordStore';

class MemoryAdapter implements RecordAdapter {
  docs = new Map<string, any>();
  batches: any[][] = [];
  reads = 0;
  async get(id: string) { this.reads++; return this.docs.has(id) ? { data: structuredClone(this.docs.get(id)) } : null; }
  async transaction<T>(operation: any): Promise<T> {
    const writes: any[] = [];
    const result = await operation({ get: (id: string) => this.get(id), set: (write: any) => writes.push(structuredClone(write)) });
    for (const write of writes) { assert(!write.createOnly || !this.docs.has(write.id)); this.docs.set(write.id, write.data); }
    if (writes.length) this.batches.push(writes);
    return result;
  }
}
const uid = 'quota-audit';
const original: any = {
  userId: uid, version: 3, revision: 71, updatedAt: '2026-10-01', lastModifiedBy: 'Web',
  materials: Array.from({ length: 100 }, (_, i) => ({ id: `material_${i}`, currentStock: i, unitCost: .1 })),
  products: Array.from({ length: 65 }, (_, i) => ({ id: `product_${i}`, name: `Vela ${i}`, currentStock: 5, actualPrice: 86, imageUrl: 'data:image/jpeg;base64,' + 'a'.repeat(12000), notes: 'Preservar ç e 🌷', oldField: true })),
  sales: Array.from({ length: 117 }, (_, i) => ({ id: `order_${i}`, notes: 'histórico'.repeat(50), amountPaid: i })),
  productions: [], purchases: [], customers: [], suppliers: [], todos: [], stockMovements: [], projects: [],
  settings: { hourlyRate: 35 }, paymentMethods: ['PIX'], finance: { version: 1, entries: [], bills: [] }, futureField: { keep: [null, false, 1] },
};
const adapter = new MemoryAdapter();
adapter.docs.set(LEGACY_ID, structuredClone(original));
// Seed the published v4 layout, independently of the new writer.
const split = splitWorkspace(original);
const records = await Promise.all(split.values.map(async item => {
  const documentId = `r4_${(await digest([item.section, item.id])).slice(0, 32)}_71`;
  adapter.docs.set(documentId, { userId: uid, version: 4, storageSchema: 4, section: item.section, recordId: item.id, value: structuredClone(item.value) });
  return { section: item.section, id: item.id, documentId, digest: await digest(item.value) };
}));
const oldHead: any = { userId: uid, version: 4, storageSchema: 4, revision: 71, updatedAt: original.updatedAt, lastModifiedBy: 'Web', legacyDigest: await digest(original), header: split.header, sections: split.sections, records };
adapter.docs.set(HEAD_ID, oldHead);
const store = createRecordStore(adapter, uid);
assert.deepEqual((await store.read())!.data, original, 'Reader preserves all existing v4 data');
await store.mutate(data => data, 71);
assert.equal(adapter.batches.length, 0, 'Opening/no-op does not migrate or write');
await store.mutate(data => Object.fromEntries(Object.entries(data).reverse()), 71);
assert.equal(adapter.batches.length, 0, 'Different object-field order causes zero writes');

const changed = structuredClone(original);
changed.products[0].currentStock = 6;
delete changed.products[0].oldField;
const migrated = await store.mutate(() => changed, 71);
const writes = adapter.batches.at(-1)!;
const payload = writes.find(write => /^r5_/.test(write.id)).data;
assert.equal(payload.encoding, undefined);
assert.equal(payload.value.currentStock, 6);
assert(!canonicalJSON(writes).includes('data:image/'), 'The edit does not send any photo');
assert.deepEqual((await store.previous())!.data, original);
const afterEdit = (await store.read())!.data;
assert.equal(afterEdit.products[0].imageUrl, undefined);
assert.equal(afterEdit.products[1].imageUrl, original.products[1].imageUrl, 'An ordinary edit does not sweep other records');
assert.equal(adapter.docs.get(HEAD_ID).storageSchema, 5);
assert(!adapter.docs.get(HEAD_ID).records, 'The wire manifest uses compact rows');
assert.deepEqual(adapter.docs.get(LEGACY_ID), original, 'Original backup is untouched');

const optimized = await store.mutate(data => data, migrated.revision, 'Otimização de fichas', true);
assert.deepEqual((await store.read())!.data, withoutRecordPhotos(optimized));
assert.deepEqual(optimized.products, withoutRecordPhotos(changed.products));
assert.deepEqual((await store.previous())!.data, afterEdit, 'Old photos remain in the previous backup');
assert(!canonicalJSON(adapter.batches.at(-1)!).includes('data:image/'));
const batchCount=adapter.batches.length;
await store.mutate(data=>data,optimized.revision,'Otimização de fichas',true);
assert.equal(adapter.batches.length,batchCount,'A second maintenance pass has no writes');
const nested={fileUrl:'keep-me',sales:[{productImageUrl:'remove-me',items:[{id:'item',productImageUrl:'remove-me'}]}]};
assert.deepEqual(withoutRecordPhotos(nested),{fileUrl:'keep-me',sales:[{items:[{id:'item'}]}]});
assert.equal(nested.sales[0].productImageUrl,'remove-me','Cleaning never mutates the source');
console.log('PASS image cleanup: absent from active records, nested order lines cleaned, previous backups intact, maintenance idempotent.');

// Independently seed old schema-5 chains for two small records. Both must
// open as before, but only the business record actually edited is flattened.
const lazy = new MemoryAdapter();
const seedMaterialHistory = async (id: string, initialStock: number) => {
  const hash=(await digest(['materials',id])).slice(0,32);
  const value={id,name:'Cera de coco',currentStock:initialStock,notes:'Ficha sintética. '.repeat(45),oldField:true};
  let ref={section:'materials',id,documentId:`r5_${hash}_1`,digest:await digest(value),depth:0};
  const meta={userId:uid,version:5,storageSchema:5,section:'materials',recordId:id};
  lazy.docs.set(ref.documentId,{...meta,value:structuredClone(value)});
  for(let depth=1;depth<=4;depth++) {
    const base=ref;
    value.currentStock++;
    ref={...base,documentId:`r5_${hash}_${depth+1}`,digest:await digest(value),depth};
    lazy.docs.set(ref.documentId,{...meta,encoding:'delta',depth,baseDocumentId:base.documentId,baseDigest:base.digest,changes:{currentStock:value.currentStock},deletedFields:[]});
  }
  return {ref,value};
};
const wax=await seedMaterialHistory('wax',10), glass=await seedMaterialHistory('glass',20);
const lazyHeader={userId:uid,version:3,revision:5,updatedAt:'2026-12-08T00:00:00.000Z',lastModifiedBy:'Fixture'};
lazy.docs.set(HEAD_ID,{...lazyHeader,version:5,storageSchema:5,legacyDigest:await digest(null),header:lazyHeader,records:[wax.ref,glass.ref],sections:['materials']});
const lazyStore=createRecordStore(lazy,uid), otherDevice=createRecordStore(lazy,uid);
const before=(await lazyStore.read())!.data;
assert.deepEqual(before.materials,[wax.value,glass.value]);
assert.equal(lazy.reads,12,'Two index checks and five documents for each old record');
await lazyStore.mutate(data=>data,5);
assert.equal(lazy.batches.length,0,'An idle app does not migrate old chains');
const divergent=(await otherDevice.read())!.data;
const origRecords=new Map([...lazy.docs].filter(([id])=>/^r5_/.test(id)));
const after=await lazyStore.mutate(data=>{
  const {oldField,...wax}=data.materials[0];
  return {...data,materials:[{...wax,currentStock:37},data.materials[1]]};
},5,'Computador');
const firstWrite=lazy.batches.at(-1)!;
assert.equal(firstWrite.length,3,'One record and the two manifests; never resave the workspace');
const lazyHead=decodeRecordHead(lazy.docs.get(HEAD_ID),uid);
const flatRef=lazyHead.records.find(x=>x.id==='wax')!;
const fullRecord=lazy.docs.get(flatRef.documentId);
assert.equal(flatRef.depth??0,0);
assert.equal(fullRecord.encoding,undefined);
assert.equal(fullRecord.baseDocumentId,undefined);
assert.equal(fullRecord.value.currentStock,37);
assert(!Object.hasOwn(fullRecord.value,'oldField'));
assert.deepEqual(lazyHead.records.find(x=>x.id==='glass'),glass.ref,'Untouched records keep their original references');
for(const [id,doc] of origRecords)assert.deepEqual(lazy.docs.get(id),doc,'Original history remains intact');
lazy.reads=0;
assert.deepEqual((await lazyStore.read())!.data,after);
assert.equal(lazy.reads,8,'The edited record now takes one lookup instead of five');
assert.deepEqual((await lazyStore.previous())!.data,before,'Previous backup still restores the old chain exactly');
await assert.rejects(otherDevice.mutate(data=>data,divergent.revision),{name:'Error',message:/revisão da base mudou/});
const phone=await otherDevice.mutate(data=>({...data,materials:[data.materials[0],{...data.materials[1],currentStock:42}]}),after.revision,'Celular');
lazy.reads=0;
assert.deepEqual((await lazyStore.read())!.data,phone);
assert.equal(lazy.reads,4,'Both compact records now open directly plus the two checks');
assert.deepEqual(phone.materials.map((r:any)=>r.currentStock),[37,42],'A refreshed second device keeps both edits');
assert.deepEqual((await lazyStore.previous())!.data,after);
// The legacy writer already reset a chain once it reached depth four. This
// next edit verifies that the new writer does not immediately start it again.
// Test the maintenance path can also consolidate an untouched old chain.
const previousOriginal=new MemoryAdapter();
for(const [id,doc] of origRecords) previousOriginal.docs.set(id,doc);
previousOriginal.docs.set(HEAD_ID,{...lazyHeader,version:5,storageSchema:5,legacyDigest:await digest(null),header:lazyHeader,records:[wax.ref,glass.ref],sections:['materials']});
const idleStore=createRecordStore(previousOriginal,uid);
await idleStore.mutate(data=>data,5,'Otimização de fichas',true);
previousOriginal.reads=0;
assert.deepEqual((await idleStore.read())!.data.materials,before.materials);
assert.equal(previousOriginal.reads,4);
assert.deepEqual((await idleStore.previous())!.data,before);
const oldDeltaId=glass.ref.documentId;
const originalDelta=previousOriginal.docs.get(oldDeltaId);
previousOriginal.docs.set(oldDeltaId,{...originalDelta,baseDocumentId:oldDeltaId});
await assert.rejects(idleStore.previous(),/versões inválida/);
previousOriginal.docs.set(oldDeltaId,originalDelta);
const nextWax=await lazyStore.mutate(data=>({...data,materials:[{...data.materials[0],currentStock:38},data.materials[1]]}),phone.revision,'Computador');
const nextWaxRef=decodeRecordHead(lazy.docs.get(HEAD_ID),uid).records.find(x=>x.id==='wax')!;
assert.equal(nextWaxRef.depth??0,0,'An ordinary edit must not start another chain');
lazy.reads=0;
assert.deepEqual((await lazyStore.read())!.data,nextWax);
assert.equal(lazy.reads,4,'Repeated small edits still use only one lookup per material');
assert.deepEqual((await lazyStore.previous())!.data,phone);
console.log('PASS small-record snapshots: preserved old chains, one cold lookup even after repeated edits, and stale-device overwrite refused.');
