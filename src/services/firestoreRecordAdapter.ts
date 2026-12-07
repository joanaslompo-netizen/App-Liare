import {
  collection, doc, documentId, getDocFromCache, getDocFromServer,
  getDocsFromCache, query, runTransaction, where,
  type Firestore, type Transaction,
} from 'firebase/firestore';
import {type RecordAdapter,type StoreWrite} from './workspaceRecordStore';
import { cloudQuotaGuard } from './cloudQuotaGuard';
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
  // Bound simultaneous server reads across overlapping record batches. Cache
  // probing still happens in batches and consumes no network quota.
  const waitingForServer: Array<() => void> = [];
  const MAX_SERVER_READS = 4;
  let activeServerReads = 0;
  const serverPointRead = async (id: string) => {
    if (activeServerReads < MAX_SERVER_READS) activeServerReads++;
    else await new Promise<void>(resolve => waitingForServer.push(resolve));
    try {
      return await fromServer(1, () => getDocFromServer(ref(id)));
    } finally {
      const next = waitingForServer.shift();
      if (next) next();
      else activeServerReads--;
    }
  };
  const remember=(id:string,data:any)=>{
    if(!cache.has(id) && cache.size>=2000) {
      const oldest=cache.keys().next();
      if(!oldest.done)cache.delete(oldest.value);
    }
    cache.set(id,data);
  };
  const byId=(ids:string[])=>query(records(),where(documentId(),'in',ids));
  const fromServer=async(units:number,operation:()=>Promise<any>)=>{
    cloudQuotaGuard.reserveRead(uid,units);
    try{return await operation();}catch(error){cloudQuotaGuard.record(uid,error,'read');throw error;}
  };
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
      // Use exact document lookups on the server instead of running a query
      // on the historical-record collection. This is the pre-Dec-4 read path;
      // it avoids introducing server-side index scans on a cold cache.
      await Promise.all(missing.map(async id => {
        const snap = await serverPointRead(id);
        if(snap.exists())found.set(id,snap.data());
      }));
      for(const [id,request] of entries){
        if(!found.has(id)){ request.resolve(null); continue; }
        const data=found.get(id);remember(id,data);request.resolve({data});
      }
    }catch(error){
      for(const [,request] of entries)request.reject(error);
    }
  };
  const flush=()=>{
    scheduled=false;
    const batch=[...queued];queued.clear();
    // Stay below the local cache query disjunction limit, even if callers
    // arrive together (current, recovery, or immutable delta parents).
    for(let offset=0;offset<batch.length;offset+=20)void readBatch(batch.slice(offset,offset+20));
  };
  const get=async(id:string,transaction?:Transaction):Promise<Entry>=>{
    if(immutable(id) && cache.has(id))return {data:cache.get(id)};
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
    const snap=await fromServer(1,()=>transaction?transaction.get(ref(id)):getDocFromServer(ref(id)));
    if(!snap.exists())return null;
    const data=snap.data();if(immutable(id))remember(id,data);
    return {data};
  };
  return {get:id=>get(id),transaction:async operation=>{
    cloudQuotaGuard.assertAllowed(uid,'read');cloudQuotaGuard.assertAllowed(uid,'write');
    for(let attempt=0;;attempt++) {
    let committedWrites:StoreWrite[]=[];
    try{const result=await runTransaction(db,async transaction=>{
    const writes:StoreWrite[]=[];
    const result=await operation({get:id=>get(id,transaction),set:write=>writes.push(write)});
    for(const write of writes)transaction.set(ref(write.id),write.data);
    committedWrites=writes;
    return result;
    }, { maxAttempts: 1 });
    for(const write of committedWrites)if(immutable(write.id))remember(write.id,write.data);
    return result;
    }catch(error){
      cloudQuotaGuard.record(uid,error,'write');
      // The SDK retries RESOURCE_EXHAUSTED by default. Retry only a genuine
      // transaction race here; a daily quota failure gets exactly one attempt.
      if((error as {code?:string})?.code==='aborted' && attempt<2)continue;
      throw error;
    }
    }
  }};
}
