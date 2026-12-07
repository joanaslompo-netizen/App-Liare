import React, { useEffect, useState } from 'react';
import { Check, RotateCcw, Sparkles } from 'lucide-react';
import { inspectDataIntegrity, type IntegrityIssue } from '../utils/dataIntegrity';
import type { AtelierSettings } from '../types';
import {
  DEFAULT_SETTINGS, DEFAULT_MATERIALS, DEFAULT_PRODUCTS, DEFAULT_PURCHASES, DEFAULT_SALES, DEFAULT_SUPPLIERS
} from '../utils/storage';

interface AtelierManagementProps {
  settings: AtelierSettings;
  onSaveSettings: (settings: AtelierSettings) => void;
  allCurrentData: Parameters<typeof inspectDataIntegrity>[0];
  onRestoreAllData: (data: any) => void;
  onOpenExamplePresets: () => void;
  companyLogin: boolean;
}

export function AtelierManagement({ settings, onSaveSettings, allCurrentData, onRestoreAllData, onOpenExamplePresets, companyLogin }: AtelierManagementProps) {
  const [invoiceFields, setInvoiceFields] = useState({ pixKey: settings.pixKey || "", pixHolder: settings.pixHolder || "", invoiceContact: settings.invoiceContact || "", invoiceAddress: settings.invoiceAddress || "" });
  const [atelierName, setAtelierName] = useState(settings.atelierName);
  const [artisanName, setArtisanName] = useState(settings.artisanName);
  const [defaultHourlyRate, setDefaultHourlyRate] = useState(settings.defaultHourlyRate.toString());
  const [defaultFixedCostPercent, setDefaultFixedCostPercent] = useState(settings.defaultFixedCostPercent.toString());
  const [defaultProfitMargin, setDefaultProfitMargin] = useState(settings.defaultProfitMargin.toString());
  const [saved, setSaved] = useState(false);
  const [integrityIssues, setIntegrityIssues] = useState<IntegrityIssue[] | null>(null);

  useEffect(() => {
    setInvoiceFields({ pixKey: settings.pixKey || "", pixHolder: settings.pixHolder || "", invoiceContact: settings.invoiceContact || "", invoiceAddress: settings.invoiceAddress || "" });
    setAtelierName(settings.atelierName);
    setArtisanName(settings.artisanName);
    setDefaultHourlyRate(settings.defaultHourlyRate.toString());
    setDefaultFixedCostPercent(settings.defaultFixedCostPercent.toString());
    setDefaultProfitMargin(settings.defaultProfitMargin.toString());
  }, [settings.atelierName, settings.artisanName, settings.pixKey, settings.pixHolder, settings.invoiceContact,
    settings.invoiceAddress, settings.defaultHourlyRate, settings.defaultFixedCostPercent, settings.defaultProfitMargin]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      ...settings,
      ...invoiceFields,
      atelierName: atelierName.trim() || 'Meu Ateliê',
      artisanName: artisanName.trim() || 'Artesã',
      defaultHourlyRate: parseFloat(defaultHourlyRate) || 35,
      defaultFixedCostPercent: Number.isFinite(parseFloat(defaultFixedCostPercent)) ? parseFloat(defaultFixedCostPercent) : 10,
      defaultProfitMargin: parseFloat(defaultProfitMargin) || 45,
    });
    setSaved(true);
  };

  // Reset to default sample data
  const handleResetDefaults = () => {
    if (confirm('Deseja restaurar os dados de demonstração iniciais do ateliê?')) {
      onRestoreAllData({
        materials: DEFAULT_MATERIALS,
        products: DEFAULT_PRODUCTS,
        purchases: DEFAULT_PURCHASES,
        sales: DEFAULT_SALES,
        suppliers: DEFAULT_SUPPLIERS,
        settings: DEFAULT_SETTINGS,
      });
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <h3 className="text-xl font-bold text-stone-900">Dados do ateliê</h3>
        <p className="mt-1 text-sm text-stone-600">Identificação, faturas, Pix e parâmetros de precificação.</p>
      </header>
      <form onChange={() => setSaved(false)} onSubmit={handleSave} className="space-y-5 rounded-2xl border border-stone-200 bg-white p-4 text-sm sm:p-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="atelier-atelierName" className="block font-bold text-stone-700 uppercase tracking-wider mb-1">
                Nome do Ateliê
              </label>
              <input
                type="text"
                id="atelier-atelierName" value={atelierName}
                onChange={(e) => setAtelierName(e.target.value)}
                className="w-full px-3 py-2 text-base bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
              />
            </div>

            <div>
              <label htmlFor="atelier-artisanName" className="block font-bold text-stone-700 uppercase tracking-wider mb-1">
                Nome da Artesã / Artesão
              </label>
              <input
                type="text"
                id="atelier-artisanName" value={artisanName}
                onChange={(e) => setArtisanName(e.target.value)}
                className="w-full px-3 py-2 text-base bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
              />
            </div>
          </div>

          <section className="bg-stone-50 p-4 rounded-xl border border-stone-200 space-y-3">
            <h4 className="font-bold text-stone-900">Dados da fatura e Pix</h4>
            {([['pixKey', 'Chave Pix'], ['pixHolder', 'Titular do Pix'], ['invoiceContact', 'Contato do ateliê'], ['invoiceAddress', 'Endereço do ateliê']] as const).map(([key, label]) => (
              <label key={key} className="block font-semibold text-stone-700">{label}
                <input type="text" value={invoiceFields[key]} onChange={e => setInvoiceFields(prev => ({ ...prev, [key]: e.target.value }))}
                  className="mt-1 w-full px-3 py-2 text-base bg-white border border-stone-300 rounded-lg" />
              </label>
            ))}
          </section>
          {/* Pricing defaults */}
          <div className="bg-stone-50 p-4 rounded-xl border border-stone-200 space-y-3">
            <h4 className="font-bold text-stone-900 uppercase tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-600" />
              Parâmetros Padrão de Precificação
            </h4>

            <div>
              <label htmlFor="atelier-hourly" className="font-semibold text-stone-700 mb-1 flex items-center justify-between">
                <span>Valor Padrão da Hora de Trabalho (R$/h)</span>
                <span className="font-bold text-stone-900">R$ {defaultHourlyRate}/h</span>
              </label>
              <input
                type="number"
                step="1"
                min="5"
                id="atelier-hourly" value={defaultHourlyRate}
                onChange={(e) => setDefaultHourlyRate(e.target.value)}
                className="w-full px-3 py-1.5 text-base bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
              />
              <p className="text-[10px] text-stone-400 mt-1">
                Define quanto você quer ganhar por hora trabalhada na confecção das peças (pro-labore).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div>
                <label htmlFor="atelier-defaultFixedCostPercent" className="block font-semibold text-stone-700 mb-1">
                  Custos Fixos Padrão (%)
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="50"
                  id="atelier-defaultFixedCostPercent" value={defaultFixedCostPercent}
                  onChange={(e) => setDefaultFixedCostPercent(e.target.value)}
                  className="w-full px-3 py-1.5 text-base bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
                />
              </div>

              <div>
                <label htmlFor="atelier-defaultProfitMargin" className="block font-semibold text-stone-700 mb-1">
                  Margem de Lucro Padrão (%)
                </label>
                <input
                  type="number"
                  step="1"
                  min="5"
                  max="90"
                  id="atelier-defaultProfitMargin" value={defaultProfitMargin}
                  onChange={(e) => setDefaultProfitMargin(e.target.value)}
                  className="w-full px-3 py-1.5 text-base bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
                />
              </div>
            </div>
          </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-stone-200 pt-4">
          {saved && <span role="status" className="text-sm text-emerald-800">Alterações salvas.</span>}
          <button type="submit" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-stone-900 px-4 text-sm font-semibold text-white">
            <Check aria-hidden="true" className="h-4 w-4" /> Salvar dados do ateliê
          </button>
        </div>
      </form>
      <details className="rounded-xl border border-stone-200 bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold text-stone-800">Manutenção de dados</summary>
        <div className="mt-3 space-y-3">
          <section className="rounded-xl border border-stone-200 bg-stone-50 p-4 space-y-3">
            <button type="button" onClick={() => setIntegrityIssues(inspectDataIntegrity(allCurrentData))}
              className="min-h-11 px-3 py-2 rounded-lg border border-stone-300 bg-white font-semibold text-stone-800">
              Verificar integridade dos dados
            </button>
            <p className="text-stone-500">Apenas verifica. Nenhum dado será alterado ou corrigido.</p>
            {integrityIssues !== null && (
              <div role="status" className="space-y-2">
                <p className="font-semibold text-stone-800">{integrityIssues.length ? `${integrityIssues.length} ponto(s) para conferir` : 'Nenhum problema encontrado nesta checagem.'}</p>
                <ul className="list-disc pl-5 space-y-1 text-stone-700">
                  {integrityIssues.slice(0, 50).map((issue, index) => <li key={`${issue.entityId}-${issue.code}-${index}`}>{issue.message}</li>)}
                </ul>
                {integrityIssues.length > 50 && <p>Mostrando os primeiros 50 pontos.</p>}
              </div>
            )}
          </section>

          {!companyLogin && <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  onOpenExamplePresets();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-lg font-medium text-xs shadow-2xs cursor-pointer"
                title="Trocar para outro nicho (Costura, Velas, Encadernação, Crochê ou Vazio)"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                <span>Trocar Tema de Exemplos</span>
              </button>

              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded-lg font-medium text-xs ml-auto shadow-2xs"
                title="Recarrega os produtos e materiais de exemplo"
              >
                <RotateCcw className="w-3.5 h-3.5 text-rose-500" />
                <span>Restaurar Exemplos Iniciais</span>
              </button>

          </div>}
        </div>
      </details>
    </div>
  );
}
