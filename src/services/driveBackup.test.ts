import assert from 'node:assert/strict';
import {createDriveBackupClient, fingerprint, validWorkspace, type BackupFile} from './driveBackup';
const source=validWorkspace({materials:[],products:[],purchases:[],productions:[],sales:[],customers:[],paymentMethods:[],suppliers:[],todos:[],projects:[],stockMovements:[],settings:{},finance:{entries:[],bills:[]}});
assert.throws(()=>validWorkspace({...source,products:{}}),/products/);
assert.throws(()=>validWorkspace({...source,stockMovements:undefined}),/stockMovements/);
assert.equal(await fingerprint(source),await fingerprint({...source,revision:5}));
const files:BackupFile[]=[];
const contents=new Map<string,unknown>();
let next=0;
let badRead = false;
const folder={id:'folder',name:'LIARE · Backups',createdTime:'2026-12-14T10:00:00Z'};
let folderMade=false;
const ok=(x:unknown)=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
const transport:typeof fetch=async (input,init)=>{
 const url=new URL(String(input));
 assert.equal(new Headers(init?.headers).get('Authorization'),'Bearer test');
 const id=url.pathname.split('/').at(-1)!;
 if(url.searchParams.get('alt')==='media')return ok(badRead?{invalid:true}:contents.get(id));
 if(init?.method==='PATCH'){
  const i=files.findIndex(f=>f.id===id);const patch=JSON.parse(init.body as string);
  if(patch.trashed){files.splice(i,1);return ok({id});}
  files[i]={...files[i],...patch};return ok(files[i]);
 }
 if(url.pathname.startsWith('/upload/')){
  const [_,metadata,body]= (await (init!.body as Blob).text()).split('\r\n\r\n');
  const meta=JSON.parse(metadata.split('\r\n--')[0]);
  const data=JSON.parse(body.split('\r\n--')[0]);
  const item={...meta,id:'file'+ ++next,createdTime:new Date(Date.UTC(2026,11,14,10,0,next)).toISOString()};
  files.push(item);contents.set(item.id,data);return ok(item);
 }
 if(init?.method==='POST'){folderMade=true;return ok(folder);}
 return ok({files:url.searchParams.get('q')?.includes('application/vnd.google-apps.folder')?(folderMade?[folder]:[]):files.filter(f=>f.appProperties?.liare==='liare-backup-v1-copy')});
};
const client=createDriveBackupClient('test',transport);
assert.equal(await client.folder(),undefined);
assert.equal((await client.folder(true)).id,folder.id);
let head:string|null=null;
for(let i=1;i<=4;i++){
 const data={...source,settings:{...source.settings,lastOrderNumber:i}};
 const result=await client.save(folder.id,data,head);
 assert.equal(result.conflict,false);
 assert.deepEqual(await client.read(result.saved),data);
 head=result.saved.id;
}
assert.deepEqual((await client.copies(folder.id)).map(f=>f.id),['file4','file3','file2']);
await assert.rejects(()=>client.save(folder.id,source,'file3'),/mais recente/);
assert.equal(files.length,3);
badRead=true;
await assert.rejects(()=>client.save(folder.id,source,head),/backup|Backup/);
assert.equal(files.length,4);
assert.deepEqual((await client.copies(folder.id)).map(f=>f.id),['file4','file3','file2']);
console.log('Drive: round trip, stale device, retention, and invalid/unconfirmed upload covered.');
