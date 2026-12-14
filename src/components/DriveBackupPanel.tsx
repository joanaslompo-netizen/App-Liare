import React, {useEffect, useRef, useState} from 'react';
import type {WorkspaceData} from '../services/cloudSync';
import {createDriveBackupClient, fingerprint, isLinearHistory, requestDriveToken, warmDriveLogin, type BackupFile} from '../services/driveBackup';
import {workspaceStorage} from '../utils/workspaceStorage';

const HEAD = 'liare_drive_head_v1';
const CLIENT = 'liare_drive_client_v1';
const stamp=(s:string)=>new Date(s).toLocaleString('pt-BR');
export function DriveBackupPanel({workspace,restore,active}:{workspace:WorkspaceData;restore:(x:WorkspaceData)=>Promise<void>;active:boolean}) {
 const env=(import.meta as ImportMeta & {env?:Record<string,string|undefined>}).env;
 const [client,setClient]=useState(()=>env?.VITE_LIARE_DRIVE_CLIENT_ID||workspaceStorage.getItem(CLIENT)||'');
 const [files,setFiles]=useState<BackupFile[]>([]);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [last,setLast]=useState('');
 const locked=useRef(false);
 const current=useRef(workspace); current.current=workspace;
 useEffect(()=>{if(client)void warmDriveLogin().catch(()=>{});},[client]);
 const operate=async (action:'list'|'save'|'latest'|'selected',selected?:BackupFile)=>{
   if(locked.current)return;locked.current=true;setMessage('');setBusy(true);
   try{
     const drive=createDriveBackupClient(await requestDriveToken(client.trim()));
     const folder=await drive.folder(action==='save'); if(!folder){setFiles([]);setMessage('Ainda não há backup da LIARE nesta conta do Drive.');return;}
     const all=await drive.copies(folder.id);setFiles(all.slice(0,3));
     const lastId=workspaceStorage.getItem(HEAD);
     if(action==='list'){setMessage(all[0]?'Backup mais recente: '+stamp(all[0].createdTime):'Ainda não há backup nesta pasta.');return;}
     if(action==='save'){
       if(!all.length && !confirm('Criar o primeiro backup do Drive com os dados que estão neste aparelho agora? Confira que são os mais recentes.'))return;
       const result=await drive.save(folder.id,current.current,lastId);
       if(result.conflict){setMessage('O arquivo foi guardado, mas não consegui confirmar que ele é a versão atual. Não troque de aparelho até conferir as versões.');return;}
       await workspaceStorage.setItemDurably(HEAD,result.saved.id);
       setLast(stamp(result.saved.createdTime));
       setFiles([result.saved,...all].slice(0,3));
       setMessage('Backup salvo e conferido no Drive: '+stamp(result.saved.createdTime)+(result.retentionWarning?' O Drive manteve versões antigas adicionais.':''));
       return;
     }
     if(action==='latest' && !isLinearHistory(all))throw new Error('Há backups concorrentes. Abra Ver versões no Drive e confira a versão que você quer recuperar.');
     const file=action==='selected'?selected:all[0];
     if(!file || !all.some(f=>f.id===file.id)){setMessage('Nenhum backup selecionado foi encontrado.');return;}
     const data=await drive.read(file);
     const existing=current.current;
     const same=await fingerprint(data)===await fingerprint(existing);
     if(same && active){
       await workspaceStorage.setItemDurably(HEAD,file.id);setMessage('Este aparelho já tem a versão de '+stamp(file.createdTime)+'.');return;
     }
     if(!confirm('Importar o backup de '+stamp(file.createdTime)+'? Ele substitui os dados deste aparelho e pausa a sincronização Firebase aqui. Uma cópia local dos dados atuais será guardada antes.'))return;
     if(current.current!==existing && await fingerprint(current.current)!==await fingerprint(existing))throw new Error('Os dados deste aparelho mudaram enquanto o backup era lido. Importe novamente para conferir a versão.');
     await restore(data);
     await workspaceStorage.setItemDurably(HEAD,file.id);
     setLast(stamp(file.createdTime));
     setMessage('Backup de '+stamp(file.createdTime)+' importado neste aparelho.');
   }catch(e){setMessage(e instanceof Error?e.message:'Não foi possível concluir o backup.');}
   finally{locked.current=false;setBusy(false);}
 };
 const inp='rounded-lg border border-stone-300 bg-white p-2 text-xs';
 return <section aria-label="Backup no Google Drive" className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-4">
  <h4 className="font-bold text-stone-900">Backup no Google Drive</h4>
  <p>Antes de trocar de aparelho, exporte e aguarde a confirmação. No outro aparelho, importe o mais recente.</p>
  {!env?.VITE_LIARE_DRIVE_CLIENT_ID && <details open={!client}><summary>Configurar acesso do Google Drive</summary>
   <label className="mt-2 block">ID de cliente web do Google<input className={inp+' w-full'} value={client} onChange={e=>setClient(e.target.value)} onBlur={()=>workspaceStorage.setItem(CLIENT,client.trim())} placeholder="…apps.googleusercontent.com" /></label>
  </details>}
  <div className="flex flex-wrap gap-2">
   <button type="button" className={inp} disabled={busy||!client} onClick={()=>void operate('save')}>Exportar backup para o Drive</button>
   <button type="button" className={inp} disabled={busy||!client} onClick={()=>void operate('latest')}>Importar backup mais recente</button>
   <button type="button" className={inp} disabled={busy||!client} onClick={()=>void operate('list')}>Ver versões no Drive</button>
  </div>
  {!!files.length&&<ul className="space-y-1">{files.map((f,i)=><li key={f.id}><button type="button" disabled={busy} onClick={()=>void operate('selected',f)} className="underline">Importar {stamp(f.createdTime)}{i===0?' (atual)':''}</button></li>)}</ul>}
  {last&&<p>Última operação: {last}</p>}
  <p role="status" aria-live="polite">{busy?'Aguarde, consultando o Drive…':message}</p>
 </section>;
}
