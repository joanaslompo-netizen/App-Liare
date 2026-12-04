import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Plus, Search } from "lucide-react";
import type {
  Material,
  Product,
  Production,
} from "../types";
import {
  formatDate,
  formatNumber,
  matchesSearchText,
} from "../utils/formatters";
import { groupActiveProductions, productionRemaining, type ProductionStageAdvance } from "../utils/productionFlow";
import { NewProductionPage } from "./NewProductionPage";
import { StageProgressModal, ViewProductionModal } from "./ProductionDetails";
export { NewProductionPage as NewProductionModal } from "./NewProductionPage";
export type { NewProductionPageProps as NewProductionModalProps } from "./NewProductionPage";

const alphabetical = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
const rowButton = "flex w-full items-center justify-between gap-3 text-left outline-none hover:bg-[#fbf7f2] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a86149]";

interface ProductionsViewProps {
  productions: Production[];
  products: Product[];
  materials: Material[];
  onSaveProduction?: (production: Production, updateStock: boolean) => void;
  onSaveProductions?: (productions: Production[]) => void;
  onAdvanceProductionStages: (advances: ProductionStageAdvance[]) => void;
  onDeleteProduction: (id: string, revertStock: boolean) => void;
  onNavigateToProducts?: () => void;
  initialProductToProduce?: Product | null;
  initialSelectedProduct?: Product | null;
  onClearInitialProduct?: () => void;
  openNewProductionSignal?: number;
}

export function ProductionsView({
  productions,
  products,
  materials,
  onSaveProduction,
  onSaveProductions,
  onAdvanceProductionStages,
  onDeleteProduction,
  initialProductToProduce = null,
  initialSelectedProduct = null,
  onClearInitialProduct,
  openNewProductionSignal = 0,
}: ProductionsViewProps) {
  const [creating, setCreating] = useState(
    !!(initialProductToProduce || initialSelectedProduct),
  );
  const [preset, setPreset] = useState(
    initialProductToProduce || initialSelectedProduct,
  );
  const [status, setStatus] = useState<"in_progress" | "completed">(
    "in_progress",
  );
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [advancing, setAdvancing] = useState<{ key: string; ids: string[]; stageKey?: string } | null>(null);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const listScroll = useRef(0);
  useEffect(() => {
    const product = initialProductToProduce || initialSelectedProduct;
    if (product) {
      setPreset(product);
      setCreating(true);
    }
  }, [initialProductToProduce, initialSelectedProduct]);
  useEffect(() => {
    if (openNewProductionSignal > 0) {
      setPreset(null);
      setCreating(true);
    }
  }, [openNewProductionSignal]);
  const closeNew = () => {
    setCreating(false);
    setPreset(null);
    onClearInitialProduct?.();
  };
  const groups = useMemo(() => groupActiveProductions(productions, products), [productions, products]);
  const inProgress = groups.length;
  const completed = productions.filter(p => (p.status || 'completed') === 'completed').length;
  const matches = (p: Production) => (type === 'all' || (type === 'intermediate' ? !!p.isIntermediate : !p.isIntermediate)) &&
    (!query || [p.productName, p.productCategory || '', p.notes || '', p.id, ...(p.deductedItems || []).map(d => d.name)].some(value => matchesSearchText(value, query)));
  const names = new Map(products.map(product => [product.id, product.name]));
  const activeName = (p: Production) => names.get(p.productId) || p.productName;
  const filteredGroups = groups.filter(group => group.productions.some(matches)).sort((a, b) =>
    alphabetical.compare(activeName(a.productions[0]), activeName(b.productions[0])) || a.key.localeCompare(b.key));
  const filtered = productions.filter(p => (p.status || 'completed') === 'completed' && matches(p)).sort((a, b) =>
    alphabetical.compare(a.productName, b.productName) ||
    (b.completedAt || b.date).localeCompare(a.completedAt || a.date) || a.id.localeCompare(b.id));
  const advancingProductions = advancing ? productions.filter(p => advancing.ids.includes(p.id) ||
    ((p.productId || p.id) === advancing.key && p.status === 'in_progress')) : [];
  const advance = advancingProductions[0];
  const viewing = productions.find((p) => p.id === viewingId);
  if (creating)
    return (
      <NewProductionPage
        products={products}
        materials={materials}
        presetProduct={preset}
        onClose={closeNew}
        onSave={onSaveProduction}
        onSaveBatch={(batch) => {
          if (onSaveProductions) onSaveProductions(batch);
          else
            batch.forEach((p) =>
              onSaveProduction?.(
                p,
                p.stockTrackingEnabled !== false && p.status !== "in_progress",
              ),
            );
          setStatus(
            batch.some((p) => p.status === "in_progress")
              ? "in_progress"
              : "completed",
          );
          setQuery("");
          setType("all");
          setNotice(
            `${batch.length} ${batch.length === 1 ? "produção registrada" : "produções registradas"}.`,
          );
        }}
      />
    );
  const openRecord = (id: string) => {
    if (!advancing) listScroll.current = window.scrollY;
    setViewingId(id);
    window.scrollTo(0, 0);
  };
  const back = () => {
    if (viewing && advance) {
      setViewingId(null);
      window.scrollTo(0, 0);
      return;
    }
    setAdvancing(null);
    setViewingId(null);
    requestAnimationFrame(() => window.scrollTo(0, listScroll.current));
  };
  const deleteRecord = (record: Production) => {
    if (window.confirm(`Excluir a produção de "${record.productName}" e reverter as movimentações de estoque registradas?`)) {
      onDeleteProduction(record.id, true);
      if (viewingId === record.id) back();
    }
  };
  if (advance || viewing)
    return (
      <section className="liare-production-detail space-y-5">
        <button type="button" onClick={back} className="inline-flex items-center gap-2 text-sm text-[#75665c]">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {viewing && advance ? 'Voltar para as etapas' : 'Voltar para produção'}
        </button>
        {viewing ? (
          <>
            <ViewProductionModal
              production={viewing}
              product={products.find(p => p.id === viewing.productId) || null}
              materials={materials}
              products={products}
              imageUrl={viewing.productImageUrl || products.find(p => p.id === viewing.productId)?.imageUrl}
              onClose={back}
            />
            <details className="rounded-xl border border-[#e5dad1] bg-white px-4 py-3 text-sm">
              <summary className="cursor-pointer text-[#75665c]">Gerenciar registro</summary>
              <button type="button" onClick={() => deleteRecord(viewing)} className="mt-2 min-h-10 text-rose-700 underline">Excluir e estornar</button>
            </details>
          </>
        ) : advance && advancing ? (
          <>
            <StageProgressModal
              key={advancing.key}
              production={advance}
              groupProductions={advancingProductions}
              initialStageKey={advancing.stageKey}
              product={products.find(p => p.id === advance.productId) || null}
              products={products}
              materials={materials}
              onClose={back}
              onAdvanceBatch={advances => {
                onAdvanceProductionStages(advances);
                setNotice('Etapa registrada.');
              }}
            />
            <details className="rounded-xl border border-[#e5dad1] bg-white px-4 py-3 text-sm">
              <summary className="cursor-pointer font-semibold text-[#57493f]">Registros, materiais e observações</summary>
              <ul className="mt-2 divide-y divide-[#eee6de]" aria-label="Registros desta produção">
                {advancingProductions.map(record => <li key={record.id} className="py-2 text-[#75665c]">
                  <p>{formatDate(record.date)} · {formatNumber(productionRemaining(record))} un em produção{record.stockTrackingEnabled === false ? ' · Sem movimentação de estoque' : ''}</p>
                  {record.notes && <p className="mt-1 whitespace-pre-wrap break-words">{record.notes}</p>}
                  <button type="button" onClick={() => openRecord(record.id)} className="mt-1 min-h-10 text-[#a86149] underline">Ver registro completo</button>
                </li>)}
              </ul>
            </details>
          </>
        ) : null}
      </section>
    );
  return (
    <section className="space-y-3 text-[#352f2b] sm:space-y-4" aria-label="Produção">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Produção</h2>

        </div>
        <button
          id="btn-add-production"
          type="button"
          onClick={() => {
            setPreset(null);
            setCreating(true);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-[#352f2b] px-4 py-3 text-sm font-semibold text-white hover:bg-[#57493f]"
        >
          <Plus className="h-4 w-4" />
          Nova produção
        </button>
      </header>
      {notice && (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      )}
      <div
        className="flex flex-wrap gap-6 border-b border-[#e5dad1]"
        role="tablist"
        aria-label="Situação das produções"
      >
        {(
          [
            { id: "in_progress", label: "Em andamento", count: inProgress },
            { id: "completed", label: "Concluídas", count: completed },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            id={`production-tab-${t.id}`}
            role="tab"
            aria-controls="production-list"
            aria-selected={status === t.id}
            type="button"
            onClick={() => {
              setStatus(t.id);
              setNotice("");
            }}
            className={`border-b-2 pb-3 text-sm ${status === t.id ? "border-[#a86149] font-semibold text-[#352f2b]" : "border-transparent text-[#75665c]"}`}
          >
            {t.label}
            <span className="ml-2 rounded bg-[#f1e9e2] px-1.5 py-0.5 text-xs">
              {t.count}
            </span>
          </button>
        ))}
      </div>
      <details className="text-sm text-[#75665c]">
        <summary>Buscar e filtrar produções</summary>
        <div className="mt-3 flex flex-wrap gap-3">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Buscar produção</span>
            <Search className="absolute left-3 top-3 h-4 w-4" />
            <input
              aria-label="Buscar produção"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Produto, material, lote ou observação"
              className="w-full rounded-xl border border-[#e5dad1] bg-white py-2.5 pl-9 pr-3 text-base"
            />
          </label>
          <label>
            <span className="sr-only">Tipo de produção</span>
            <select
              aria-label="Tipo de produção"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="rounded-xl border border-[#e5dad1] bg-white px-3 py-2.5 text-base"
            >
              <option value="all">Todos os tipos</option>
              <option value="final">Produtos finais</option>
              <option value="intermediate">Componentes</option>
            </select>
          </label>
        </div>
      </details>
      <div
        id="production-list"
        role="tabpanel"
        aria-labelledby={`production-tab-${status}`}
        className="space-y-4"
      >
        {!(status === 'in_progress' ? filteredGroups.length : filtered.length) && (
          <div className="rounded-2xl border border-[#e5dad1] bg-white p-8 text-center">
            <h3 className="font-semibold">
              {query || type !== "all"
                ? "Nenhuma produção neste filtro"
                : status === "in_progress"
                  ? "Nenhuma produção em andamento"
                  : "Nenhuma produção concluída"}
            </h3>
            <p className="mt-2 text-sm text-[#75665c]">
              {status === "in_progress"
                ? "Inicie uma produção ou consulte as concluídas."
                : "As produções finalizadas aparecem aqui, com seus registros preservados."}
            </p>
          </div>
        )}
        {status === 'in_progress' && filteredGroups.length > 0 && (
          <ul className="divide-y divide-[#eee6de] overflow-hidden rounded-xl border border-[#e5dad1] bg-white" aria-label="Produções em ordem alfabética">
            {filteredGroups.map(group => {
              const first = group.productions[0];
              const name = activeName(first);
              const open = (stageKey?: string) => {
                listScroll.current = window.scrollY;
                setAdvancing({ key: group.key, ids: group.productions.map(p => p.id), stageKey });
                window.scrollTo(0, 0);
              };
              return <li key={group.key} id={`production-item-${first.id}`} data-production-group={group.key} data-production-list-row>
                <h3>
                  <button type="button" data-advance-production={first.id} onClick={() => open()}
                    aria-label={`Continuar produção de ${name}`} className={`${rowButton} min-h-10 px-3 pt-1 text-sm font-semibold sm:px-4`}>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#75665c]" aria-hidden="true" />
                  </button>
                </h3>
                <p className={group.stages.length ? 'sr-only' : 'px-3 pb-2 text-xs text-[#75665c] sm:px-4'} data-production-remaining>{formatNumber(group.remaining)} un em produção</p>
                {!!group.stages.length && <div className="flex flex-wrap gap-x-1.5 gap-y-1 px-3 pb-2 sm:px-4" aria-label={`Quantidades por etapa de ${name}`}>
                  {group.stages.map(stage => <button key={stage.key} type="button" data-production-stage={stage.key}
                    onClick={() => open(stage.key)}
                    aria-label={`${stage.stageName}: ${formatNumber(stage.quantity)} un${stage.quantity === 0 && stage.pendingQuantity > 0 ? ', aguardando etapa anterior' : ''}`}
                    className={`inline-flex min-h-8 max-w-full flex-wrap items-center gap-x-1.5 rounded-md px-2 py-1 text-left text-xs focus-visible:outline-[#a86149] ${stage.quantity > 0 ? 'bg-[#f7e8df] text-[#6c3c2c]' : 'bg-[#f5f1ed] text-[#65584f]'}`}>
                    <span className="min-w-0 [overflow-wrap:anywhere]">{stage.stageName}</span>
                    <strong className="whitespace-nowrap tabular-nums" data-stage-quantity>{formatNumber(stage.quantity)} un</strong>
                  </button>)}
                </div>}
              </li>;
            })}
          </ul>
        )}
        {status === 'completed' && filtered.length > 0 && (
          <ul className="divide-y divide-[#eee6de] overflow-hidden rounded-xl border border-[#e5dad1] bg-white" aria-label="Produções concluídas em ordem alfabética">
            {filtered.map(record => <li key={record.id} id={`production-item-${record.id}`} data-production-list-row>
              <button type="button" onClick={() => openRecord(record.id)} className={`${rowButton} min-h-14 px-3 py-2 sm:px-4`}>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold [overflow-wrap:anywhere]">{record.productName}</span>
                  <span className="mt-0.5 block text-xs text-[#75665c]">{formatNumber(record.quantityProduced)} un · {formatDate(record.completedAt || record.date)}{record.recordedAsCompleted ? ' · Registrada já concluída' : ''}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-[#75665c]" aria-hidden="true" />
              </button>
            </li>)}
          </ul>
        )}
      </div>
      {status === 'in_progress' && <p className="text-xs text-[#75665c]">
        Os materiais são baixados por etapa. As unidades prontas entram no
        estoque ao concluir a última etapa.
      </p>}
    </section>
  );
}
