export interface BackupDirectory {
  readonly name: string;
  queryPermission(descriptor:{mode:'readwrite'}):Promise<PermissionState>;
  requestPermission(descriptor:{mode:'readwrite'}):Promise<PermissionState>;
  getFileHandle(name:string,options:{create:true}):Promise<{
    createWritable(): Promise<{write(data:Blob):Promise<void>;close():Promise<void>;abort():Promise<void>}>;
    getFile(): Promise<File>;
  }>;
}
const settingsKey = 'liare:empresa:backup-directory-v1';
export const localFolderPicker=()=> (window as Window & {showDirectoryPicker?:(options:{id:string;mode:'readwrite'})=>Promise<BackupDirectory>}).showDirectoryPicker?.bind(window);
async function openDirectoryDB(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('liare:backup-preferences',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('settings');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}
export async function rememberedBackupDirectory(){
 const db=await openDirectoryDB();
 try{return await new Promise<BackupDirectory|null>((resolve,reject)=>{
  const q=db.transaction('settings','readonly').objectStore('settings').get(settingsKey);
  q.onsuccess=()=>resolve(q.result||null);q.onerror=()=>reject(q.error);
 });}finally{db.close();}
}
export async function rememberBackupDirectory(dir:BackupDirectory|null){
 const db=await openDirectoryDB();
 try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction('settings','readwrite');
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
  const store=tx.objectStore('settings');if(dir)store.put(dir,settingsKey);else store.delete(settingsKey);
 });}finally{db.close();}
}
export function jsonBackup(workspace:unknown,date=new Date(),suffix=crypto.randomUUID().slice(0,8)) {
 const timestamp=date.toISOString().replace(/[:.]/g,'-');
 return new File([JSON.stringify(workspace,null,2)+'\n'],`LIARE_Backup_${timestamp}_${suffix}.json`,{type:'application/json'});
}
export async function saveBackupInDirectory(dir:BackupDirectory,file:File){
 const handle=await dir.getFileHandle(file.name,{create:true});
 const writer=await handle.createWritable();
 try{await writer.write(file);await writer.close();}
 catch(error){try{await writer.abort();}catch{/* leave existing backups intact */}throw error;}
 const original=await file.text();
 if(await (await handle.getFile()).text()!==original)throw new Error('O arquivo gravado não passou na conferência.');
}
export function downloadBackupFile(file:File){
 const url=URL.createObjectURL(file);
 const link=document.createElement('a');
 link.href=url;link.download=file.name;document.body.appendChild(link);
 link.click();link.remove();
 // Safari can start reading the Blob after the click callback returns.
 setTimeout(()=>URL.revokeObjectURL(url),120_000);
}

export type BackupOpenPicker=(options:{startIn:BackupDirectory;multiple:false;types:Array<{description:string;accept:Record<string,string[]>}>})=>Promise<Array<{getFile():Promise<File>}>>;
export const localBackupOpenPicker=()=> (window as Window & {showOpenFilePicker?:BackupOpenPicker}).showOpenFilePicker?.bind(window);
export async function pickBackupInDirectory(picker:BackupOpenPicker,folder:BackupDirectory) {
  const [file]=await picker({startIn:folder,multiple:false,types:[{description:'Backup LIARE (JSON)',accept:{'application/json':['.json']}}]});
  return file ? await file.getFile() : null;
}
