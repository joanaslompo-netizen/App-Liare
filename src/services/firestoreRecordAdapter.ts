import {
  collection, doc, documentId, getDocFromCache, getDocFromServer,
  getDocsFromCache, getDocsFromServer, query, runTransaction, where,
  type Firestore, type Transaction,
} from 'firebase/firestore';
import {type RecordAdapter,type StoreWrite} from './workspaceRecordStore';
import { syncFailureKind } from './syncRetryPolicy';
/** Immutable record contents may be cached; manifests and the legacy guard never are. */
export function firestoreRecordAdapter(db:Firestore,uid:string):RecordAdapter {
  const cache=new Map<string,any>();
  const pending=new Map<string,Promise<any>>();
  const records=()=>collection(db,'users',uid,'workspaces');
  const ref=(id:string)=>doc(db,'users',uid,'workspaces',id);
  const immutable=(id:string)=>/^r[45]_/.test(id);
  type Entry = { data: any } | null;
  type Request = { resolve: (value: Entry) => void; reject: (error: unknown) => void };
  const queued=new Map<string,Request>();
  let scheduled=false;
  const remember=(id:string,data:any)=>{
    if(!cache.has(id) && cache.size>=2000) {
      const oldest=cache.keys().next();
      if(!oldest.done)cache.delete(oldest.value);
    }
    cache.set(id,data);
  };
  const byId=(ids:string[])=>query(records(),where(documentId(),'in',ids));
  const readBatch=async(entries:[string,Request][])=>{
    const ids=entries.map(([id])=>id), found=new Map<string,any>();
    try {
      // Only immutable, manifest-addressed records enter this queue. One
      // local query is cheaper than opening a separate cache read for each.
      try {
        if(ids.length===1){
          const snap=await getDocFromCache(ref(ids[0]));
          if(snap.exists()&&!snap.metadata?.hasPendingWrites)found.set(ids[0],snap.data());
        }else{
          const snap=await getDocsFromCache(byId(ids));
          for(const item of snap.docs)if(!item.metadata?.hasPendingWrites)found.set(item.id,item.data());
        }
      } catch { /* cache unavailable; use the authoritative server */ }
      const missing=ids.filter(id=>!found.has(id));
      if(missing.length===1){
        const snap=await getDocFromServer(ref(missing[0]));
        if(snap.exists())found.set(missing[0],snap.data());
      }else if(missing.length>1){
        const snap=await getDocsFromServer(byId(missing));
        for(const item of snap.docs)found.set(item.id,item.data());
      }
      for(const [id,request] of entries){
        if(!found.has(id)){ request.resolve(null); continue; }
        const data=found.get(id);remember(id,data);request.resolve({data});
      }
    }catch(error){
      for(const [,request] of entries)request.reject(error);
      return error;
    }
  };
  const flush=async()=>{
    const batch=[...queued];queued.clear();
    // Stay below the Firestore disjunction limit even if multiple callers
    // arrive together (current, recovery, or immutable delta parents).
    try {
      for(let offset=0;offset<batch.length;offset+=20) {
        const error=await readBatch(batch.slice(offset,offset+20));
        if(error && syncFailureKind(error)==='quota') {
          for(const [,request] of batch.slice(offset+20))request.reject(error);
          for(const request of queued.values())request.reject(error);
          queued.clear();
          break;
        }
      }
    } finally {
      scheduled=false;
      if(queued.size) { scheduled=true;setTimeout(flush,8); }
    }
  };
  const get=async(id:string,transaction?:Transaction,knownImmutable=cache):Promise<Entry>=>{
    if(immutable(id) && knownImmutable.has(id))return {data:knownImmutable.get(id)};
    if(!transaction && immutable(id)){
      const existing=pending.get(id);
      if(existing)return existing;
      const read=new Promise<Entry>((resolve,reject)=>{
        queued.set(id,{resolve,reject});
        // Give SHA-256 checks across concurrent records time to reach the next batch.
        if(!scheduled){scheduled=true;setTimeout(flush,8);}
      });
      pending.set(id,read);
      try{return await read;}finally{pending.delete(id);}
    }
    // Heads and the legacy guard always read directly from the server.
    // Transactions keep their existing revision and ordered read semantics.
    const snap=await (transaction?transaction.get(ref(id)):getDocFromServer(ref(id)));
    if(!snap.exists())return null;
    const data=snap.data();if(immutable(id))remember(id,data);
    return {data};
  };
  return {get:id=>get(id),transaction:async operation=>{
    for(let attempt=0;;attempt++) {
    let committedWrites:StoreWrite[]=[];
    try{const result=await runTransaction(db,async transaction=>{
    const writes:StoreWrite[]=[];
    // A concurrent commit may warm the shared cache after this transaction
    // has read its head. Keep these lookups consistent with the attempt.
    const knownImmutable=new Map(cache);
    const result=await operation({get:id=>get(id,transaction,knownImmutable),set:write=>writes.push(write)});
    for(const write of writes)transaction.set(ref(write.id),write.data);
    committedWrites=writes;
    return result;
    }, { maxAttempts: 1 });
    for(const write of committedWrites)if(immutable(write.id))remember(write.id,write.data);
    return result;
    }catch(error){
      // The SDK retries RESOURCE_EXHAUSTED by default. Retry only a genuine
      // transaction race here; a daily quota failure gets exactly one attempt.
      if((error as {code?:string})?.code==='aborted' && attempt<2)continue;
      throw error;
    }
    }
  }};
}
