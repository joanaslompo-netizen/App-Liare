import assert from 'node:assert/strict';
import {jsonBackup,pickBackupInDirectory,saveBackupInDirectory,type BackupDirectory} from './localBackupFiles';
const source={materials:[{id:'1',name:'Peônia'}],sales:[]};
const first=jsonBackup(source,new Date('2026-12-14T19:20:05.123Z'),'sample01');
assert.equal(first.name,'LIARE_Backup_2026-12-14T19-20-05-123Z_sample01.json');
assert.deepEqual(JSON.parse(await first.text()),source);
const disk=new Map<string,Blob>();
const folder:BackupDirectory={
 name:'LIARE',queryPermission:async()=> 'granted',requestPermission:async()=> 'granted',
 getFileHandle:async(name)=>{
   let pending:Blob;
   return {createWritable:async()=>({write:async value=>{pending=value},close:async()=>{disk.set(name,pending)},abort:async()=>{}}),
    getFile:async()=>new File([disk.get(name)!],name)};
 }
};
await saveBackupInDirectory(folder,first);
const next=jsonBackup({...source,sales:[{n:1}]},new Date('2026-12-14T19:20:05.123Z'),'sample02');
await saveBackupInDirectory(folder,next);
assert.equal(disk.size,2);
assert.deepEqual(JSON.parse(await disk.get(first.name)!.text()),source);
const corrupt={...folder,getFileHandle:async(name:string)=>{const h=await folder.getFileHandle(name,{create:true});return {...h,getFile:async()=>new File(['{}'],name)};}};
await assert.rejects(()=>saveBackupInDirectory(corrupt,next),/conferência/);
console.log('PASS export JSON, preserved earlier backup, and verified write failure.');

const picked=await pickBackupInDirectory(async opts=>{
 assert.equal(opts.startIn,folder);
 assert.equal(opts.multiple,false);
 assert.deepEqual(opts.types[0].accept,{'application/json':['.json']});
 return [{getFile:async()=>first}];
},folder);
assert.equal(picked,first);
await assert.rejects(()=>pickBackupInDirectory(async()=>{throw new DOMException('cancel','AbortError');},folder),{name:'AbortError'});
console.log('PASS import starts in remembered export directory and respects cancellation.');
