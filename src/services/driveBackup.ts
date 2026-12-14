import type { WorkspaceData } from './cloudSync';

export const BACKUP_MARK = 'liare-backup-v1';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const folderType = 'application/vnd.google-apps.folder';
const endpoint = 'https://www.googleapis.com/drive/v3/files';
const upload = 'https://www.googleapis.com/upload/drive/v3/files';
const fields = 'id,name,createdTime,mimeType,size,appProperties,trashed';
const fieldsList = 'nextPageToken,files(' + fields + ')';
const required = ['materials','products','purchases','productions','sales','customers','paymentMethods','suppliers','todos','projects','stockMovements'] as const;
export type BackupFile = {id:string;name:string;createdTime:string;mimeType?:string;size?:string;appProperties?:Record<string,string>};
type TokenReply = {access_token?: string; expires_in?: number | string; scope?:string; error?:string};
type GoogleOAuth = {initTokenClient:(options:{client_id:string;scope:string;callback:(x:TokenReply)=>void;error_callback:(x:{type?:string})=>void;include_granted_scopes:boolean})=>{requestAccessToken:(x:{prompt:string})=>void}};
let loading: Promise<GoogleOAuth>|undefined;
let session: {clientId:string;token:string;expiry:number}|undefined;

export function validWorkspace(raw: unknown): WorkspaceData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Este arquivo não é um backup da LIARE.');
  const b = raw as Record<string,unknown>;
  for (const k of required) if (!Array.isArray(b[k])) throw new Error('Backup incompleto: falta '+k+'.');
  if (!b.settings || typeof b.settings !== 'object' || Array.isArray(b.settings) || !b.finance || typeof b.finance !== 'object' ||
      !Array.isArray((b.finance as Record<string,unknown>).entries) || !Array.isArray((b.finance as Record<string,unknown>).bills))
    throw new Error('Backup incompleto: faltam configurações ou financeiro.');
  for (const k of ['materials','products','purchases','productions','sales','customers','projects','stockMovements'] as const) {
    const rows=b[k] as unknown[];
    if (rows.some(row=>!row || typeof row!=='object' || typeof (row as {id?:unknown}).id!=='string'))
      throw new Error('Há registros inválidos em '+k+'.');
  }
  return b as unknown as WorkspaceData;
}
export async function fingerprint(b: WorkspaceData) {
  const canonical=(v:unknown): unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([,x])=>x!==undefined).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,canonical(x)])):v;
  const {version,revision,updatedAt,lastModifiedBy,...data}=b;
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical(data))));
  return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
const gsi=()=> (window as Window&{google?:{accounts?:{oauth2?:GoogleOAuth}}}).google?.accounts?.oauth2;
export function warmDriveLogin() {
  if(gsi()) return Promise.resolve(gsi()!);
  if(!loading) {
    loading=new Promise<GoogleOAuth>((resolve,reject)=>{
      const s=document.createElement('script');
      s.async=true;s.src='https://accounts.google.com/gsi/client';
      s.onload=()=>gsi()?resolve(gsi()!):reject(new Error('O login do Google não carregou.'));
      s.onerror=()=>{s.remove();reject(new Error('Não foi possível carregar o login do Google.'));};
      document.head.appendChild(s);
    }).catch(e=>{loading=undefined;throw e;});
  }
  return loading;
}
export function requestDriveToken(clientId:string, switchAccount=false):Promise<string> {
  if(!switchAccount && session?.clientId===clientId && session.expiry>Date.now()+30_000) return Promise.resolve(session.token);
  if(!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) return Promise.reject(new Error('O ID de acesso do Google Drive ainda não foi configurado.'));
  const oauth = gsi();
  if(!oauth){void warmDriveLogin().catch(()=>{});return Promise.reject(new Error('O login do Google ainda está carregando. Toque no botão novamente.'));}
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('O Google não concluiu a autorização. Tente novamente.')),120000);
    const stop=(msg:string)=>{clearTimeout(timer);reject(new Error(msg));};
    oauth.initTokenClient({
      client_id:clientId,scope:DRIVE_SCOPE,include_granted_scopes:false,
      callback:r=>{
        clearTimeout(timer);
        if(!r.access_token || !r.scope?.split(' ').includes(DRIVE_SCOPE)) {stop('O acesso à pasta de backup do Drive não foi autorizado.');return;}
        session={clientId,token:r.access_token,expiry:Date.now()+Number(r.expires_in||3600)*1000};resolve(r.access_token);
      },
      error_callback:()=>stop('Não foi possível abrir ou concluir o login do Google. Verifique se o navegador permite a janela de autorização.'),
    }).requestAccessToken({prompt:switchAccount?'select_account':''});
  });
}
export const clearDriveToken=()=>{ session=undefined; };
function esc(s:string){return s.replace(/\\/g,'\\\\').replace(/'/g,"\\'");}
export function orderCopies(files:BackupFile[]) {
  return [...files].sort((a,b)=>Date.parse(b.createdTime)-Date.parse(a.createdTime)||a.id.localeCompare(b.id));
}
export function isLinearHistory(files:BackupFile[]) {
  return files.slice(0,-1).every((f,i)=>f.appProperties?.previous===files[i+1].id);
}
export function ensureCurrentHead(lastSeen:string|null, newest?:BackupFile) {
  if(newest && newest.id!==lastSeen) throw new Error('Já existe um backup mais recente no Drive, ou este aparelho ainda não o importou. Importe a versão atual antes de enviar outra.');
}
export function createDriveBackupClient(token:string,transport:typeof fetch=fetch) {
  async function call<T>(url:string,init?:RequestInit):Promise<T> {
    const response=await transport(url,{...init,headers:{...init?.headers,Authorization:'Bearer '+token},signal:AbortSignal.timeout(55_000)});
    if(response.status===401){clearDriveToken();throw new Error('A autorização do Drive expirou. Tente novamente e autorize o acesso.');}
    if(response.status===403) throw new Error('O Google Drive não autorizou a operação. Confira a conta e se a API do Drive está ativa.');
    if(!response.ok) throw new Error('O Drive não concluiu a operação ('+response.status+'). Não troque de aparelho até conferir o backup.');
    return await response.json() as T;
  }
  async function list(q:string){
    const copies:BackupFile[]=[];let page:string|undefined;
    do {
      const params=new URLSearchParams({q,fields:fieldsList,pageSize:'100'});
      if(page)params.set('pageToken',page);
      const data=await call<{files:BackupFile[];nextPageToken?:string}>(endpoint+'?'+params);
      copies.push(...(data.files||[]));page=data.nextPageToken;
    }while(page);
    return orderCopies(copies);
  }
  const tag=(role:string)=>"appProperties has { key='liare' and value='"+BACKUP_MARK+"-"+role+"' }";
  async function folder(create=false){
    const found=await list("trashed=false and mimeType='"+folderType+"' and "+tag('folder'));
    if(found.length>1) throw new Error('Há mais de uma pasta LIARE deste aplicativo no Drive. Nenhuma foi alterada.');
    if(found.length||!create)return found[0];
    return call<BackupFile>(endpoint+'?fields='+fields,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'LIARE · Backups',mimeType:folderType,appProperties:{liare:BACKUP_MARK+'-folder'}})});
  }
  const copies=(folderId:string)=>list("trashed=false and '"+esc(folderId)+"' in parents and mimeType='application/json' and "+tag('copy'));
  function read(f:BackupFile) { return call<unknown>(endpoint+'/'+encodeURIComponent(f.id)+'?alt=media').then(validWorkspace); }
  async function save(folderId:string,data:WorkspaceData,expectedHead:string|null) {
    const previous=await copies(folderId);
    ensureCurrentHead(expectedHead,previous[0]);
    if(!isLinearHistory(previous)) throw new Error('Há duas versões concorrentes no Drive. Preserve ambas e confira o histórico antes de publicar outra.');
    const validated=validWorkspace(data);
    const mark=crypto.randomUUID();
    const stamp=new Date().toISOString().replace(/[:.]/g,'-');
    const boundary='liare-'+mark;
    const meta={name:'LIARE_Backup_'+stamp+'_'+mark.slice(0,8)+'.json',mimeType:'application/json',parents:[folderId],
      appProperties:{liare:BACKUP_MARK+'-staging',previous:expectedHead||'root'}};
    const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n', JSON.stringify(meta),
      '\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n',JSON.stringify(validated),
      '\r\n--'+boundary+'--\r\n']);
    const staged=await call<BackupFile>(upload+'?uploadType=multipart&fields='+fields,{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body});
    if(!staged.id || await fingerprint(await read(staged))!==await fingerprint(validated)) throw new Error('Não foi possível confirmar o conteúdo gravado no Drive. Seus dados locais foram mantidos.');
    // A failed or unverified upload is never a candidate for automatic import.
    const saved=await call<BackupFile>(endpoint+'/'+encodeURIComponent(staged.id)+'?fields='+fields,
      {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({appProperties:{liare:BACKUP_MARK+'-copy',previous:expectedHead||'root'}})});
    // A concurrent upload remains recoverable. Only trim versions on a clean
    // linear history, and only files created by this integration in its folder.
    const latest=await copies(folderId);
    const clean=latest[0]?.id===saved.id && isLinearHistory(latest);
    let retentionWarning=false;
    if(clean) for(const old of latest.slice(3)){
      try{await call(endpoint+'/'+encodeURIComponent(old.id),{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})});}
      catch{retentionWarning=true;break;}
    }
    return {saved,conflict:!clean,retentionWarning};
  }
  return {folder,copies,read,save};
}
