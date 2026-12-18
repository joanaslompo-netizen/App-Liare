import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, ClipboardCheck, Package, RotateCcw, Search, Settings2, X } from 'lucide-react';
import { Material, Product, StockMovement, Supplier } from '../types';
import { MaterialsView } from './MaterialsView';

type StockKind = 'product' | 'material';
type StockRow = {
  id: string;
  kind: StockKind;
  name: string;
  detail: string;
  category: string;
  quantity: number;
  unit: string;
  minimum: number;
  monthlyEnabled: boolean;
  lastStocktakeAt?: string;
};

interface StockViewProps {
  materials: Material[];
  products: Product[];
  stockMovements: StockMovement[];
  onSaveStock: (kind: StockKind, id: string, quantity: number, monthlyCheck: boolean) => void;
  onResetStocktake: () => void;
  onToggleMonthlyStocktake: (kind: StockKind, id: string, enabled: boolean) => void;
  onOpenProducts: () => void;
  defaultHourlyRate: number;
  suppliers: Supplier[];
  onSaveMaterial: (material: Material) => void;
  onDeleteMaterial: (id: string) => void;
  onQuickStockChange: (id: string, delta: number) => void;
  onProduceMaterial?: (materialId: string, batchCount: number) => void;
  onOpenPurchaseHistory: () => void;
  filterLowStockInitial?: boolean;
  openNewMaterialSignal?: number;
}

const quantityLabel = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 }).format(value);
const localMonthKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const localDateKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const fold = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').trim().toLocaleLowerCase('pt-BR');
const categoryOf = (v?: string) => v?.trim() || 'Sem categoria';
const rowKey = (row: Pick<StockRow, 'kind' | 'id'>) => `${row.kind}:${row.id}`;

export const StockView: React.FC<StockViewProps> = ({
  materials, products, stockMovements, onSaveStock, onResetStocktake, onToggleMonthlyStocktake, onOpenProducts,
  defaultHourlyRate, suppliers, onSaveMaterial, onDeleteMaterial, onQuickStockChange,
  onProduceMaterial, onOpenPurchaseHistory, filterLowStockInitial = false, openNewMaterialSignal = 0,
}) => {
  const [manageMaterials, setManageMaterials] = useState(false);
  const [scope, setScope] = useState<'all' | StockKind>('all');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [lowOnly, setLowOnly] = useState(filterLowStockInitial);
  const [checking, setChecking] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'checked'>('all');
  const [showListSettings, setShowListSettings] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const monthKey = localMonthKey();
  const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(new Date());

  const rows = useMemo<StockRow[]>(() => {
    const materialRows = materials.filter(item => !item.isVirtualRecipe).map(item => ({
      id: item.id, kind: 'material' as const, name: item.name, detail: item.category || 'Insumo', category: categoryOf(item.category),
      quantity: Number(item.currentStock || 0), unit: item.unit, minimum: Number(item.minStock || 0),
      monthlyEnabled: item.monthlyStocktakeEnabled !== false, lastStocktakeAt: item.lastStocktakeAt,
    }));
    const productRows = products.filter(item => !item.isCustomRecipe && !item.isFamilyMother && !item.kitSlots?.length).map(item => ({
      id: item.id, kind: 'product' as const, name: item.name,
      detail: [item.fragrance, item.category].filter(Boolean).join(' · ') || 'Produto pronto', category: categoryOf(item.category),
      quantity: Number(item.currentStock || 0), unit: 'un', minimum: Number(item.minStock || 0),
      monthlyEnabled: item.monthlyStocktakeEnabled !== false, lastStocktakeAt: item.lastStocktakeAt,
    }));
    return [...productRows, ...materialRows].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [materials, products]);

  const trackedRows = rows.filter(row => row.monthlyEnabled);
  const pendingRows = trackedRows.filter(row => !row.lastStocktakeAt?.startsWith(monthKey));
  const checkedRows = trackedRows.filter(row => row.lastStocktakeAt?.startsWith(monthKey));
  const byScope = (row: StockRow) => scope === 'all' || row.kind === scope;
  const categoryOptions = [...new Map<string, string>(
    (checking ? trackedRows : rows).filter(byScope).map(row => [fold(row.category), row.category] as const),
  ).entries()].sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'));
  const activeCategory = categoryOptions.some(([key]) => key === category) ? category : '';
  const query = fold(search);
  const matchesFilters = (row: StockRow) => byScope(row)
    && (!activeCategory || fold(row.category) === activeCategory)
    && (!query || fold(`${row.name} ${row.detail}`).includes(query))
    && (!lowOnly || (row.minimum > 0 && row.quantity <= row.minimum));
  const filteredRows = rows.filter(matchesFilters);
  const pendingVisible = checking ? pendingRows.filter(matchesFilters) : [];
  const checkedVisible = checking ? checkedRows.filter(matchesFilters) : [];

  const updateDraft = (row: StockRow, value: string) => setDrafts(current => ({ ...current, [rowKey(row)]: value }));
  const save = (row: StockRow, monthly: boolean) => {
    const raw = drafts[rowKey(row)] ?? String(row.quantity);
    const value = Number(raw);
    if (!raw.trim() || !Number.isFinite(value) || value < 0) {
      setNotice('Digite uma quantidade válida, igual ou maior que zero.');
      return;
    }
    onSaveStock(row.kind, row.id, value, monthly);
    setDrafts(current => {
      const next = { ...current };
      delete next[rowKey(row)];
      return next;
    });
    setNotice(monthly ? `${row.name} conferido.` : `Estoque de ${row.name} atualizado.`);
  };

  const resetStocktake = () => {
    if (!window.confirm('Resetar a checagem de todas as categorias? Todos os itens acompanhados voltarão a ficar pendentes. Os saldos e o histórico não serão alterados.')) return;
    onResetStocktake();
    setDrafts({});
    setStatusFilter('all');
    setNotice('Checagem reiniciada. Os saldos continuam iguais.');
  };

  const setTracked = (row: StockRow, enabled: boolean) => {
    onToggleMonthlyStocktake(row.kind, row.id, enabled);
    setNotice(enabled ? `${row.name} entrou na checagem mensal.` : `${row.name} saiu da checagem mensal.`);
  };

  const movementHistory = [...stockMovements].reverse().slice(0, 8).map(movement => {
    const row = rows.find(item => item.id === movement.targetId && item.kind === movement.type);
    return { movement, name: row?.name || 'Item removido' };
  });

  const tabs = [
    { id: 'all' as const, label: `Todos (${rows.length})` },
    { id: 'product' as const, label: `Produtos prontos (${rows.filter(row => row.kind === 'product').length})` },
    { id: 'material' as const, label: `Insumos (${rows.filter(row => row.kind === 'material').length})` },
  ];

  const renderRow = (row: StockRow, mode: 'normal' | 'pending' | 'checked') => {
    const isLow = row.minimum > 0 && row.quantity <= row.minimum;
    const value = drafts[rowKey(row)] ?? String(row.quantity);
    return (
      <div key={rowKey(row)} className={`grid gap-3 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_150px_130px] sm:items-center ${mode === 'pending' ? 'border-rose-200 bg-rose-50/70' : mode === 'checked' ? 'border-emerald-200 bg-emerald-50/70' : 'border-stone-200 bg-white'}`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-semibold text-stone-900">{row.name}</span>
            {mode === 'checked' && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"><Check className="h-3 w-3" />Conferido</span>}
            {mode === 'pending' && <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">Pendente</span>}
          </div>
          <p className="mt-0.5 truncate text-xs text-stone-500">{row.kind === 'product' ? 'Produto pronto' : 'Insumo'} · {row.detail}</p>
          <p className={`mt-1 text-xs ${isLow ? 'font-semibold text-amber-800' : 'text-stone-500'}`}>Saldo no app: {quantityLabel(row.quantity)} {row.unit}{row.minimum > 0 ? ` · Mínimo ${quantityLabel(row.minimum)} ${row.unit}` : ''}{isLow ? ' · Estoque baixo' : ''}</p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-stone-600">
          <span className="sm:hidden">{mode === 'pending' ? 'Contagem física' : 'Novo saldo'}</span>
          <input
            aria-label={`${mode === 'pending' ? 'Contagem física' : 'Novo saldo'} de ${row.name}`}
            type="number" min="0" step={row.unit === 'un' ? '1' : '0.1'} inputMode="decimal"
            value={value} onChange={event => updateDraft(row, event.target.value)}
            className={`w-full rounded-lg border px-3 py-2 text-sm text-stone-900 outline-none focus:ring-2 ${mode === 'pending' ? 'border-rose-200 bg-white focus:border-rose-400 focus:ring-rose-100' : 'border-stone-300 bg-white focus:border-stone-500 focus:ring-stone-100'}`}
          />
          <span className="hidden shrink-0 sm:inline">{row.unit}</span>
        </label>
        <button type="button" onClick={() => save(row, mode !== 'normal')}
          className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${mode === 'pending' ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'bg-stone-900 text-white hover:bg-stone-800'}`}>
          {mode === 'normal' ? 'Salvar saldo' : 'Salvar novo saldo'}
        </button>
      </div>
    );
  };

  if (manageMaterials) return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 sm:px-6 lg:px-8">
      <button type="button" onClick={() => setManageMaterials(false)} className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-700 hover:bg-stone-50">← Voltar ao estoque</button>
      <MaterialsView
        materials={materials}
        stockMovements={stockMovements}
        defaultHourlyRate={defaultHourlyRate}
        suppliers={suppliers}
        onSaveMaterial={onSaveMaterial}
        onDeleteMaterial={onDeleteMaterial}
        onQuickStockChange={onQuickStockChange}
        onProduceMaterial={onProduceMaterial}
        onOpenPurchaseHistory={onOpenPurchaseHistory}
        filterLowStockInitial={filterLowStockInitial}
        openNewMaterialSignal={openNewMaterialSignal}
      />
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Ateliê · Controle do dia a dia</p>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 sm:text-3xl">Estoque</h1>
          <p className="mt-1 max-w-2xl text-sm text-stone-600">Ajuste saldos rapidamente ou confira fisicamente tudo o que você acompanha.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setManageMaterials(true)} className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50"><Package className="h-4 w-4" />Gerenciar insumos</button>
          <button type="button" onClick={() => setShowListSettings(true)} className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50"><Settings2 className="h-4 w-4" />Lista mensal</button>
          <button type="button" onClick={() => { setChecking(true); setNotice(''); }} className="inline-flex items-center gap-2 rounded-xl bg-[#788063] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#626a50]"><ClipboardCheck className="h-4 w-4" />{checking ? 'Continuar checagem' : 'Checagem geral'}</button>
        </div>
      </header>

      {notice && <div role="status" className="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700"><span>{notice}</span><button type="button" aria-label="Fechar aviso" onClick={() => setNotice('')}><X className="h-4 w-4" /></button></div>}

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Resumo do estoque">
        <div className="rounded-xl border border-stone-200 bg-white p-4"><p className="text-xs font-medium text-stone-500">Itens acompanhados</p><p className="mt-1 text-2xl font-bold text-stone-900">{trackedRows.length}</p></div>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4"><p className="text-xs font-medium text-rose-800">Pendentes em {monthName}</p><p className="mt-1 text-2xl font-bold text-rose-900">{pendingRows.length}</p></div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4"><p className="text-xs font-medium text-emerald-800">Conferidos em {monthName}</p><p className="mt-1 text-2xl font-bold text-emerald-900">{checkedRows.length}</p></div>
      </section>

      <section className="rounded-2xl border border-stone-200 bg-stone-50/70 p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {tabs.map(tab => <button key={tab.id} type="button" aria-pressed={scope === tab.id} onClick={() => { setScope(tab.id); setCategory(''); }} className={`rounded-lg px-3 py-2 text-sm font-semibold ${scope === tab.id ? 'bg-stone-900 text-white' : 'bg-white text-stone-600 hover:bg-stone-100'}`}>{tab.label}</button>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
              <input type="search" aria-label="Buscar no estoque" placeholder="Buscar produto ou insumo" value={search} onChange={event => setSearch(event.target.value)} className="w-full rounded-lg border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-stone-500" />
            </label>
            <button type="button" aria-pressed={lowOnly} onClick={() => setLowOnly(value => !value)} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${lowOnly ? 'border-amber-300 bg-amber-100 text-amber-900' : 'border-stone-300 bg-white text-stone-600'}`}><AlertTriangle className="h-4 w-4" />Estoque baixo</button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="w-full min-w-0 text-xs font-semibold text-stone-700 sm:w-auto sm:min-w-52">
            <span className="mb-1 block">Categoria</span>
            <select value={activeCategory} onChange={event => setCategory(event.target.value)} className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base font-normal text-stone-900 sm:text-sm">
              <option value="">Todas as categorias</option>
              {categoryOptions.map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select>
          </label>
          {checking && (
            <label className="w-full min-w-0 text-xs font-semibold text-stone-700 sm:w-auto sm:min-w-52">
              <span className="mb-1 block">Status da checagem</span>
              <select value={statusFilter} onChange={event => setStatusFilter(event.target.value as typeof statusFilter)} className="min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-base font-normal text-stone-900 sm:text-sm">
                <option value="all">Todos os status</option>
                <option value="pending">Não checados</option>
                <option value="checked">Conferidos</option>
              </select>
            </label>
          )}
          {(scope !== 'all' || activeCategory || query || lowOnly || (checking && statusFilter !== 'all')) && <button type="button" onClick={() => { setScope('all'); setCategory(''); setSearch(''); setLowOnly(false); setStatusFilter('all'); }} className="min-h-11 px-3 text-sm font-semibold text-stone-700 underline underline-offset-2">Limpar filtros</button>}
        </div>

        {checking ? (
          <div className="mt-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-lg font-bold text-stone-900">Checagem geral · {monthName}</h2><p className="mt-1 text-sm text-stone-600">Conte o saldo físico e confirme cada linha. O número informado substitui o saldo do app.</p></div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-stone-700">{checkedVisible.length} de {pendingVisible.length + checkedVisible.length} conferidos neste filtro</p>
                <button type="button" onClick={resetStocktake} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-700 hover:bg-stone-100"><RotateCcw className="h-4 w-4" />Resetar checagem</button>
              </div>
            </div>
            {statusFilter !== 'checked' && <div className="space-y-2">{pendingVisible.map(row => renderRow(row, 'pending'))}{pendingVisible.length === 0 && <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">Não há itens pendentes neste filtro.</div>}</div>}
            {statusFilter !== 'pending' && checkedVisible.length > 0 && <div className="space-y-2"><h3 className="text-sm font-bold text-emerald-900">Já conferidos</h3>{checkedVisible.map(row => renderRow(row, 'checked'))}</div>}
            {statusFilter === 'checked' && checkedVisible.length === 0 && <p className="rounded-xl border border-stone-200 bg-white p-4 text-sm text-stone-600">Não há itens conferidos neste filtro.</p>}
            {trackedRows.length > 0 && pendingRows.length === 0 && <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-900">Checagem do mês concluída. Todos os itens acompanhados foram conferidos.</p>}
          </div>
        ) : (
          <div className="mt-5 space-y-2">
            <div className="flex items-center justify-between gap-3"><h2 className="text-lg font-bold text-stone-900">{scope === 'all' ? 'Todos os itens' : scope === 'product' ? 'Produtos prontos' : 'Insumos'}</h2><button type="button" onClick={onOpenProducts} className="text-sm font-semibold text-stone-700 underline underline-offset-2">Abrir receitas e produtos</button></div>
            {filteredRows.map(row => renderRow(row, 'normal'))}
            {filteredRows.length === 0 && <div className="rounded-xl border border-dashed border-stone-300 bg-white p-8 text-center text-sm text-stone-500">Nenhum item encontrado com esses filtros.</div>}
          </div>
        )}
      </section>

      <details className="rounded-xl border border-stone-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-bold text-stone-800">Movimentações recentes</summary>
        <div className="mt-3 divide-y divide-stone-100">{movementHistory.map(({ movement, name }) => <p key={movement.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><span className="text-stone-700">{movement.date} · {name} · {movement.reason}</span><strong className="text-stone-900">{movement.quantity > 0 ? '+' : ''}{quantityLabel(movement.quantity)}</strong></p>)}{movementHistory.length === 0 && <p className="py-2 text-sm text-stone-500">As próximas alterações aparecerão aqui.</p>}</div>
      </details>

      {showListSettings && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setShowListSettings(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="stocktake-list-title" className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
          <header className="flex items-start justify-between border-b border-stone-200 p-5"><div><h2 id="stocktake-list-title" className="text-lg font-bold text-stone-900">Lista da checagem mensal</h2><p className="mt-1 text-sm text-stone-600">Desative itens que você prefere repor só quando necessário, como corantes.</p></div><button type="button" aria-label="Fechar" onClick={() => setShowListSettings(false)} className="rounded-lg p-2 text-stone-500 hover:bg-stone-100"><X className="h-5 w-5" /></button></header>
          <div className="overflow-y-auto p-4">
            {rows.map(row => <label key={rowKey(row)} className="flex cursor-pointer items-center justify-between gap-3 border-b border-stone-100 px-2 py-3 hover:bg-stone-50"><span className="min-w-0"><span className="block truncate text-sm font-semibold text-stone-800">{row.name}</span><span className="block truncate text-xs text-stone-500">{row.kind === 'product' ? 'Produto pronto' : 'Insumo'} · {row.detail}</span></span><input type="checkbox" checked={row.monthlyEnabled} onChange={event => setTracked(row, event.target.checked)} aria-label={`Incluir ${row.name} na checagem mensal`} className="h-4 w-4 accent-[#788063]" /></label>)}
            {rows.length === 0 && <p className="p-5 text-center text-sm text-stone-500">Cadastre produtos e insumos para montar a lista.</p>}
          </div>
          <footer className="border-t border-stone-200 p-4 text-right"><button type="button" onClick={() => setShowListSettings(false)} className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-white">Concluído</button></footer>
        </section>
      </div>}
    </div>
  );
};
