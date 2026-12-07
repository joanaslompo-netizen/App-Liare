import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { cloudQuotaGuard } from './cloudQuotaGuard';
import { createRecordStore, HEAD_ID, LEGACY_ID, planRecordWrite } from './workspaceRecordStore';

const disk = new Map<string, any>();
const server = new Map<string, any>();
const reads: string[] = [];
const serverBatches: string[][] = [];
const diskBatches: string[][] = [];
let transactionCalls = 0;
let activeImmutableReads = 0;
let peakImmutableReads = 0;
let transactionFailure: { code: string; message: string } | null = null;
const snapshot = (data: any) => ({ exists: () => data !== undefined, data: () => data });
const firestore = {
  doc: (_db: unknown, ...path: string[]) => path.at(-1)!,
  collection: (_db: unknown, ...path: string[]) => path,
  documentId: () => '__name__',
  where: (field: string, operation: string, ids: string[]) => {
    assert.equal(field,'__name__');assert.equal(operation,'in');
    assert(ids.length>1 && ids.length<=20);return ids;
  },
  query: (path: string[], ids: string[]) => {
    assert.deepEqual(path,['users','test','workspaces']);return ids;
  },
  getDocsFromCache: async (ids: string[]) => {
    diskBatches.push(ids);
    return {docs: ids.filter(id=>disk.has(id)).map(id=>({id,data:()=>disk.get(id)}))};
  },
  getDocsFromServer: async (ids: string[]) => {
    serverBatches.push(ids);
    throw new Error('Não execute consultas de coleção no servidor para carregar registros imutáveis.');
  },
  getDocFromCache: async (id: string) => {
    if (!disk.has(id)) throw Error('Cache miss');
    return snapshot(disk.get(id));
  },
  getDocFromServer: async (id: string) => {
    reads.push(id);
    if (/^r[45]_/.test(id)) {
      peakImmutableReads = Math.max(peakImmutableReads, ++activeImmutableReads);
      await new Promise(resolve => setTimeout(resolve, 1));
      activeImmutableReads--;
    } else await Promise.resolve();
    if (server.has(id)) disk.set(id, server.get(id));
    return snapshot(server.get(id));
  },
  runTransaction: async (_db: unknown, operation: any, options: any) => {
    assert.equal(options.maxAttempts, 1, 'O SDK não pode repetir cota automaticamente');
    transactionCalls++;
    if (transactionFailure) throw transactionFailure;
    return operation({
    get: async (id: string) => { reads.push(`transaction:${id}`); return snapshot(server.get(id)); },
    set: () => {},
    });
  },
};
const source = fs.readFileSync(new URL('./firestoreRecordAdapter.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exports: any = {};
new Function('require', 'exports', compiled)((name: string) => {
  if (name === './cloudQuotaGuard') return { cloudQuotaGuard };
  assert.equal(name, 'firebase/firestore'); return firestore;
}, exports);

const record = 'r4_' + 'a'.repeat(32) + '_1';
server.set(record, { value: { id: 'one', name: 'Vela' } });
let adapter = exports.firestoreRecordAdapter({}, 'test');
await Promise.all([adapter.get(record), adapter.get(record)]);
assert.deepEqual(reads, [record], 'Leituras simultâneas do mesmo registro compartilham a consulta.');
adapter = exports.firestoreRecordAdapter({}, 'test'); // A fresh visit, with no in-memory cache.
assert.equal((await adapter.get(record)).data.value.name, 'Vela');
assert.deepEqual(reads, [record], 'Uma nova visita usa o registro imutável persistido.');
for (const id of ['records_liare_connected_v1', 'liare_connected_v1']) {
  disk.set(id, { revision: 1 }); server.set(id, { revision: 2 });
  assert.equal((await adapter.get(id)).data.revision, 2, 'Índice e proteção da base antiga vêm do servidor.');
  await adapter.transaction(async (context: any) => assert.equal((await context.get(id)).data.revision, 2));
  assert(reads.includes(`transaction:${id}`));
}
const absent = 'r4_' + 'b'.repeat(32) + '_2';
assert.equal(await adapter.get(absent), null);
server.set(absent, { value: { id: 'new' } });
assert.equal((await adapter.get(absent)).data.value.id, 'new', 'Falha/ausência não envenena o cache.');
// Cold and warm mobile reloads of a real manifest, with 48 independent records.
// Verify data/digests via the real store rather than comparing just mock counts.
disk.clear();server.clear();reads.length=0;
const seed={materials:Array.from({length:48},(_,i)=>({id:`material_${i}`,quantity:i,name:`Insumo ${i}`}))};
const plan=await planRecordWrite('test',seed,null,null,null,'Teste');
for(const row of plan.writes)server.set(row.id,row.data);
assert(server.has(HEAD_ID));
const cold=await createRecordStore(exports.firestoreRecordAdapter({},'test'),'test').read();
assert.deepEqual(cold?.data.materials,seed.materials);
assert.deepEqual(reads.slice(0,2),[HEAD_ID,LEGACY_ID]);
assert.equal(serverBatches.length,0,'Não dispara consulta de coleção no servidor.');
assert.equal(new Set(reads.slice(2)).size,48,'Cada documento imutável necessário é lido uma vez.');
assert.equal(peakImmutableReads,4,'As mesmas 48 leituras respeitam o teto de quatro simultâneas.');
assert.equal(diskBatches.length,6);
reads.length=0;serverBatches.length=0;diskBatches.length=0;
const warm=await createRecordStore(exports.firestoreRecordAdapter({},'test'),'test').read();
assert.deepEqual(warm?.data,cold?.data);
assert.deepEqual(reads,[HEAD_ID,LEGACY_ID]);
assert.equal(serverBatches.length,0,'O cache local reaproveita os registros em uma nova abertura.');
assert.equal(diskBatches.length,6,'A leitura local também é agrupada.');
const ids = cold!.head!.records.map(ref=>ref.documentId);
disk.delete(ids[1]);disk.delete(ids[2]);serverBatches.length=0;reads.length=0;
const partial=await createRecordStore(exports.firestoreRecordAdapter({},'test'),'test').read();
assert.deepEqual(partial?.data,cold?.data);
assert.deepEqual(new Set(reads.slice(2)),new Set([ids[1],ids[2]]),'Só os documentos que faltam vão à rede.');
const cached= disk.get(ids[0]);
disk.set(ids[0],{...cached,value:{...cached.value,quantity:-999}});
await assert.rejects(createRecordStore(exports.firestoreRecordAdapter({},'test'),'test').read(),/ausente ou inválido/);
disk.set(ids[0],cached);
transactionFailure = { code: 'resource-exhausted', message: 'Free daily write units per project' };
const beforeQuota = transactionCalls;
await assert.rejects(adapter.transaction(async () => null));
await assert.rejects(adapter.transaction(async () => null));
assert.equal(transactionCalls - beforeQuota, 1, 'A cota provoca uma chamada; a nova tentativa é bloqueada antes de chegar ao SDK');
const limiter = exports.firestoreRecordAdapter({}, 'read-burst');
cloudQuotaGuard.reserveRead('read-burst', 5999);
const callsBeforeBurst = reads.length;
await limiter.get(HEAD_ID);
await assert.rejects(limiter.get(LEGACY_ID), /pausou a sincronização/);
await assert.rejects(limiter.get(LEGACY_ID), /pausou a sincronização/);
assert.equal(reads.length - callsBeforeBurst, 1, 'After budget exhaustion, no more requests reach the SDK.');
const many = exports.firestoreRecordAdapter({}, 'batch-burst');
cloudQuotaGuard.reserveRead('batch-burst', 6000);
const callsBeforeBatch = reads.length;
await Promise.all(Array.from({length: 8}, (_, i) =>
  assert.rejects(many.get(`r5_${String(i).padStart(32, '0')}_987`), /pausou a sincronização/)));
assert.equal(reads.length, callsBeforeBatch, 'Fila não envia nenhuma leitura se a cota já pausou.');
console.log('PASS sincronização: 48 registros via leitura pontual com teto de concorrência, zero downloads de registros com cache e proteção por checksum preservada. PASS cache: nova visita sem baixar registro conhecido, consulta simultânea única, índices e transações atualizados no servidor, cache ausente recuperável.');
