import { DriveBackupPanel } from './DriveBackupPanel';
import type { WorkspaceData } from '../services/cloudSync';
import { ModalFrame } from './ModalFrame';
import { downloadBackupFile, jsonBackup, localBackupOpenPicker, localFolderPicker, pickBackupInDirectory, rememberBackupDirectory, rememberedBackupDirectory, saveBackupInDirectory, type BackupDirectory } from '../services/localBackupFiles';
import React, { useEffect, useRef, useState } from 'react';
const enableDriveApi = (import.meta as ImportMeta & {env?:Record<string,string|undefined>}).env?.VITE_LIARE_ENABLE_GOOGLE_DRIVE_OAUTH==='true';
import { Settings, X, Download, Upload, Cloud, CheckCircle2 } from 'lucide-react';
import type { User } from '../lib/firebase';

interface SettingsModalProps {
  companyLogin?: boolean;
  isOpen: boolean;
  user: User | null;
  onClose: () => void;
  onRestoreAllData: (data: any) => void;
  onOpenCloudSync: () => void;
  driveMode?: boolean;
  onRestoreDrive?: (workspace: WorkspaceData) => Promise<void>;
  onResumeFirebase?: () => void;
  allCurrentData: any;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  companyLogin = false, isOpen, user, onClose, onRestoreAllData, onOpenCloudSync, allCurrentData, driveMode, onRestoreDrive, onResumeFirebase,
}) => {
  const fileImportRef = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const [folder,setFolder]=useState<BackupDirectory|null>(null);
  const [ready,setReady]=useState(false);
  const [status,setStatus]=useState('');
  const [saving,setSaving]=useState(false);
  const [importFallback,setImportFallback]=useState(false);
  useEffect(()=>{
    if(!isOpen)return;
    let live=true;
    setStatus('');
    setImportFallback(false);
    setReady(false);
    if(!localFolderPicker()){setReady(true);return;}
    void rememberedBackupDirectory().then(dir=>{if(live)setFolder(dir);}).catch(()=>{}).finally(()=>{if(live)setReady(true);});
    return ()=>{live=false;};
  },[isOpen]);
  if (!isOpen) return null;

  const chooseBackupFolder=async()=>{
    const picker=localFolderPicker();
    if(!picker || lock.current)return;
    lock.current=true;setSaving(true);setStatus('');
    try{
      const dir=await picker({id:'liare-backup',mode:'readwrite'});
      await rememberBackupDirectory(dir);setFolder(dir);
      setStatus('Pasta selecionada: '+dir.name+'. As próximas exportações serão gravadas nela.');
    }catch(e){
      if(!(e instanceof DOMException && e.name==='AbortError'))setStatus('Não consegui vincular a pasta. Confira se o navegador permite gravar nela.');
    }finally{lock.current=false;setSaving(false);}
  };
  const handleExportBackup = async () => {
    if(lock.current)return;lock.current=true;setSaving(true);setStatus('');
    try{
      if(folder && localFolderPicker()){
        // Request permission immediately in the user gesture. Never silently
        // fall back to Downloads after a folder write is denied.
        if(await folder.requestPermission({mode:'readwrite'})!=='granted')throw new Error('O navegador não autorizou gravar na pasta selecionada.');
        const backup=jsonBackup(allCurrentData);
        await saveBackupInDirectory(folder,backup);
        setStatus('Cópia conferida na pasta '+folder.name+'. Se for uma pasta do Google Drive, aguarde o Drive para computador terminar de enviar antes de trocar de aparelho.');
      }else{
        const backup=jsonBackup(allCurrentData);
        downloadBackupFile(backup);
        setStatus('Download solicitado. No iPhone, confira em Arquivos → Downloads. Se não aparecer, tente Salvar em Arquivos.');
      }
    }catch(e){setStatus(e instanceof Error?e.message:'Não consegui exportar o backup.');}
    finally{lock.current=false;setSaving(false);}
  };
  const saveWithSystemShare=async()=>{
    if(lock.current)return;
    lock.current=true;setSaving(true);setStatus('');
    try{
      const file=jsonBackup(allCurrentData);
      if(!navigator.canShare?.({files:[file]})){
        downloadBackupFile(file);setStatus('O navegador abriu o download. Confira em Arquivos → Downloads.');
        return;
      }
      await navigator.share({files:[file]});
      setStatus('Confira o JSON no local que você escolheu em Arquivos.');
    }catch(e){
      if(!(e instanceof DOMException && e.name==='AbortError'))setStatus('Não foi possível abrir Salvar em Arquivos. Use Exportar Backup (JSON).');
    }finally{lock.current=false;setSaving(false);}
  };

  const importChosenFile = async (file:File) => {
    try{
      const parsed = JSON.parse(await file.text());
      if (!Array.isArray(parsed?.materials) || !Array.isArray(parsed?.products)) throw new Error('Arquivo de backup inválido.');
      if (confirm('Restaurar '+file.name+'? Os dados atuais deste aparelho serão substituídos.')) {
        onRestoreAllData(parsed);
        onClose();
      }
    } catch(err){
      alert('Erro ao importar backup: '+(err instanceof Error?err.message:'arquivo inválido'));
    }
  };
  const openImportPicker = async () => {
    if(lock.current)return;
    const native=localBackupOpenPicker();
    if(!folder||!native){fileImportRef.current?.click();return;}
    lock.current=true;setSaving(true);setStatus('');
    try{
      const file=await pickBackupInDirectory(native,folder);
      if(file)await importChosenFile(file);
    } catch (err){
      if(!(err instanceof DOMException && err.name==='AbortError')) {
        setStatus('Não consegui abrir a pasta escolhida. Use Selecionar em outra pasta para localizar o backup.');
        setImportFallback(true);
      }
    } finally{lock.current=false;setSaving(false);}
  };
  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.currentTarget.value='';
    if(file)void importChosenFile(file);
  };

  return (
    <ModalFrame onClose={onClose} className="liare-form-dialog fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-lg my-4 max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {/* Header */}
        <div className="liare-modal-header px-6 py-4 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-amber-600" />
            <h3 className="font-bold text-stone-900 text-base">
              Configurações
            </h3>
          </div>
          <button aria-label="Fechar janela" type="button" onClick={onClose} className="p-1 text-stone-400 hover:text-stone-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="liare-modal-body p-6 space-y-5 text-xs">
          {enableDriveApi && onRestoreDrive && <DriveBackupPanel workspace={allCurrentData} restore={onRestoreDrive} active={!!driveMode} />}
          {driveMode && <div className="space-y-2 rounded-xl border border-stone-200 p-4">
            <strong>Firebase pausado neste aparelho</strong>
            <p>Os dados operacionais ficam no aparelho e são transferidos pelos botões do Drive. O login da empresa não muda.</p>
            <button type="button" className="underline" onClick={onResumeFirebase}>Voltar à sincronização Firebase</button>
          </div>}
          {/* Cloud Sync Section */}
          {!driveMode &&
          <div className="bg-stone-900 text-white p-4 rounded-xl space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="w-4 h-4 text-amber-400" />
                <h4 className="font-bold text-white uppercase tracking-wider text-[11px]">
                  {companyLogin ? "Sincronização na nuvem" : "Sincronização Nuvem (Google)"}
                </h4>
              </div>
              {user ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30 flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  Conectado
                </span>
              ) : (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-stone-800 text-stone-400 font-medium">
                  Apenas Local
                </span>
              )}
            </div>
            <p className="text-[11px] text-stone-300 leading-relaxed">
              {user
                ? `Seus dados estão vinculados à conta ${companyLogin ? "da empresa" : "Google"} (${user.email}) e sincronizam automaticamente entre notebook, celular e tablet.`
                : 'Conecte sua conta para sincronizar os dados entre aparelhos.'}
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCloudSync();
              }}
              className="w-full py-2 px-3 bg-amber-500 hover:bg-amber-400 text-stone-950 font-bold text-xs rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>{user ? 'Gerenciar conta e sincronização' : companyLogin ? 'Acessar conta da empresa' : 'Conectar Conta Google Agora'}</span>
            </button>
          </div>

          }
          {/* Backup & Data Section */}
          <div className="bg-amber-50/50 p-4 rounded-xl border border-amber-200/70 space-y-2.5">
            <h4 className="font-bold text-amber-950 uppercase tracking-wider text-[11px]">
              Backup
            </h4>
            <p className="text-[11px] text-stone-500">
              Exporte uma cópia dos dados deste aparelho ou restaure um arquivo JSON.
              {folder && <strong className="block">Destino da exportação: {folder.name}</strong>}
            </p>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={saving || !ready}
                onClick={() => void handleExportBackup()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-stone-100 text-stone-800 border border-stone-300 rounded-lg font-medium text-xs shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-stone-600" />
                <span>Exportar Backup (JSON)</span>
              </button>

              <button
                type="button"
                disabled={saving || !ready}
                onClick={() => void openImportPicker()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-stone-100 text-stone-800 border border-stone-300 rounded-lg font-medium text-xs shadow-2xs"
              >
                <Upload className="w-3.5 h-3.5 text-stone-600" />
                <span>Importar Backup</span>
              </button>

              {importFallback && <button type="button" onClick={()=>fileImportRef.current?.click()} className="px-3 py-1.5 underline">Selecionar em outra pasta</button>}
              {!!localFolderPicker() && <button type="button" disabled={saving || !ready} className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white" onClick={()=>void chooseBackupFolder()}>{folder?'Trocar pasta de backup':'Escolher pasta de backup'}</button>}
              {!!folder && <button type="button" disabled={saving || !ready} className="px-3 py-1.5 underline" onClick={async()=>{try{await rememberBackupDirectory(null);setFolder(null);setStatus('A próxima exportação voltará a usar o download do navegador.');}catch{setStatus('Não consegui remover a pasta selecionada.');}}}>Usar Downloads</button>}
              {typeof navigator.share==='function' && <button type="button" disabled={saving} className="px-3 py-1.5 rounded-lg border border-stone-300 bg-white" onClick={()=>void saveWithSystemShare()}>Salvar em Arquivos</button>}
              <input
                ref={fileImportRef}
                type="file"
                accept=".json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
            <p role="status" aria-live="polite">{saving ? "Preparando backup…" : status}</p>
          </div>

        </div>
      </div>
    </ModalFrame>
  );
};
