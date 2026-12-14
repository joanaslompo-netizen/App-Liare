import { DriveBackupPanel } from './DriveBackupPanel';
import type { WorkspaceData } from '../services/cloudSync';
import { ModalFrame } from './ModalFrame';
import { localDateString } from '../utils/localDate';
import React, { useRef } from 'react';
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
  if (!isOpen) return null;

  // Export JSON file
  const handleExportBackup = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(allCurrentData, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    const dateStr = localDateString();
    downloadAnchor.setAttribute('download', `backup_atelie_custos_${dateStr}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  // Import JSON backup
  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (!parsed.materials || !parsed.products) {
          throw new Error('Arquivo de backup inválido.');
        }
        if (confirm('Deseja restaurar este backup? Os dados atuais serão substituídos.')) {
          onRestoreAllData(parsed);
          onClose();
        }
      } catch (err: any) {
        alert('Erro ao importar backup: ' + (err.message || 'arquivo inválido'));
      }
    };
    reader.readAsText(file);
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
          {onRestoreDrive && <DriveBackupPanel workspace={allCurrentData} restore={onRestoreDrive} active={!!driveMode} />}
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
              Baixe uma cópia dos dados deste aparelho ou restaure um arquivo JSON.
            </p>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-stone-100 text-stone-800 border border-stone-300 rounded-lg font-medium text-xs shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-stone-600" />
                <span>Exportar Backup (JSON)</span>
              </button>

              <button
                type="button"
                onClick={() => fileImportRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-stone-100 text-stone-800 border border-stone-300 rounded-lg font-medium text-xs shadow-2xs"
              >
                <Upload className="w-3.5 h-3.5 text-stone-600" />
                <span>Importar Backup</span>
              </button>

              <input
                ref={fileImportRef}
                type="file"
                accept=".json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>

        </div>
      </div>
    </ModalFrame>
  );
};
