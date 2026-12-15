import { makeQuickPurchaseMaterial, readPurchaseDrafts, writePurchaseDrafts, type PurchaseDraft, type QuickMaterialDraft } from '../utils/purchaseDrafts';
import { ModalFrame } from './ModalFrame';
import { localDateString } from '../utils/localDate';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Plus, 
  Search, 
  ShoppingCart, 
  Calendar, 
  Building2, 
  Receipt, 
  Truck, 
  Trash2, 
  Eye, 
  Pencil,
  X, 
  Check, 
  DollarSign, 
  ArrowUpRight 
} from 'lucide-react';
import { Purchase, PurchaseItem, PurchasePayment, PurchaseEditOptions, FinanceData, Material, Supplier, UnitOfMeasure } from '../types';
import { 
  formatCurrency, 
  formatDate, 
  formatNumber, 
  UNIT_SHORT,
  UNIT_LABELS,
  getUnitConversionMultiplier,
  matchesSearchText
} from '../utils/formatters';
import { FinancialAccountSelect } from './FinancialAccountSelect';
import { accountName, cardFirstDueDate, monthlyDueDate } from '../utils/bankAccounts';
import { allocateCents, cents, money, newId } from '../utils/financeLedger';
import { SearchableMaterialCombobox } from './SearchableMaterialCombobox';
import { hasPartialPurchaseReceipt, purchaseFingerprint, purchaseItemId, purchasePaymentState } from '../utils/purchaseEditing';

interface PurchasesViewProps {
  finance?: FinanceData;
  purchases: Purchase[];
  materials: Material[];
  suppliers: Supplier[];
  onSavePurchase: (purchase: Purchase, updateStock: boolean, payment?: PurchasePayment, edit?: PurchaseEditOptions) => void | boolean | Promise<boolean>;
  onReceivePurchase?: (purchase: Purchase, itemIds: string[]) => Promise<boolean>;
  initialPurchaseId?: string | null;
  onDeletePurchase: (id: string) => void;
  onOpenSuppliers?: () => void;
  onQuickSaveMaterial?: (material: Material) => void | boolean | Promise<void | boolean>;
  draftScope?: string;
  openNewPurchaseSignal?: number;
  onCloseQuickDialog?: (notice?: string) => void;
}

export const PurchasesView: React.FC<PurchasesViewProps> = ({
  purchases,
  finance = {version: 1, entries: [], bills: []},
  materials,
  suppliers,
  onSavePurchase,
  onReceivePurchase,
  initialPurchaseId,
  onDeletePurchase,
  onOpenSuppliers,
  onQuickSaveMaterial,
  draftScope = 'offline',
  openNewPurchaseSignal = 0,
  onCloseQuickDialog,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState<string>('all');
  const [isModalOpen, setIsModalOpen] = useState(() => !!onCloseQuickDialog && !initialPurchaseId);
  const [viewingPurchase, setViewingPurchase] = useState<Purchase | null>(() => purchases.find(p => p.id === initialPurchaseId) || null);
  const currentDetails = purchases.find(p => p.id === viewingPurchase?.id);
  const [purchaseToReceive, setPurchaseToReceive] = useState<Purchase | null>(null);
  const finish = (message: string) => {
    if (onCloseQuickDialog) onCloseQuickDialog(message);
    else setNotice(message);
  };
  const closeQuickOr = (close: () => void) => {
    if (onCloseQuickDialog) onCloseQuickDialog();
    else close();
  };
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [notice, setNotice] = useState('');
  const [draftError,setDraftError] = useState('');
  const [drafts,setDrafts] = useState(()=>readPurchaseDrafts(draftScope));
  const [activeDraft,setActiveDraft] = useState<PurchaseDraft | null>(null);
  const visibleDrafts = drafts.filter(draft=>!purchases.some(p=>p.id===draft.id));
  useEffect(() => {
    if (onCloseQuickDialog) return;
    setDrafts(readPurchaseDrafts(draftScope));
    setPurchaseToReceive(null);
    setActiveDraft(null);
    setIsModalOpen(false);
  },[draftScope,onCloseQuickDialog]);
  const saveDraft = async (draft: PurchaseDraft) => {
    const next = [draft,...readPurchaseDrafts(draftScope).filter(row=>row.id!==draft.id)];
    if (!(await writePurchaseDrafts(draftScope,next))) return false;
    setDrafts(next);
    finish('Rascunho salvo neste dispositivo. Nenhum valor ou estoque foi movimentado.');
    setDraftError('');
    setActiveDraft(null);
    setIsModalOpen(false);
    return true;
  };
  const discardDraft = async (id: string, completed = false) => {
    if (!completed && !confirm('Descartar este rascunho de compra?')) return;
    const next=readPurchaseDrafts(draftScope).filter(row=>row.id!==id);
    if (!(await writePurchaseDrafts(draftScope,next))) {
      if (!completed) setDraftError('Não foi possível descartar o rascunho neste dispositivo.');
      return;
    }
    setDrafts(next);
    setDraftError('');
  };
  const editPurchase = (purchase: Purchase) => {
    if (hasPartialPurchaseReceipt(purchase)) return;
    setViewingPurchase(null);
    setEditingPurchase(purchase);
    setActiveDraft(null);
    setIsModalOpen(true);
  };
  const newPurchase = () => { setEditingPurchase(null); setActiveDraft(null); setIsModalOpen(true); };

  useEffect(() => {
    if (openNewPurchaseSignal > 0) newPurchase();
  }, [openNewPurchaseSignal]);

  // Filter purchases
  const filteredPurchases = useMemo(() => {
    return purchases
      .filter((p) => {
        const matchesSearch =
          matchesSearchText(p.supplierName, searchTerm) ||
          (p.invoiceNumber && matchesSearchText(p.invoiceNumber, searchTerm)) ||
          (p.notes && matchesSearchText(p.notes, searchTerm)) ||
          p.items.some((it) => matchesSearchText(it.materialName, searchTerm));

        const matchesSupplier =
          selectedSupplierFilter === 'all' || p.supplierId === selectedSupplierFilter;

        return matchesSearch && matchesSupplier;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [purchases, searchTerm, selectedSupplierFilter]);

  // Aggregate totals
  const totalSpent = filteredPurchases.reduce((acc, p) => acc + p.totalAmount, 0);

  return (
    <div className="space-y-6">
      {!onCloseQuickDialog && <>
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-stone-900 tracking-tight">
            Histórico de Compras de Materiais
          </h2>
          <p className="text-sm text-stone-500 mt-0.5">
            Registre entradas de notas, pedidos com fornecedores e reabastecimento de estoque.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onOpenSuppliers && (
            <button
              type="button"
              onClick={onOpenSuppliers}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-stone-50 text-stone-800 text-sm font-medium rounded-xl border border-stone-200 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Building2 className="w-4 h-4 text-amber-700" />
              <span>Fornecedores</span>
            </button>
          )}

          <button
            id="btn-add-purchase"
            onClick={newPurchase}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-stone-900 hover:bg-stone-800 text-white text-sm font-medium rounded-xl shadow-xs transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            <span>Registrar Compra / NF</span>
          </button>
        </div>
      </div>

      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {draftError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{draftError}</p>}
      {!!visibleDrafts.length && <section aria-label="Rascunhos de compras" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4">
        <h3 className="font-semibold text-stone-900">Rascunhos de compras</h3>
        <p className="text-xs text-stone-600">Salvos neste dispositivo, sem movimentar estoque ou financeiro.</p>
        {visibleDrafts.map(draft=><div key={draft.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white p-3">
          <div><p className="text-sm font-semibold">{suppliers.find(s=>s.id===draft.supplierId)?.name || draft.freeSupplierName || 'Compra sem fornecedor'}</p>
            <p className="text-xs text-stone-600">{draft.date ? formatDate(draft.date) : 'Data a definir'} · {draft.items.length} item(ns){draft.invoiceNumber ? ` · NF ${draft.invoiceNumber}` : ''}</p></div>
          <div className="flex gap-3">
            <button type="button" className="text-sm font-semibold text-amber-900" onClick={()=>{setEditingPurchase(null);setActiveDraft(draft);setIsModalOpen(true);}}>Continuar rascunho</button>
            <button type="button" className="text-sm text-stone-600" onClick={()=>void discardDraft(draft.id)}>Descartar</button>
          </div>
        </div>)}
      </section>}
      {/* Summary banner */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs">
          <span className="text-xs text-stone-500 block uppercase font-medium">
            Total Gasto no Período
          </span>
          <span className="text-2xl font-extrabold text-stone-900 mt-0.5 block">
            {formatCurrency(totalSpent)}
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs">
          <span className="text-xs text-stone-500 block uppercase font-medium">
            Total de Pedidos Registrados
          </span>
          <span className="text-2xl font-bold text-stone-900 mt-0.5 block">
            {filteredPurchases.length}
          </span>
        </div>

        <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-2xs">
          <span className="text-xs text-stone-500 block uppercase font-medium">
            Ticket Médio por Compra
          </span>
          <span className="text-2xl font-bold text-stone-900 mt-0.5 block">
            {filteredPurchases.length > 0
              ? formatCurrency(totalSpent / filteredPurchases.length)
              : 'R$ 0,00'}
          </span>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-4 rounded-xl border border-stone-200 shadow-xs flex flex-col sm:flex-row gap-3 items-center">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" />
          <input
            type="text"
            placeholder="Buscar por fornecedor, NF ou material comprado..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 text-stone-900"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="w-full sm:w-64">
          <select
            value={selectedSupplierFilter}
            onChange={(e) => setSelectedSupplierFilter(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-stone-50 border border-stone-200 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
          >
            <option value="all">Todos os Fornecedores</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Purchases Table / List */}
      {filteredPurchases.length === 0 ? (
        <div className="bg-white rounded-2xl border border-stone-200 p-12 text-center">
          <div className="w-14 h-14 mx-auto rounded-full bg-stone-100 flex items-center justify-center text-stone-400 mb-4">
            <ShoppingCart className="w-7 h-7" />
          </div>
          <h3 className="text-base font-semibold text-stone-900">
            Nenhuma compra encontrada
          </h3>
          <p className="text-sm text-stone-500 max-w-md mx-auto mt-1 mb-5">
            Registre compras de tecidos, zíperes e insumos para manter os custos unitários e estoque sempre atualizados.
          </p>
          <button
            onClick={newPurchase}
            className="inline-flex items-center gap-2 px-4 py-2 bg-stone-900 text-white text-sm font-medium rounded-xl hover:bg-stone-800 transition-colors"
          >
            <Plus className="w-4 h-4 text-amber-400" />
            <span>Registrar Primeira Compra</span>
          </button>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-stone-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-50 border-b border-stone-200 text-xs font-bold text-stone-500 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-4">Fornecedor</th>
                  <th className="py-3 px-4">NF / Doc</th>
                  <th className="py-3 px-4">Itens Comprados</th>
                  <th className="py-3 px-4 text-right">Frete</th>
                  <th className="py-3 px-4 text-right">Valor Total</th>
                  <th className="py-3 px-4 text-center">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {filteredPurchases.map((p) => (
                  <tr key={p.id} className="hover:bg-stone-50/60 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap text-stone-700 font-medium">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-stone-400" />
                        {formatDate(p.date)}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-semibold text-stone-900">
                      <span className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                        {p.supplierName}
                      </span>
                      {purchaseIsPending(p) && (onReceivePurchase ? (
                        <button type="button" aria-haspopup="dialog" title="Registrar recebimento"
                          onClick={() => setPurchaseToReceive(p)}
                          className="mt-0.5 inline-flex min-h-7 items-center rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 underline underline-offset-2 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700">
                          {purchasePendingLabel(p)}
                        </button>
                      ) : <span className="text-xs text-amber-800">{purchasePendingLabel(p)}</span>)}
                      {!p.cancelledAt && hasPartialPurchaseReceipt(p) && <span className="mt-1 block text-xs text-stone-600">
                        {p.items.filter(item => !!item.receivedDate).length} de {p.items.length} itens recebidos
                      </span>}
                      {!p.cancelledAt && p.receivedDate && <span className="text-xs text-green-800">Recebida em {formatDate(p.receivedDate)}</span>}
                    </td>
                    <td className="py-3 px-4 text-stone-500 font-mono text-xs">
                      {p.invoiceNumber || '—'}
                    </td>
                    <td className="py-3 px-4 text-stone-700">
                      <div className="flex flex-wrap gap-1 max-w-md">
                        {p.items.map((it, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center text-xs bg-stone-100 px-2 py-0.5 rounded text-stone-800"
                          >
                            {formatNumber(it.quantity)} {UNIT_SHORT[it.unit]} {it.materialName}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right text-stone-500 whitespace-nowrap">
                      {p.shippingCost > 0 ? formatCurrency(p.shippingCost) : 'Grátis'}
                    </td>
                    <td className="py-3 px-4 text-right font-bold text-stone-900 whitespace-nowrap">
                      {formatCurrency(p.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => setViewingPurchase(p)}
                          className="p-1.5 text-stone-500 hover:text-stone-900 hover:bg-stone-100 rounded-lg transition-colors"
                          title="Ver detalhes"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {!p.cancelledAt && <button type="button" disabled={hasPartialPurchaseReceipt(p)} onClick={() => editPurchase(p)}
                          aria-label={`Editar compra de ${p.supplierName}`} title={hasPartialPurchaseReceipt(p) ? 'Conclua o recebimento para editar a compra' : 'Editar compra'}
                          className="inline-flex items-center gap-1 p-1.5 text-stone-500 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition-colors disabled:opacity-45">
                          <Pencil className="w-4 h-4" /><span className="text-xs">Editar</span>
                        </button>}
                        <button
                          onClick={() => {
                            if (confirm('Deseja excluir este registro de compra?')) {
                              onDeletePurchase(p.id);
                            }
                          }}
                          className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                          title="Excluir"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      </>}

      {/* New Purchase Modal */}
      {isModalOpen && (
        <NewPurchaseModal
          key={editingPurchase?.id || activeDraft?.id || 'new'}
          original={editingPurchase}
          draft={activeDraft}
          onSaveDraft={saveDraft}
          onQuickSaveMaterial={onQuickSaveMaterial}
          isOpen={isModalOpen}
          finance={finance}
          materials={materials}
          suppliers={suppliers}
          onClose={() => closeQuickOr(() => setIsModalOpen(false))}
          onSave={async (p, updateStock, payment, edit) => {
            if (await onSavePurchase(p, updateStock, payment, edit) === false) return false;
            if (!edit && (activeDraft || readPurchaseDrafts(draftScope).some(draft=>draft.id===p.id))) await discardDraft(p.id,true);
            setIsModalOpen(false);
            setEditingPurchase(null);
            setActiveDraft(null);
            finish(edit ? 'Compra atualizada.' : 'Compra registrada.');
            return true;
          }}
        />
      )}

      {purchaseToReceive && onReceivePurchase && (
        <PurchaseReceiptModal
          purchase={purchaseToReceive}
          onClose={() => closeQuickOr(() => setPurchaseToReceive(null))}
          onConfirm={async itemIds => {
            if (!await onReceivePurchase(purchaseToReceive, itemIds)) return false;
            setPurchaseToReceive(null);
            finish('Recebimento registrado. Os itens selecionados entraram no estoque.');
            return true;
          }}
        />
      )}

      {/* Purchase Details Modal */}
      {currentDetails && (
        <PurchaseDetailsModal
          key={currentDetails.id}
          purchase={currentDetails}
          finance={finance}
          onClose={() => closeQuickOr(() => setViewingPurchase(null))}
          onEdit={() => editPurchase(currentDetails)}
          onReceive={onReceivePurchase ? () => {
            setViewingPurchase(null);
            setPurchaseToReceive(currentDetails);
          } : undefined}
        />
      )}
    </div>
  );
};

// ==========================================
// New Purchase Modal
// ==========================================

interface NewPurchaseModalProps {
  original?: Purchase | null;
  draft?: PurchaseDraft | null;
  onSaveDraft: (draft: PurchaseDraft) => Promise<boolean>;
  onQuickSaveMaterial?: (material: Material) => void | boolean | Promise<void | boolean>;

  finance: FinanceData;
  isOpen: boolean;
  materials: Material[];
  suppliers: Supplier[];
  onClose: () => void;
  onSave: (p: Purchase, updateStock: boolean, payment?: PurchasePayment, edit?: PurchaseEditOptions) => boolean | Promise<boolean>;
}

const NewPurchaseModal: React.FC<NewPurchaseModalProps> = ({
  original,
  draft,
  onSaveDraft,
  onQuickSaveMaterial,
  finance,
  materials,
  suppliers,
  onClose,
  onSave,
}) => {
  const [date, setDate] = useState(draft?.date ?? (original?.date || localDateString()));
  const [supplierId, setSupplierId] = useState(draft?.supplierId ?? (original?.supplierId || ''));
  const [freeSupplierName, setFreeSupplierName] = useState(draft?.freeSupplierName ?? (original?.supplierName || ''));
  const [invoiceNumber, setInvoiceNumber] = useState(draft?.invoiceNumber ?? (original?.invoiceNumber || ''));
  const [shippingCost, setShippingCost] = useState(draft?.shippingCost ?? String(original?.shippingCost || 0));
  const [notes, setNotes] = useState(draft?.notes ?? (original?.notes || ''));
  const [awaitingReceipt, setAwaitingReceipt] = useState(draft?.awaitingReceipt ?? original?.awaitingReceipt ?? false);
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState(draft?.expectedDeliveryDate ?? original?.expectedDeliveryDate ?? '');
  const [updateStock, setUpdateStock] = useState(draft?.updateStock ?? original?.stockApplied ?? true);
  const [originalStock, setOriginalStock] = useState(original?.stockApplied === undefined ? '' : String(original.stockApplied));
  const [paymentType, setPaymentType] = useState<PurchaseDraft['paymentType']>(draft?.paymentType ?? (original ? original.paymentPlan?.cardId ? 'card' : original.paymentPlan?.paidNow ? 'paid' : 'later' : 'paid'));
  const [cardId, setCardId] = useState(draft?.cardId ?? (original?.paymentPlan?.cardId || finance.cards?.[0]?.id || ''));
  const [installments, setInstallments] = useState(draft?.installments ?? (original?.paymentPlan?.installments || 1));
  const [busy, setBusy] = useState(false);
  const [purchaseId] = useState(() => original?.id || draft?.id || newId());
  const [operationId] = useState(newId);
  const paymentState = original ? purchasePaymentState(original, finance) : null;
  const selectedCard = finance.cards?.find(card => card.id === cardId);
  const [dueDate, setDueDate] = useState(draft?.dueDate ?? (original?.paymentPlan?.dueDate || original?.date || localDateString()));
  const restoredPayment = useRef(draft ? [draft.paymentType,draft.cardId,draft.date].join('|') : '');
  const closingDay = selectedCard?.closingDay, cardDueDay = selectedCard?.dueDay;
  useEffect(() => {
    if (restoredPayment.current === [paymentType,cardId,date].join('|')) return;
    restoredPayment.current = '';
    if (paymentState?.locked || (original?.date === date && original.paymentPlan?.cardId === cardId)) return;
    if (paymentType === 'card' && closingDay && cardDueDay && date) setDueDate(cardFirstDueDate(date, {closingDay, dueDay: cardDueDay}));
  }, [paymentType, cardId, closingDay, cardDueDay, date, original, paymentState?.locked]);
  const [account, setAccount] = useState(draft?.account ?? (original?.paymentPlan?.account || 'Principal'));

  // Items in this purchase
  const [items, setItems] = useState<PurchaseItem[]>(() => draft?.items ?? (original?.items.map((item, index) => ({ ...item, id: purchaseItemId(original, index) })) || []));

  // Item being added
  const [selectedMatId, setSelectedMatId] = useState(draft?.selectedMatId || '');
  const [qty, setQty] = useState(draft?.qty ?? '1');
  const [pricePaid, setPricePaid] = useState(draft?.pricePaid ?? '');
  const [quickMaterial,setQuickMaterial] = useState<QuickMaterialDraft | null>(draft?.quickMaterial || null);
  const [quickBusy,setQuickBusy] = useState(false);
  const [draftBusy,setDraftBusy] = useState(false);
  const [error,setError] = useState('');
  const [newMaterials,setNewMaterials] = useState<Material[]>([]);
  const allMaterials = useMemo(()=>[...materials,...newMaterials.filter(candidate=>!materials.some(m=>m.id===candidate.id))],[materials,newMaterials]);
  const currentDraft = (): PurchaseDraft => ({id:purchaseId,savedAt:new Date().toISOString(),date,supplierId,freeSupplierName,invoiceNumber,shippingCost,notes,
      updateStock,awaitingReceipt,expectedDeliveryDate,paymentType,cardId,installments,dueDate,account,items,selectedMatId,qty,pricePaid,quickMaterial});
  const snapshot = (value: PurchaseDraft) => JSON.stringify({...value,savedAt:''});
  const initialSnapshot = useRef<string | null>(null);
  if (initialSnapshot.current === null) initialSnapshot.current = snapshot(currentDraft());
  const keepDraft = async () => {
    if (original || busy || quickBusy || draftBusy) return;
    setDraftBusy(true);setError('');
    try {
      if (!await onSaveDraft(currentDraft())) setError('Não foi possível gravar o rascunho. Mantenha a janela aberta e tente novamente.');
    } catch {
      setError('Não foi possível gravar o rascunho. Mantenha a janela aberta e tente novamente.');
    } finally { setDraftBusy(false); }
  };
  const requestClose = () => {
    if (busy || quickBusy || draftBusy) return;
    if (!original && initialSnapshot.current !== snapshot(currentDraft())) { void keepDraft(); return; }
    onClose();
  };
  const createMaterial = async () => {
    if (!quickMaterial || !onQuickSaveMaterial || quickBusy || busy || draftBusy) return;
    setQuickBusy(true);setError('');
    try {
      const material = makeQuickPurchaseMaterial(quickMaterial,`mat_${newId()}`,allMaterials,suppliers.find(s=>s.id===supplierId));
      if (await onQuickSaveMaterial(material) === false) throw new Error('Não foi possível cadastrar o material.');
      setNewMaterials(rows=>[...rows,material]);
      setSelectedMatId(material.id);
      setQuickMaterial(null);
    } catch(failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível cadastrar o material.');
    } finally { setQuickBusy(false); }
  };

  const selectedMat = useMemo(() => {
    return allMaterials.find((m) => m.id === selectedMatId);
  }, [allMaterials, selectedMatId]);
  const baseUnitsPerPackage = selectedMat
    ? (selectedMat.packageQuantity || 1) * getUnitConversionMultiplier(selectedMat.packageUnit || selectedMat.unit, selectedMat.unit)
    : 0;
  const purchasedBaseQuantity = (parseFloat(qty) || 0) * baseUnitsPerPackage;

  const handleAddItem = () => {
    if (!selectedMatId) {
      alert('Selecione um material da lista.');
      return;
    }
    const mat = allMaterials.find((m) => m.id === selectedMatId);
    if (!mat) return;

    const parsedQty = parseFloat(qty);
    const parsedPrice = parseFloat(pricePaid);

    if (isNaN(parsedQty) || parsedQty <= 0) {
      alert('Informe uma quantidade válida.');
      return;
    }
    if (isNaN(parsedPrice) || parsedPrice < 0) {
      alert('Informe o valor pago.');
      return;
    }

    const newItem: PurchaseItem = {
      id: newId(),
      materialId: mat.id,
      materialName: mat.name,
      quantity: parsedQty,
      unit: mat.packageUnit || mat.unit,
      packagePrice: parsedPrice,
      totalPrice: parsedPrice,
    };

    setItems([...items, newItem]);
    setSelectedMatId('');
    setQty('1');
    setPricePaid('');
  };

  const handleRemoveItem = (index: number) => {
    setItems(items.filter((_, idx) => idx !== index));
  };

  const itemsTotal = items.reduce((acc, it) => acc + it.totalPrice, 0);
  const parsedShipping = parseFloat(shippingCost) || 0;
  const totalAmount = itemsTotal + parsedShipping;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || draftBusy || quickBusy) return;
    if (quickMaterial) { setError('Conclua ou feche o cadastro rápido antes de registrar a compra.'); return; }
    if (selectedMatId || pricePaid.trim() || qty !== '1') { setError('Adicione o material que está em preenchimento ou limpe essa linha antes de registrar.'); return; }
    setError('');
    if (original && originalStock === '') { alert('Confirme se o estoque da compra original já foi registrado.'); return; }
    if (paymentType === 'card' && !selectedCard) { alert('Selecione um cartão cadastrado.'); return; }
    if (items.length === 0) {
      alert('Adicione pelo menos um item à compra.');
      return;
    }

    const sup = suppliers.find((s) => s.id === supplierId);
    const supplierName = sup ? sup.name : (freeSupplierName.trim() || 'Fornecedor Avulso');

    const purchase: Purchase = {
      ...original,
      id: purchaseId,
      date,
      supplierId: supplierId || undefined,
      supplierName,
      invoiceNumber: invoiceNumber.trim() || undefined,
      items,
      shippingCost: parsedShipping,
      totalAmount,
      notes: notes.trim() || undefined,
      awaitingReceipt: awaitingReceipt || (original?.receivedDate ? false : undefined),
      expectedDeliveryDate: awaitingReceipt ? expectedDeliveryDate || undefined : original?.expectedDeliveryDate,
      createdAt: original?.createdAt || localDateString(),
    };

    setBusy(true);
    try { await onSave(purchase, updateStock && !awaitingReceipt, {paidNow: paymentType === 'paid', dueDate, account, ...(paymentType === 'card' ? {cardId} : {}), installments: paymentType === 'paid' ? 1 : installments},
      original ? { operationId, expectedFingerprint: purchaseFingerprint(original), originalStockApplied: originalStock === 'true' } : undefined); }
    catch (failure) { alert(failure instanceof Error ? failure.message : 'Não foi possível salvar a compra.'); }
    finally { setBusy(false); }
  };

  return (
    <ModalFrame onClose={requestClose} className="liare-form-dialog fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-stone-200 shadow-xl w-full max-w-2xl my-4 max-h-[calc(100vh-2rem)] overflow-y-auto">
        {/* Modal Header */}
        <div className="liare-modal-header flex items-center justify-between px-6 py-4 border-b border-stone-200 bg-stone-50">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-700 flex items-center justify-center">
              <ShoppingCart className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-stone-900 text-lg">
              {original ? 'Editar compra' : 'Registrar Compra de Materiais'}
            </h3>
          </div>
          <button aria-label="Fechar janela" type="button" onClick={requestClose} className="p-1 text-stone-400 hover:text-stone-700">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="liare-modal-body p-6 space-y-5 text-stone-900">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="purchase-date" className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                Data da Compra *
              </label>
              <input
                id="purchase-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                Fornecedor
              </label>
              <select
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
              >
                <option value="">Selecione ou Avulso</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              {!supplierId && (
                <input
                  type="text"
                  aria-label="Nome do fornecedor avulso"
                  placeholder="Nome do fornecedor (opcional)"
                  value={freeSupplierName}
                  onChange={(event) => setFreeSupplierName(event.target.value)}
                  className="mt-2 w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                NF / Recibo / Pedido
              </label>
              <input
                type="text"
                placeholder="Ex: NF-4081"
                aria-label="Número da nota fiscal"
              value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
              />
            </div>
          </div>

          {/* Add item to purchase box */}
          <div className="bg-stone-50 p-4 rounded-xl border border-stone-200 space-y-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-stone-800 uppercase tracking-wider">
                Adicionar Itens da Nota / Pedido
              </h4>
              <span className="text-[11px] text-stone-500">
                {materials.length} materiais cadastrados no ateliê
              </span>
            </div>

            {/* Searchable Material Combobox */}
            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-stone-700">Material Comprado <span className="text-rose-500">*</span></label>
                {onQuickSaveMaterial && <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900"
                  onClick={()=>{setQuickMaterial({name:'',category:'',unit:'un'});setError('');}} disabled={!!quickMaterial || quickBusy}> <Plus className="h-4 w-4" />Novo material</button>}
              </div>
              <SearchableMaterialCombobox
                materials={allMaterials}
                selectedMaterialId={selectedMatId}
                onSelectMaterial={(mat) => {
                  if (mat) {
                    setSelectedMatId(mat.id);
                    const currentQty = parseFloat(qty) || 1;
                    setPricePaid((mat.packagePrice * currentQty).toFixed(2));
                  } else {
                    setSelectedMatId('');
                    setPricePaid('');
                  }
                }}
                placeholder="Comece a digitar o nome do material (ex: cera, pavio, rótulo, essência, pote)..."
              />
            </div>

            {quickMaterial && <fieldset className="space-y-2 rounded-xl border border-amber-200 bg-white p-3" onKeyDown={e=>{
              if (e.key==='Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); void createMaterial(); }
            }}>
              <legend className="px-1 text-xs font-bold text-amber-900">Cadastro rápido de material</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                <label className="text-xs font-semibold">Nome do material
                  <input aria-label="Nome do novo material" className="mt-1 w-full rounded-lg border border-stone-300 p-2 text-sm" value={quickMaterial.name}
                    onChange={e=>setQuickMaterial({...quickMaterial,name:e.target.value})} />
                </label>
                <label className="text-xs font-semibold">Categoria (opcional)
                  <input aria-label="Categoria do novo material" list="purchase-material-categories" placeholder="Outros" className="mt-1 w-full rounded-lg border border-stone-300 p-2 text-sm"
                    value={quickMaterial.category} onChange={e=>setQuickMaterial({...quickMaterial,category:e.target.value})} />
                  <datalist id="purchase-material-categories">{[...new Set(allMaterials.map(m=>m.category).filter(Boolean))].sort().map(c=><option key={c} value={c}/>)}</datalist>
                </label>
                <label className="text-xs font-semibold">Unidade de compra
                  <select aria-label="Unidade do novo material" className="mt-1 w-full rounded-lg border border-stone-300 bg-white p-2 text-sm" value={quickMaterial.unit}
                    onChange={e=>setQuickMaterial({...quickMaterial,unit:e.target.value as UnitOfMeasure})}>
                    {Object.entries(UNIT_LABELS).map(([id,label])=><option value={id} key={id}>{label}</option>)}
                  </select>
                </label>
              </div>
              <p className="text-xs text-stone-600">O material é cadastrado com estoque zero. Preencha a quantidade e o valor nesta compra.</p>
              <div className="flex flex-wrap gap-3">
                <button type="button" className="rounded-lg bg-amber-900 px-3 py-2 text-xs font-semibold text-white" disabled={quickBusy || draftBusy}
                  onClick={()=>void createMaterial()}>{quickBusy ? 'Cadastrando...' : 'Cadastrar e selecionar'}</button>
                <button type="button" className="text-xs font-semibold text-stone-700" disabled={quickBusy}
                  onClick={()=>{setQuickMaterial(null);setError('');}}>Fechar cadastro rápido</button>
              </div>
            </fieldset>}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-1">
              <div className="sm:col-span-4">
                <label htmlFor="purchase-quantity" className="block text-[11px] font-medium text-stone-600 mb-1">
                  Quantidade Comprada
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    id="purchase-quantity"
                    value={qty}
                    onChange={(e) => {
                      const newQty = e.target.value;
                      setQty(newQty);
                      if (selectedMat) {
                        const parsed = parseFloat(newQty);
                        if (!isNaN(parsed) && parsed > 0) {
                          setPricePaid((selectedMat.packagePrice * parsed).toFixed(2));
                        }
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
                  />
                  {selectedMat && (
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-stone-500 pointer-events-none">
                      {UNIT_SHORT[selectedMat.packageUnit] || selectedMat.packageUnit}
                    </span>
                  )}
                </div>
              </div>

              <div className="sm:col-span-4">
                <label htmlFor="purchase-item-total" className="block text-[11px] font-medium text-stone-600 mb-1">
                  Valor total deste item (R$) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-stone-400">
                    R$
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    id="purchase-item-total"
                    value={pricePaid}
                    onChange={(e) => setPricePaid(e.target.value)}
                    placeholder="0,00"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900 font-semibold"
                  />
                </div>
              </div>

              <div className="sm:col-span-4">
                <button
                  type="button"
                  id="btn-insert-purchase-item"
                  onClick={handleAddItem}
                  className="w-full py-2 bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition-all"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-400" />
                  <span>Inserir Item</span>
                </button>
              </div>
            </div>

            {selectedMat && (
              <div className="text-[11px] text-stone-500 bg-amber-50/50 rounded-lg p-2.5 border border-amber-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span>
                  Conversão para estoque: 1 {selectedMat.packageUnit || selectedMat.unit} = {formatNumber(baseUnitsPerPackage)} {UNIT_SHORT[selectedMat.unit]}.
                  {purchasedBaseQuantity > 0 && (
                    <strong className="text-amber-900 ml-1">
                      {awaitingReceipt ? "Ao receber, entrarão" : "Entrarão"} +{formatNumber(purchasedBaseQuantity)} {UNIT_SHORT[selectedMat.unit]} no estoque.
                    </strong>
                  )}
                </span>
                {parseFloat(pricePaid) > 0 && purchasedBaseQuantity > 0 && (
                  <span className="font-semibold text-stone-700">
                    Custo por {UNIT_SHORT[selectedMat.unit]}: {(parseFloat(pricePaid) / purchasedBaseQuantity).toLocaleString('pt-BR', {
                      style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4,
                    })}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Items List */}
          {items.length > 0 && (
            <div className="border border-stone-200 rounded-xl overflow-hidden text-xs">
              <table className="w-full text-left">
                <thead className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                  <tr>
                    <th className="py-2 px-3">Item</th>
                    <th className="py-2 px-3 text-right">Qtd</th>
                    <th className="py-2 px-3 text-right">Valor</th>
                    <th className="py-2 px-3 text-center">Remover</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 font-medium text-stone-900">{it.materialName}
                        {it.receivedDate && <span className="block text-xs text-green-800">Recebido em {formatDate(it.receivedDate)}</span>}
                      </td>
                      <td className="py-2 px-3 text-right text-stone-600"><input aria-label={`Quantidade do item ${idx + 1}`} type="number" min="0.0001" step="any" value={it.quantity || ''}
                        onChange={event => setItems(previous => previous.map((item, index) => index === idx ? { ...item, quantity: Number(event.target.value) } : item))}
                        className="w-20 rounded-lg border border-stone-300 bg-white p-2 text-right" /> {it.unit}</td>
                      <td className="py-2 px-3 text-right font-bold text-stone-900"><input aria-label={`Valor do item ${idx + 1}`} type="number" min="0" step="0.01" value={it.totalPrice}
                        onChange={event => setItems(previous => previous.map((item, index) => index === idx ? { ...item, totalPrice: Number(event.target.value), packagePrice: Number(event.target.value) } : item))}
                        className="w-24 rounded-lg border border-stone-300 bg-white p-2 text-right" /></td>
                      <td className="py-2 px-3 text-center">
                        <button
                          type="button"
                          aria-label={`Remover item ${idx + 1}`}
                          onClick={() => handleRemoveItem(idx)}
                          className="text-stone-400 hover:text-rose-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(selectedMatId || pricePaid.trim() || qty !== '1') && <button type="button" className="text-xs font-semibold text-stone-700 underline"
            onClick={()=>{setSelectedMatId('');setQty('1');setPricePaid('');setError('');}}>Limpar item em preenchimento</button>}
          {/* Shipping and Totals */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div>
              <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
                Valor do Frete (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                aria-label="Valor do frete"
                value={shippingCost}
                onChange={(e) => setShippingCost(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
              />
            </div>

            <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 text-right">
              <span className="text-xs text-amber-900 font-semibold block">
                Valor Total da Compra:
              </span>
              <span className="text-xl font-black text-stone-900">
                {formatCurrency(totalAmount)}
              </span>
            </div>
          </div>

          {original && original.stockApplied === undefined && <label className="block rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
            O estoque da compra original já foi registrado?
            <select required aria-label="Estoque da compra original" value={originalStock} onChange={event => setOriginalStock(event.target.value)} className="mt-2 w-full rounded-lg border bg-white p-2">
              <option value="">Selecione</option><option value="true">Sim, já entrou no estoque</option><option value="false">Não entrou no estoque</option>
            </select>
          </label>}
          {(!original || awaitingReceipt) && <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
            {original ? <p className="text-sm font-semibold text-amber-900">Aguardando entrega</p> :
              <label className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <input type="checkbox" checked={awaitingReceipt} onChange={event => setAwaitingReceipt(event.target.checked)} />
                Deixar aguardando entrega
              </label>}
            {awaitingReceipt && <>
              <label className="block text-sm">Previsão de entrega (opcional)
                <input type="date" aria-label="Previsão de entrega" value={expectedDeliveryDate} onChange={event => setExpectedDeliveryDate(event.target.value)}
                  className="mt-1 w-full rounded-lg border bg-white p-2" />
              </label>
              <p className="text-xs text-amber-900">A compra fica registrada no financeiro. Os materiais só entram no estoque quando você confirmar que chegaram.</p>
            </>}
          </div>}
          {!awaitingReceipt && <div className="flex items-center gap-2 pt-1">
            <input
              id="chk-update-stock"
              type="checkbox"
              checked={updateStock}
              onChange={(e) => setUpdateStock(e.target.checked)}
              className="w-4 h-4 rounded text-stone-900 focus:ring-stone-900 border-stone-300 cursor-pointer"
            />
            <label htmlFor="chk-update-stock" className="text-xs font-medium text-stone-700 cursor-pointer">
              {original ? 'Considerar esta compra no estoque (ajustar apenas a diferença)' : 'Somar automaticamente as quantidades compradas ao estoque atual dos materiais'}
            </label>
          </div>}

          {paymentState?.legacy ? <p className="rounded-xl border bg-stone-50 p-4 text-sm">Esta compra antiga não possui um plano de pagamento registrado. A edição atualiza a compra e o estoque; não cria pagamentos ou parcelas.</p> : <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-4">
            {paymentState?.locked && <p className="text-sm text-stone-600">Os pagamentos já registrados serão mantidos. Uma diferença no total ajusta o saldo a pagar.</p>}
            {original && paymentState?.automaticPayment && <p className="text-sm text-stone-600">O pagamento à vista será corrigido junto com o total da compra.</p>}
            <fieldset disabled={paymentState?.locked} className="space-y-3 disabled:opacity-70">
            <label className="block text-sm font-semibold">Pagamento<select aria-label="Pagamento da compra" className="mt-1 w-full rounded-xl border bg-white p-2.5 text-base" value={paymentType} onChange={event => {setPaymentType(event.target.value as PurchaseDraft['paymentType']); if(event.target.value === 'paid')setInstallments(1);}}><option value="paid">Já paguei à vista</option><option value="later">Pagar depois / boleto</option><option value="card">Cartão de crédito</option></select></label>
            {paymentType === 'paid' ? <label className="block text-sm">Conta de saída<FinancialAccountSelect required finance={finance} className="mt-1 w-full rounded-xl border bg-white p-2.5 text-base" value={account} onChange={setAccount}/></label> : <>
              {paymentType === 'card' && <label className="block text-sm">Cartão<select required aria-label="Cartão da compra" className="mt-1 w-full rounded-xl border bg-white p-2.5 text-base" value={cardId} onChange={event=>setCardId(event.target.value)}><option value="">Selecione o cartão</option>{finance.cards?.map(card=><option key={card.id} value={card.id}>{card.name}</option>)}</select>{!finance.cards?.length && <span className="mt-1 block text-xs text-stone-500">Cadastre em Financeiro → Contas e cartões.</span>}</label>}
              <div className="grid grid-cols-2 gap-3"><label className="text-sm">Número de parcelas<input aria-label="Número de parcelas" required type="number" min="1" max="36" step="1" className="mt-1 w-full rounded-xl border bg-white p-2.5 text-base" value={installments || ''} onChange={event=>setInstallments(Number(event.target.value))}/></label><label className="text-sm">Primeiro vencimento<input aria-label="Primeiro vencimento" required type="date" className="mt-1 w-full rounded-xl border bg-white p-2.5 text-base" value={dueDate} onChange={event=>setDueDate(event.target.value)}/></label></div>
              {!paymentState?.locked && totalAmount > 0 && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) && Number.isInteger(installments) && installments >= 1 && installments <= 36 && <details className="rounded-xl border bg-white p-3" open><summary className="cursor-pointer text-sm font-medium">{installments === 1 ? 'Pagamento à vista no vencimento' : `${installments} parcelas · total ${formatCurrency(totalAmount)}`}</summary><div className="mt-2 space-y-1">{allocateCents(cents(totalAmount), Array(installments).fill(1)).map((value,index)=><div key={index} className="flex justify-between text-sm"><span>{index+1}/{installments} · {formatDate(index === 0 ? dueDate : monthlyDueDate(dueDate,index,paymentType === 'card' ? selectedCard?.dueDay : undefined))}</span><strong>{formatCurrency(money(value))}</strong></div>)}</div></details>}
              <p className="text-xs text-stone-500">{paymentType === 'card' ? 'As parcelas entram nas faturas; a conta bancária só muda ao registrar o pagamento.' : 'As parcelas ficam em A pagar até você registrar os pagamentos.'}</p>
            </>}
            </fieldset>
            <p className="text-xs text-stone-500">Custo da última compra usado na receita; custo médio mantido para o estoque.</p>
          </div>}
          {/* Notes */}
          <div>
            <label className="block text-xs font-bold text-stone-700 uppercase tracking-wider mb-1">
              Observações da Compra
            </label>
            <input
              type="text"
              placeholder="Ex: Pagamento via Pix; tecidos para a coleção outono..."
              aria-label="Observações da compra"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 text-stone-900"
            />
          </div>

          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
          {/* Footer */}
          <div className="flex flex-wrap justify-end gap-3 pt-3 border-t border-stone-200">
            {!original && <button type="button" disabled={busy || draftBusy || quickBusy} onClick={()=>void keepDraft()} className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900">
              {draftBusy ? 'Guardando...' : 'Salvar rascunho'}
            </button>}

            <button
              type="button"
              onClick={requestClose}
              className="px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 rounded-xl"
            >
              {original ? 'Cancelar' : 'Fechar'}
            </button>
            <button
              type="submit"
              disabled={busy || draftBusy || quickBusy}
              className="px-5 py-2 text-sm font-medium bg-stone-900 hover:bg-stone-800 text-white rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4 text-amber-400" />
              <span>{busy ? 'Salvando…' : original ? 'Salvar alterações' : 'Salvar Compra'}</span>
            </button>
          </div>
        </form>
      </div>
    </ModalFrame>
  );
};

const purchaseIsPending = (purchase: Purchase) => !purchase.cancelledAt && !!purchase.awaitingReceipt && !purchase.stockApplied;
const purchasePendingLabel = (purchase: Purchase) =>
  purchase.expectedDeliveryDate && purchase.expectedDeliveryDate < localDateString() ? 'Entrega atrasada' : 'Aguardando entrega';

const PurchaseReceiptModal: React.FC<{ purchase: Purchase; onClose: () => void; onConfirm: (itemIds: string[]) => Promise<boolean> }> = ({
  purchase, onClose, onConfirm,
}) => {
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const pendingIds = purchase.items.flatMap((item, index) => item.receivedDate ? [] : [purchaseItemId(purchase, index)]);
  const allMarked = pendingIds.length > 0 && selected.length === pendingIds.length;
  const close = () => { if (!busyRef.current) onClose(); };
  const confirmReceipt = async () => {
    if (busyRef.current || !selected.length) return;
    busyRef.current = true;
    setBusy(true);
    setFailed(false);
    try {
      if (!await onConfirm(selected)) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <ModalFrame onClose={close} className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/60 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xl">
        <div className="liare-modal-header border-b border-stone-100 px-5 py-4">
          <h3 className="text-lg font-bold text-stone-900">Registrar recebimento</h3>
        </div>
        <div className="liare-modal-body space-y-3 px-5 py-4 text-sm text-stone-700">
          <p className="font-semibold text-stone-900">{purchase.supplierName} · {formatDate(purchase.date)} · {formatCurrency(purchase.totalAmount)}</p>
          {purchase.invoiceNumber && <p>NF / pedido: {purchase.invoiceNumber}</p>}
          <p>Marque só os itens que chegaram neste pacote.</p>
          <fieldset disabled={busy} className="space-y-2">
            <legend className="sr-only">Itens da compra</legend>
            {pendingIds.length > 1 && <label className="flex min-h-10 cursor-pointer items-center gap-3 px-1 font-semibold">
              <input type="checkbox" checked={allMarked} onChange={event => setSelected(event.target.checked ? pendingIds : [])} />
              Marcar todos os pendentes
            </label>}
            {purchase.items.map((item, index) => {
              const id = purchaseItemId(purchase, index);
              const label = `${formatNumber(item.quantity)} ${UNIT_SHORT[item.unit]} · ${item.materialName}`;
              return item.receivedDate ? (
                <div key={id} className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2">
                  <p>{label}</p><p className="text-xs font-semibold text-green-800">Recebido em {formatDate(item.receivedDate)}</p>
                </div>
              ) : (
                <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-stone-200 px-3 py-2">
                  <input type="checkbox" checked={selected.includes(id)} onChange={event => {
                    const checked = event.target.checked;
                    setSelected(previous => checked ? [...previous, id] : previous.filter(value => value !== id));
                  }} />
                  {label}
                </label>
              );
            })}
          </fieldset>
          <p>Só os itens marcados entram no estoque. A fatura não muda.</p>
          {failed && <p role="alert" className="text-rose-800">Não foi possível registrar o recebimento. Confira o status no histórico antes de tentar de novo.</p>}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
          <button type="button" autoFocus onClick={close} disabled={busy} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium">Voltar</button>
          <button type="button" onClick={() => void confirmReceipt()} disabled={busy || !selected.length} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {busy ? 'Registrando…' : 'Confirmar recebimento'}
          </button>
        </div>
      </div>
    </ModalFrame>
  );
};

// Details Modal
const PurchaseDetailsModal: React.FC<{ purchase: Purchase; finance: FinanceData; onClose: () => void; onEdit: () => void; onReceive?: () => void }> = ({
  purchase,
  finance,
  onClose,
  onEdit,
  onReceive,
}) => {
  const pending = purchaseIsPending(purchase);
  return (
    <ModalFrame onClose={onClose} className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200 shadow-xl w-full max-w-lg overflow-hidden">
        <div className="liare-modal-header px-6 py-4 bg-stone-900 text-white flex items-center justify-between">
          <h3 className="font-bold text-base flex items-center gap-2">
            <Receipt className="w-5 h-5 text-amber-400" />
            Detalhes da Compra
          </h3>
          <button aria-label="Fechar janela" type="button" onClick={onClose} className="text-stone-400 hover:text-white p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="liare-modal-body p-6 space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3 pb-3 border-b border-stone-200">
            <div>
              <span className="text-stone-500 block">Data:</span>
              <span className="font-semibold text-stone-900 text-sm">{formatDate(purchase.date)}</span>
            </div>
            <div>
              <span className="text-stone-500 block">Fornecedor:</span>
              <span className="font-semibold text-stone-900 text-sm">{purchase.supplierName}</span>
            </div>
            <div>
              <span className="text-stone-500 block">Nota / Recibo:</span>
              <span className="font-mono text-stone-700">{purchase.invoiceNumber || 'Não informado'}</span>
            </div>
            <div>
              <span className="text-stone-500 block">Frete:</span>
              <span className="font-semibold text-stone-900">{formatCurrency(purchase.shippingCost)}</span>
            </div>
          </div>

          <div>
            <h5 className="font-bold text-stone-900 uppercase tracking-wider text-[11px] mb-2">
              Itens Comprados
            </h5>
            <div className="border border-stone-200 rounded-lg overflow-hidden">
              <table className="w-full text-left">
                <thead className="bg-stone-50 border-b border-stone-200 font-semibold text-stone-600">
                  <tr>
                    <th className="py-2 px-3">Material</th>
                    <th className="py-2 px-3 text-right">Qtd</th>
                    <th className="py-2 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {purchase.items.map((it, idx) => (
                    <tr key={idx}>
                      <td className="py-2 px-3 font-medium text-stone-900">{it.materialName}
                        {it.receivedDate && <span className="block text-xs text-green-800">Recebido em {formatDate(it.receivedDate)}</span>}
                      </td>
                      <td className="py-2 px-3 text-right text-stone-600">{formatNumber(it.quantity)} {it.unit}</td>
                      <td className="py-2 px-3 text-right font-bold text-stone-900">{formatCurrency(it.totalPrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-stone-50 p-3 rounded-lg border border-stone-200 flex justify-between items-center">
            <span className="font-bold text-stone-900 text-sm">Total da compra:</span>
            <span className="text-lg font-black text-stone-900">{formatCurrency(purchase.totalAmount)}</span>
          </div>

          {pending && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {purchasePendingLabel(purchase)}
            {purchase.expectedDeliveryDate ? ` · Previsão: ${formatDate(purchase.expectedDeliveryDate)}` : ' · Sem previsão'}
          </p>}
          {!purchase.cancelledAt && purchase.receivedDate && <p className="text-sm font-semibold text-green-800">Recebida em {formatDate(purchase.receivedDate)}</p>}
          {purchase.paymentPlan && <p className="rounded-xl border bg-stone-50 p-3 text-sm">{purchase.paymentPlan.cardId ? `Cartão ${finance.cards?.find(card=>card.id===purchase.paymentPlan?.cardId)?.name || 'cadastrado'}` : purchase.paymentPlan.paidNow ? `Pago pela conta ${accountName(finance,purchase.paymentPlan.account)}` : 'A pagar'} · {purchase.paymentPlan.installments || 1} parcela(s){!purchase.paymentPlan.paidNow && ` · Primeiro vencimento: ${formatDate(purchase.paymentPlan.dueDate)}`}</p>}
          {purchase.notes && (
            <div className="text-stone-600">
              <span className="font-semibold block">Observações:</span>
              <p>{purchase.notes}</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 px-6 py-3 bg-stone-50 border-t border-stone-200">
          {pending && onReceive && <button type="button" onClick={onReceive}
            className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">
            Registrar recebimento
          </button>}
          {hasPartialPurchaseReceipt(purchase) && !purchase.cancelledAt && <p className="w-full text-right text-xs text-stone-600">Conclua o recebimento para editar a compra.</p>}
          {!purchase.cancelledAt && !hasPartialPurchaseReceipt(purchase) && <button type="button" onClick={onEdit} className="mr-2 rounded-lg border border-stone-300 px-4 py-1.5 text-xs font-medium text-stone-800">Editar compra</button>}
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-stone-900 text-white rounded-lg hover:bg-stone-800"
          >
            Fechar
          </button>
        </div>
      </div>
    </ModalFrame>
  );
};
