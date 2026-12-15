import { applyWixOrderCommand, type WixOrderCommand, type WixOrderOperationsSettings } from './wixStockReservations';
import { isValidLinePromotion } from './orderLinePromotion';
import { clearReservations, combineComponents, kitLineFields, kitSignature, pickKit, reserveLine, stockReservations, validPackaging } from './configurableKits';
import type { CreditCard, Customer, DeliveryEvent, FinancialAccount, FinanceBill, FinanceData, FinanceEntry, Material, Product, Production, Purchase, PurchasePayment, Sale, SaleItem, StockMovement } from '../types';
import { automaticStockMovements, planAutomaticConsumption, validateAutomaticManufacturing } from './automaticManufacturing';
import { cardFirstDueDate, financialAccounts, monthlyDueDate } from './bankAccounts';
import { applyReceiptFee } from './receiptFees';
import { applyConsignmentStockCommand, consignmentLots, consignmentFingerprint, type ConsignmentStockCommand } from './consignments';
import { getUnitConversionMultiplier } from './formatters';
import { cascadeRecalculateAllProducts, recalculateProductPricing } from './storage';
import { getProductFinancialSplit, getSaleItemFinancialSplit } from './financials';
import { orderQuantityFingerprint, quantityCorrections, type OrderQuantityCorrectionOptions } from './orderQuantityCorrection';
import { localDateString } from './localDate';
import { correctPurchaseStock, hasPartialPurchaseReceipt, preservePurchaseUnits, purchaseCostItems, purchaseFingerprint, purchaseItemId, purchasePaymentState } from './purchaseEditing';

export const emptyFinance = (): FinanceData => ({ version: 1, entries: [], bills: [] });
export const cents = (value: number) => Math.round((Number.isFinite(value) ? value : 0) * 100);
export const money = (value: number) => value / 100;
export const newId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2)}`;
export const orderItems = (sale: Sale): SaleItem[] => sale.items?.length ? sale.items : [{ id: `legacy_${sale.id}`, productId: sale.productId, productName: sale.productName, quantity: sale.quantity, unitPrice: sale.unitPrice, unitCost: sale.quantity ? sale.totalCost / sale.quantity : sale.unitCost, totalCost: sale.totalCost }];
export const isActiveOrder = (sale: Sale) => sale.commercialStatus !== 'cancelled' && sale.commercialStatus !== 'draft';
export const legacyPaid = (sale: Sale) => sale.legacyPaidCents ?? (sale.financialTracking ? 0 : Math.max(0, cents(sale.amountPaid ?? (sale.paymentStatus === 'pago' ? sale.totalRevenue : 0))));
export function migrateFinanceOrder(sale: Sale): Sale {
  return { ...sale, financialTracking: true, legacyDeliveryDate: sale.legacyDeliveryDate || (!sale.deliveryHistory?.length && sale.deliveryStatus==='entregue' ? sale.deliveryActualDate || sale.date : undefined), legacyPaidCents: legacyPaid(sale), items: orderItems(sale).map((it, i) => ({ ...it, id: it.id || `${sale.id}_line_${i}`, deliveredQuantity: it.deliveredQuantity ?? it.stockConsumedQuantity ?? (sale.deliveryStatus === 'entregue' ? it.quantity : 0) })) };
}
export function activeEntries(finance: FinanceData): FinanceEntry[] {
  const reversed = new Set(finance.entries.filter(e => e.kind === 'reversal').map(e => e.referenceId));
  return finance.entries.filter(e => e.kind !== 'reversal' && !reversed.has(e.id));
}
export function creditEffect(e: FinanceEntry): number {
  if (e.kind === 'receipt') return e.amountCents - (e.allocatedCents || 0);
  if (['credit_grant', 'credit_opening', 'credit_release'].includes(e.kind)) return e.amountCents;
  if (['credit_use', 'credit_refund'].includes(e.kind)) return -e.amountCents;
  return 0;
}
export const creditBalance = (finance: FinanceData, customerId: string) => activeEntries(finance).filter(e => e.customerId === customerId).reduce((sum, e) => sum + creditEffect(e), 0);
export const grantedCreditBalance = (finance: FinanceData, customerId: string) => activeEntries(finance).filter(e=>e.customerId===customerId).reduce((sum,e)=>sum+(e.kind==='credit_grant'?e.amountCents:e.kind==='credit_release'?e.concessionCents||0:e.kind==='credit_use'?-(e.concessionCents||0):0),0);
export function validateFinanceData(finance: FinanceData, stockMovements: StockMovement[] = []): void {
  for (const location of finance.consignmentLocations || []) consignmentLots(stockMovements,location.id);
  for(const customerId of new Set(finance.entries.map(e=>e.customerId).filter(Boolean))) {
    if(creditBalance(finance,customerId!)<0)throw new Error('Há uso de crédito conflitante entre aparelhos. O saldo da nuvem foi preservado; confira os movimentos pendentes.');
  }
}
export function orderPaid(sale: Sale, finance: FinanceData): number {
  return legacyPaid(sale) + activeEntries(finance).filter(e => e.saleId === sale.id).reduce((sum, e) => sum + (e.kind === 'receipt' ? e.allocatedCents || 0 : e.kind === 'credit_use' ? e.amountCents : ['refund', 'credit_release'].includes(e.kind) ? -e.amountCents : 0), 0);
}
export const orderTotal = (sale: Sale) => Math.max(0,cents(sale.totalRevenue)-(sale.returnAdjustmentCents||0)-(sale.consignmentCommissionCents||0));
export const orderBalance = (sale: Sale, finance: FinanceData) => Math.max(0, orderTotal(sale) - orderPaid(sale, finance));
export function projectOrder(sale: Sale, finance: FinanceData): Sale {
  const paid = orderPaid(sale, finance), due = orderBalance(sale, finance);
  return { ...sale, amountPaid: money(paid), paymentStatus: due === 0 ? 'pago' : 'pendente_pagamento', paymentLabel: sale.commercialStatus === 'cancelled' ? 'Cancelado' : due === 0 ? 'Quitado' : paid > 0 ? 'Parcialmente pago' : 'Não pago' };
}
export function cashEffect(entry: FinanceEntry, finance: FinanceData): number {
  if (entry.kind === 'reversal') {
    const original = finance.entries.find(e => e.id === entry.referenceId);
    return original ? -cashEffect(original, finance) : 0;
  }
  if (['receipt', 'capital', 'cash_opening', 'settlement'].includes(entry.kind)) return entry.pendingSettlement ? 0 : entry.amountCents - (entry.feeCents || 0);
  if (['credit_refund', 'refund', 'expense_payment', 'purchase_payment', 'withdrawal'].includes(entry.kind)) return -entry.amountCents;
  return 0;
}
export function accountCashEffect(entry: FinanceEntry, finance: FinanceData, account = 'all'): number {
  if (entry.kind === 'reversal') {
    const original = finance.entries.find(item => item.id === entry.referenceId);
    return original ? -accountCashEffect(original, finance, account) : 0;
  }
  if (entry.kind === 'transfer') return account === 'all' ? 0 : entry.account === account ? -entry.amountCents : entry.targetAccount === account ? entry.amountCents : 0;
  return account !== 'all' && entry.account !== account ? 0 : cashEffect(entry, finance);
}
export const accountBalance = (finance: FinanceData, account: string, until = localDateString()) => finance.entries.filter(entry => entry.date <= until).reduce((sum, entry) => sum + accountCashEffect(entry, finance, account), 0);
export const billBalance = (bill: FinanceBill, finance: FinanceData) => Math.max(0, bill.amountCents - activeEntries(finance).filter(e => e.billId === bill.id && ['expense_payment', 'purchase_payment'].includes(e.kind)).reduce((s, e) => s + e.amountCents, 0));

export interface LedgerWorkspace { sales: Sale[]; products: Product[]; productions?: Production[]; customers?: Customer[]; materials?: Material[]; purchases?: Purchase[]; finance?: FinanceData; stockMovements?: StockMovement[]; settings: WixOrderOperationsSettings & { lastOrderNumber?: number }; }
export type FinanceCommand =
  | WixOrderCommand
  | ConsignmentStockCommand
  | { type: 'consignment_payment'; id: string; locationId: string; date: string; amountCents: number; account: string; method: string }
  | { type: 'save_receipt_fee'; creditPercent: number; expectedPercent?: number | null }
  | { type: 'save_account'; account: FinancialAccount; openingBalanceCents?: number; date: string }
  | { type: 'save_card'; card: CreditCard }
  | { type: 'pay_card_invoice'; cardId: string; month: string; billIds: string[]; amountCents: number; account: string; date: string; id: string }
  | { type: 'entry'; entry: FinanceEntry }
  | { type: 'bill'; bill: FinanceBill }
  | { type: 'cancel_bill'; billId: string; date: string }
  | { type: 'save_order'; sale: Sale; initialPaymentCents?: number; initialMethod?: string }
  | ({ type: 'correct_order_quantity'; sale: Sale } & OrderQuantityCorrectionOptions)
  | { type: 'deliver'; saleId: string; itemId: string; quantity: number; date: string; id: string; kind: 'delivery' | 'return'; restock?: boolean; note?: string }
  | { type: 'deliver_items'; saleId: string; items: { itemId: string; quantity: number }[]; date: string; id: string; note?: string }
  | { type: 'cancel_order'; saleId: string; date: string; id: string; destination: 'credit' | 'refund' }
  | { type: 'confirm_order'; saleId: string }
  | { type: 'refund_order'; saleId: string; amountCents: number; destination: 'credit'|'refund'; date: string; id: string; account: string }
  | ({ type: 'purchase'; purchase: Purchase; updateStock: boolean } & PurchasePayment)
  | ({ type: 'edit_purchase'; purchase: Purchase; updateStock: boolean; operationId: string; expectedFingerprint: string; originalStockApplied?: boolean; date: string } & PurchasePayment)
  | { type: 'receive_purchase'; purchaseId: string; date: string; expectedFingerprint: string; itemIds?: string[] }
  | { type: 'cancel_purchase'; purchaseId: string; date: string }
  | { type: 'stock_adjust'; materialId: string; delta: number; date: string; id: string };

const fail = (message: string): never => { throw new Error(message); };
const requireDate = (date: string) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date+"T12:00:00Z")) || new Date(date+"T12:00:00Z").toISOString().slice(0,10)!==date) fail('Informe uma data válida.'); };

/** Internal stock identity for a one-off order line; stays outside the catalog. */
function customDeliveryProduct(sale: Sale, item: SaleItem, id: string, date: string, materials: Material[], products: Product[]): Product {
  const laborCost = item.unitLaborRemuneration ?? 0;
  const materialsCost = item.unitBusinessCost ?? Math.max(0, item.unitCost - laborCost);
  const product: Product = {
    id, name: item.productName, category: 'Personalizadas',
    isIntermediate: false, items: (item.customRecipeItems || []).map(row => ({ ...row })),
    materialsCost, productionTimeMinutes: 0, hourlyRate: 0, laborCost,
    fixedCostPercent: 0, fixedCost: 0, otherCosts: 0, totalCost: materialsCost + laborCost,
    profitMarginPercent: 0, suggestedPrice: item.unitPrice, actualPrice: item.unitPrice,
    calculatedMarginPercent: item.unitPrice > 0 ? (item.unitPrice - materialsCost) / item.unitPrice * 100 : 0,
    netProfit: item.unitPrice - materialsCost, batchYield: 1, unitCostFromBatch: materialsCost + laborCost,
    currentStock: 0, minStock: 0, standardStock: 0, isCustomRecipe: true,
    sourceSaleId: sale.id, sourceSaleItemId: item.id,
    sourceCustomerId: sale.customerId, sourceCustomerName: sale.customerName,
    createdAt: date, updatedAt: date,
  };
  return product.items.length ? recalculateProductPricing(product, materials, products) : product;
}

export function applyFinanceCommand<T extends LedgerWorkspace>(source: T, command: FinanceCommand): T {
  if (command.type === 'wix_reserve' || command.type === 'wix_reservation_release' || command.type === 'wix_internal_delivery') return applyWixOrderCommand(source, command);
  if (command.type === 'consignment_location' || command.type === 'consignment_send' || command.type === 'consignment_withdraw' || command.type === 'consignment_check' || command.type === 'consignment_adjust' || command.type === 'consignment_reclassify' || command.type === 'consignment_undo') return applyConsignmentStockCommand(source, command);
  if (command.type === 'consignment_payment') {
    const fingerprint = consignmentFingerprint(command);
    const previous = source.finance?.entries.find(entry => entry.consignmentPaymentId === command.id);
    if (previous) { if (previous.consignmentPaymentFingerprint !== fingerprint) fail('Este repasse já foi registrado com outros dados.'); return source; }
    requireDate(command.date);
    if (!command.id || !Number.isSafeInteger(command.amountCents) || command.amountCents <= 0 || !command.account || !command.method) fail('Informe data, conta e valor do repasse.');
    const location = source.finance?.consignmentLocations?.find(location => location.id === command.locationId) || fail('Local de consignação não encontrado.');
    const orders = source.sales.filter(sale => sale.consignmentLocationId === location.id && isActiveOrder(sale) && orderBalance(sale, source.finance!) > 0)
      .sort((a,b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    if (command.amountCents > orders.reduce((n,sale) => n + orderBalance(sale,source.finance!),0)) fail('O repasse supera o saldo pendente do local. Confira os recebimentos já registrados.');
    let next = source, remaining = command.amountCents;
    for (const sale of orders) {
      const amount = Math.min(remaining,orderBalance(sale,next.finance!)); if (!amount) continue;
      next = applyFinanceCommand(next,{type:'entry',entry:makeEntry('receipt',money(amount),{id:`${command.id}:${sale.id}`,date:command.date,saleId:sale.id,account:command.account,method:command.method,
        consignmentPaymentId:command.id,consignmentPaymentFingerprint:fingerprint,note:`Repasse de consignação · ${location.name}`})});
      remaining -= amount;
    }
    return next;
  }
  if (command.type === 'correct_order_quantity') {
    const original = source.sales.find(sale => sale.id === command.sale.id) || fail('Pedido não encontrado.');
    if (original.quantityCorrections?.some(correction => correction.id === command.id)) return source;
    if (orderQuantityFingerprint(original) !== command.expectedFingerprint) fail('Este pedido recebeu outra alteração. Reabra a edição antes de corrigir a quantidade.');
    if (!isActiveOrder(original)) fail('Este pedido não aceita correções de entrega.');
    requireDate(command.date);
    const previous = migrateFinanceOrder(original);
    const proposed = migrateFinanceOrder(command.sale);
    if (!proposed.items!.length || proposed.items!.some(item => !Number.isSafeInteger(item.quantity) || item.quantity < 1 || !Number.isFinite(item.unitPrice) || item.unitPrice < 0) || !Number.isFinite(proposed.totalRevenue) || proposed.totalRevenue < 0) fail('Confira as quantidades e os valores do pedido.');
    const changes = quantityCorrections(previous, proposed.items!);
    if (!changes.length) fail('Não há quantidade entregue para corrigir.');
    let products = [...source.products];
    const movements = [...(source.stockMovements || [])];
    let events = (previous.deliveryHistory || []).map(event => ({ ...event }));
    const auditItems = changes.map(change => {
      const item = previous.items!.find(item => item.id === change.itemId)!;
      if (item.kitComponents?.length) fail('Para corrigir um kit já entregue, registre a devolução dos componentes pelo pedido.');
      const product = products.find(product => product.id === change.productId);
      const split = getSaleItemFinancialSplit(item, source.products);
      let toRemove = change.difference, cost = 0, labor = 0;
      // Correct the mistaken delivery at its original date; archive the old
      // events below instead of inventing a customer return in today's reports.
      for (let index = events.length - 1; index >= 0 && toRemove > 0; index--) {
        const event = events[index];
        if (event.kind !== 'delivery' || event.itemId !== item.id) continue;
        const removed = Math.min(toRemove, event.quantity);
        cost += removed * (event.unitBusinessCost ?? split.businessCostPerUnit);
        labor += removed * (event.unitLaborRemuneration ?? split.laborRemunerationPerUnit);
        event.quantity -= removed; toRemove -= removed;
      }
      cost += toRemove * split.businessCostPerUnit; labor += toRemove * split.laborRemunerationPerUnit;
      const restored = command.restoreStock && product ? change.restorable : 0;
      if (restored > 0 && product) {
        const stock = product.currentStock || 0;
        const perUnitCost = cost / change.difference, perUnitLabor = labor / change.difference;
        products = products.map(value => value.id !== product.id ? value : { ...value, currentStock: stock + restored,
          inventoryBusinessCost: (stock * (product.inventoryBusinessCost ?? getProductFinancialSplit(product).businessCostPerUnit) + restored * perUnitCost) / (stock + restored),
          inventoryLaborCost: (stock * (product.inventoryLaborCost ?? getProductFinancialSplit(product).laborRemunerationPerUnit) + restored * perUnitLabor) / (stock + restored) });
        movements.push({ id: `${command.id}_${item.id}`, date: command.date, targetId: product.id, type: 'product', quantity: restored, reason: 'Correção de quantidade entregue', referenceId: original.id });
      }
      return { itemId: change.itemId, productName: change.productName, quantityBefore: change.quantityBefore, quantityAfter: change.quantityAfter,
        deliveredBefore: change.deliveredBefore, deliveredAfter: change.deliveredAfter, stockRestored: restored };
    });
    const revenues = allocateCents(cents(proposed.totalRevenue - (proposed.shippingCharged || 0)), proposed.items!.map(item => cents(item.quantity * item.unitPrice)));
    events = events.filter(event => event.quantity > 0).map(event => {
      const index = proposed.items!.findIndex(item => item.id === event.itemId);
      if (index < 0) return event;
      const item = previous.items!.find(item => item.id === event.itemId)!;
      const split = getSaleItemFinancialSplit(item, source.products);
      return { ...event, unitRevenueCents: revenues[index] / proposed.items![index].quantity,
        unitBusinessCost: event.unitBusinessCost ?? split.businessCostPerUnit,
        unitLaborRemuneration: event.unitLaborRemuneration ?? split.laborRemunerationPerUnit };
    });
    const corrected = { ...previous, deliveryHistory: events, items: previous.items!.map(item => {
      const change = changes.find(change => change.itemId === item.id);
      return change ? { ...item, deliveredQuantity: (item.deliveredQuantity || 0) - change.difference,
        stockConsumedQuantity: Math.max(0, (item.stockConsumedQuantity ?? (item.customStockConsumed || previous.deliveryHistory?.some(event => event.itemId === item.id && event.kind === 'delivery') ? change.deliveredBefore : 0)) - change.difference) } : item;
    }), quantityCorrections: [...(previous.quantityCorrections || []), { id: command.id, date: command.date,
      previousTotalRevenue: previous.totalRevenue, previousDeliveryHistory: (previous.deliveryHistory || []).map(event => ({ ...event })), items: auditItems }] };
    const candidate = { ...source, products, stockMovements: movements, sales: source.sales.map(sale => sale.id === original.id ? corrected : sale) };
    const saved = applyFinanceCommand(candidate, { type: 'save_order', sale: proposed });
    saved.sales = saved.sales.map(sale => sale.id === original.id && sale.deliveryStatus === 'entregue' ? { ...sale,
      deliveryActualDate: previous.deliveryActualDate || events.filter(event => event.kind === 'delivery').map(event => event.date).sort().at(-1) || previous.legacyDeliveryDate || previous.date } : sale);
    return saved;
  }
  if (command.type === 'deliver_items') {
    const sale = source.sales.find(sale => sale.id === command.saleId) || fail('Pedido não encontrado.');
    if (!command.id || !command.items.length) fail('Selecione os produtos desta entrega.');
    if (new Set(command.items.map(item => item.itemId)).size !== command.items.length) fail('Um produto foi repetido na entrega.');
    const prefix = `delivery_${command.id}:`;
    const events = command.items.map(item => ({ ...item, id: `${prefix}${item.itemId}` }));
    const previous = (sale.deliveryHistory || []).filter(event => event.id.startsWith(prefix));
    if (previous.length) {
      if (previous.length !== events.length || events.some(item => !previous.some(event => event.id === item.id && event.itemId === item.itemId && event.quantity === item.quantity && event.date === command.date && event.kind === 'delivery' && (event.note || '') === (command.note || '')))) fail('Esta entrega já foi registrada com outros dados. Reabra o pedido para conferir.');
      return source;
    }
    requireDate(command.date);
    if (events.some(item => !Number.isSafeInteger(item.quantity) || item.quantity <= 0)) fail('Informe quantidades inteiras e positivas para a entrega.');
    // Apply the whole selection to a candidate workspace. A later failure never
    // publishes earlier items, either locally or inside the cloud transaction.
    return events.reduce((candidate, item) => applyFinanceCommand(candidate, {
      type: 'deliver', saleId: command.saleId, itemId: item.itemId, quantity: item.quantity,
      date: command.date, id: item.id, kind: 'delivery', note: command.note,
    }), source);
  }
  let next: T = { ...source, finance: { ...(source.finance || emptyFinance()), entries: [...(source.finance?.entries || [])], bills: [...(source.finance?.bills || [])] }, sales: [...source.sales], products: [...source.products], stockMovements: [...(source.stockMovements || [])] };
  const finance = next.finance!;
  const save = (sale: Sale) => { next.sales = next.sales.some(s => s.id === sale.id) ? next.sales.map(s => s.id === sale.id ? sale : s) : [sale, ...next.sales]; };
  const findOrder = (id: string) => next.sales.find(s => s.id === id) || fail('Pedido não encontrado.');
  const entry = (e: FinanceEntry) => {
    if (finance.entries.some(x => x.id === e.id)) return;
    e = applyReceiptFee(e, finance);
    requireDate(e.date);
    if (!Number.isSafeInteger(e.amountCents) || (e.kind === 'cash_opening' ? e.amountCents === 0 : e.amountCents <= 0)) fail('Informe um valor válido.');
    if (e.kind === 'transfer' && (!e.account || !e.targetAccount || e.account === e.targetAccount)) fail('Selecione contas diferentes para a transferência.');
    if (e.feeCents != null && (!Number.isSafeInteger(e.feeCents) || e.feeCents < 0 || e.feeCents > Math.max(0, e.amountCents))) fail('A taxa deve ficar entre zero e o valor recebido.');
    if (e.customerId && !next.customers?.some(c => c.id === e.customerId)) fail('Selecione um cliente cadastrado.');
    if (['credit_use','credit_refund','credit_grant','credit_opening','credit_release'].includes(e.kind) && !e.customerId) fail('Selecione o cliente do crédito.');
    if (['credit_use','credit_refund'].includes(e.kind) && creditBalance(finance, e.customerId!) < e.amountCents) fail('O cliente não tem crédito suficiente.');
    if(e.kind==='credit_refund' && creditBalance(finance,e.customerId!)-grantedCreditBalance(finance,e.customerId!) < e.amountCents) fail('Crédito de cortesia não pode ser convertido em dinheiro.');
    if (e.kind === 'receipt' && e.saleId) {
      const sale = migrateFinanceOrder(findOrder(e.saleId));
      if (!isActiveOrder(sale)) fail('Confirme o pedido antes de receber.');
      e = { ...e, allocatedCents: Math.min(e.amountCents, orderBalance(sale, finance)), customerId: sale.customerId };
      if (e.amountCents > (e.allocatedCents || 0) && !e.customerId) fail('Cadastre ou selecione o cliente para guardar o excedente como crédito.');
      save(sale);
    } else if (e.kind === 'receipt') {
      if (!e.customerId) fail('Selecione o cliente do valor antecipado.');
      e = { ...e, allocatedCents: 0 };
    }
    if (e.kind === 'credit_use') {
      const sale = migrateFinanceOrder(findOrder(e.saleId || ''));
      if (!isActiveOrder(sale)) fail('Este pedido não aceita pagamentos.');
      if (sale.customerId !== e.customerId) fail('O crédito pertence a outro cliente.');
      if (e.amountCents > orderBalance(sale, finance)) fail('O crédito usado não pode ultrapassar o saldo do pedido.');
      e={...e,concessionCents:Math.max(0,e.amountCents-(creditBalance(finance,e.customerId!)-grantedCreditBalance(finance,e.customerId!)))};
      save(sale);
    }
    if (e.kind === 'refund') {
      const sale = migrateFinanceOrder(findOrder(e.saleId || ''));
      if (e.amountCents > orderPaid(sale, finance)) fail('O valor supera o pagamento ainda vinculado ao pedido.');
      const creditPaid=activeEntries(finance).filter(x=>x.saleId===sale.id).reduce((n,x)=>n+(x.kind==='credit_use'?x.amountCents:x.kind==='credit_release'?-(x.restoredCreditCents||0):0),0);
      if(e.amountCents>orderPaid(sale,finance)-creditPaid)fail('Parte do pedido foi paga com crédito. Devolva essa parte como crédito.');
      save(sale);
    }
    if(e.kind==='credit_release' && e.saleId) {
      const sale=migrateFinanceOrder(findOrder(e.saleId));
      if(e.amountCents>orderPaid(sale,finance))fail('O crédito devolvido supera o saldo quitado do pedido.');
      const used=activeEntries(finance).filter(x=>x.saleId===sale.id);
      const creditRemaining=Math.max(0,used.reduce((n,x)=>n+(x.kind==='credit_use'?x.amountCents:x.kind==='credit_release'?-(x.restoredCreditCents||0):0),0));
      const grantRemaining=Math.max(0,used.reduce((n,x)=>n+(x.kind==='credit_use'?x.concessionCents||0:x.kind==='credit_release'?-(x.concessionCents||0):0),0));
      e={...e,restoredCreditCents:Math.min(e.amountCents,creditRemaining),concessionCents:Math.min(e.amountCents,grantRemaining)};
      save(sale);
    }
    if (e.kind === 'settlement') {
      const original = activeEntries(finance).find(x => x.id === e.referenceId && x.pendingSettlement);
      if (!original || activeEntries(finance).some(x => x.kind === 'settlement' && x.referenceId === e.referenceId)) fail('Este recebimento já foi liquidado ou não está pendente.');
      e = { ...e, amountCents: original.amountCents, feeCents: e.feeCents ?? original.feeCents,
        feeCalculation: original.feeCalculation, feeRatePercent: original.feeRatePercent };
    }
    if (e.kind === 'expense_payment' || e.kind === 'purchase_payment') {
      const bill = finance.bills.find(b => b.id === e.billId);
      if (!bill || bill.cancelledAt) fail('Conta a pagar não encontrada.');
      if (e.amountCents > billBalance(bill, finance)) fail('O pagamento supera o saldo da conta.');
    }
    if (e.kind === 'reversal') {
      const original = activeEntries(finance).find(x => x.id === e.referenceId);
      if (!original) fail('Movimento já estornado ou não encontrado.');
      if (original.kind === 'receipt' && original.saleId && !isActiveOrder(findOrder(original.saleId))) fail('O pedido foi cancelado. Use o histórico de crédito ou devolução.');
      if (original.saleId && findOrder(original.saleId).commercialStatus==='cancelled') fail('Movimento de pedido cancelado: preserve o destino já registrado.');
      if (original.pendingSettlement && activeEntries(finance).some(x => x.kind === 'settlement' && x.referenceId === original.id)) fail('Estorne primeiro a liquidação.');
      e = { ...e, amountCents: original.amountCents, customerId: original.customerId, saleId: original.saleId };
      finance.entries.push(e);
      if (original.customerId && creditBalance(finance, original.customerId) < 0) fail('Esse crédito já foi usado. Desfaça o uso antes de estornar a origem.');
      return;
    }
    finance.entries.push(e);
  };

  if (command.type === 'entry') entry({ ...command.entry });
  if (command.type === 'save_receipt_fee') {
    if (!Number.isFinite(command.creditPercent) || command.creditPercent < 0 || command.creditPercent > 100) fail('Informe uma taxa entre 0% e 100%.');
    if (finance.cardReceiptFee?.creditPercent === command.creditPercent) return source;
    if (command.expectedPercent !== undefined && command.expectedPercent !== (finance.cardReceiptFee?.creditPercent ?? null)) fail('A taxa foi alterada em outro aparelho. Reabra a configuração antes de salvar.');
    finance.cardReceiptFee = { creditPercent: command.creditPercent };
  }
  if (command.type === 'save_account') {
    if (command.openingBalanceCents !== undefined && !Number.isSafeInteger(command.openingBalanceCents)) fail('Informe um saldo inicial válido.');
    const account = { ...command.account, name: command.account.name.trim() };
    if (!account.id || !account.name) fail('Informe o nome da conta.');
    if (financialAccounts(finance).some(item => item.id !== account.id && item.name.toLocaleLowerCase('pt-BR') === account.name.toLocaleLowerCase('pt-BR'))) fail('Já existe uma conta com esse nome.');
    const registered = finance.accounts?.some(item => item.id === account.id);
    const hasMovements = finance.entries.some(item => item.account === account.id || item.targetAccount === account.id);
    if (command.openingBalanceCents && !registered && !hasMovements) entry(makeEntry('cash_opening', money(command.openingBalanceCents), { id: `opening_${account.id}`, account: account.id, date: command.date, note: 'Saldo inicial da conta' }));
    finance.accounts = [...(finance.accounts || []).filter(item => item.id !== account.id), account];
  }
  if (command.type === 'save_card') {
    const card = { ...command.card, name: command.card.name.trim() };
    if (!card.id || !card.name) fail('Informe o nome do cartão.');
    if (![card.closingDay, card.dueDay].every(day => Number.isInteger(day) && day >= 1 && day <= 31) || card.closingDay === card.dueDay) fail('Informe dias diferentes de fechamento e vencimento, entre 1 e 31.');
    if (!financialAccounts(finance).some(account => account.id === card.paymentAccount)) fail('Selecione a conta de pagamento.');
    if (finance.cards?.some(item => item.id !== card.id && item.name.toLocaleLowerCase('pt-BR') === card.name.toLocaleLowerCase('pt-BR'))) fail('Já existe um cartão com esse nome.');
    finance.cards = [...(finance.cards || []).filter(item => item.id !== card.id), card];
  }
  if (command.type === 'pay_card_invoice') {
    if (!finance.cards?.some(card => card.id === command.cardId)) fail('Cartão não encontrado.');
    if (!command.billIds.length || new Set(command.billIds).size !== command.billIds.length) fail('Selecione as parcelas da fatura.');
    if (command.billIds.every(id => finance.entries.some(item => item.id === `cardpay_${command.id}_${id}`))) return source;
    requireDate(command.date);
    if (!financialAccounts(finance).some(account => account.id === command.account)) fail('Selecione a conta de saída.');
    const bills = command.billIds.map(id => finance.bills.find(bill => bill.id === id) || fail('Uma parcela da fatura não foi encontrada.'));
    if (bills.some(bill => bill.cancelledAt || bill.cardId !== command.cardId || bill.dueDate.slice(0, 7) !== command.month || billBalance(bill, finance) <= 0)) fail('A fatura mudou. Confira os valores antes de pagar.');
    if (bills.reduce((sum, bill) => sum + billBalance(bill, finance), 0) !== command.amountCents) fail('A fatura mudou. Confira os valores antes de pagar.');
    for (const bill of bills) entry(makeEntry(bill.purchaseId ? 'purchase_payment' : 'expense_payment', money(billBalance(bill, finance)), { id: `cardpay_${command.id}_${bill.id}`, billId: bill.id, purchaseId: bill.purchaseId, account: command.account, date: command.date, method: 'Pagamento de fatura', note: bill.name }));
  }
  if (command.type === 'purchase') {
    if (next.purchases?.some(p => p.id === command.purchase.id)) return source;
    const purchase = command.purchase;
    requireDate(purchase.date);
    if (purchase.awaitingReceipt && command.updateStock) fail('Uma compra aguardando entrega só entra no estoque no recebimento.');
    if (purchase.expectedDeliveryDate) requireDate(purchase.expectedDeliveryDate);
    const card = command.cardId !== undefined ? finance.cards?.find(item => item.id === command.cardId) || fail('Selecione um cartão cadastrado.') : undefined;
    const installmentCount = command.installments ?? 1;
    if (!Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 36 || cents(purchase.totalAmount) < installmentCount) fail('Informe de 1 a 36 parcelas, com valor mínimo de um centavo por parcela.');
    if (command.paidNow && (card || installmentCount > 1)) fail('Uma compra parcelada ou no cartão deve ficar a pagar.');
    const firstDue = command.paidNow ? purchase.date : command.dueDate || (card ? cardFirstDueDate(purchase.date, card) : purchase.date);
    requireDate(firstDue);
    if (!command.paidNow && firstDue < purchase.date) fail('O primeiro vencimento não pode ser anterior à compra.');
    if (!purchase.items.length || !Number.isFinite(purchase.totalAmount) || purchase.totalAmount <= 0
      || !Number.isFinite(purchase.shippingCost) || purchase.shippingCost < 0
      || purchase.items.some(it => !Number.isFinite(it.quantity) || it.quantity <= 0 || !Number.isFinite(it.totalPrice) || it.totalPrice < 0)
      || cents(purchase.totalAmount) !== purchase.items.reduce((sum, item) => sum + cents(item.totalPrice), cents(purchase.shippingCost))) fail('Confira as quantidades e valores da compra.');
    const weights = purchase.items.map(it => cents(it.totalPrice));
    const shipping = allocateCents(cents(purchase.shippingCost), weights.some(value => value > 0) ? weights : purchase.items.map(item => item.quantity));
    const items = purchase.items.map((it,i) => {
      const mat = next.materials?.find(m => m.id === it.materialId) || fail('Material da compra não encontrado.');
      const ratio = getUnitConversionMultiplier(it.unit || mat.packageUnit, mat.unit);
      const baseQuantity = it.quantity * (mat.packageQuantity || 1) * ratio;
      if (!Number.isFinite(baseQuantity) || baseQuantity <= 0) fail('Quantidade convertida inválida.');
      return { ...it, baseQuantity, landedCost: it.totalPrice + money(shipping[i]) };
    });
    next.purchases = [{ ...purchase, items, stockApplied: command.updateStock, paymentPlan: { paidNow: command.paidNow, dueDate: firstDue, account: command.account, ...(card ? { cardId: card.id } : {}), installments: installmentCount } }, ...(next.purchases || [])];
    if (!purchase.awaitingReceipt) {
      next.materials = (next.materials || []).map(mat => {
        const rows = items.filter(it => it.materialId === mat.id); if (!rows.length) return mat;
        const quantity = rows.reduce((s,it)=>s+it.baseQuantity,0), value = rows.reduce((s,it)=>s+it.landedCost,0), last = value / quantity;
        const oldQty = Math.max(0,mat.currentStock), current = command.updateStock ? oldQty + quantity : oldQty;
        const average = command.updateStock ? (oldQty*(mat.inventoryUnitCost ?? mat.unitCost)+value)/(oldQty+quantity) : mat.inventoryUnitCost ?? mat.unitCost;
        if (command.updateStock) next.stockMovements!.push({ id:`${purchase.id}_${mat.id}`,date:purchase.date,targetId:mat.id,type:'material',quantity,reason:'Compra',referenceId:purchase.id,businessUnitCost:last });
        return { ...mat, currentStock:current, inventoryUnitCost:average, lastPurchaseUnitCost:last, unitCost:last, packagePrice:last*(mat.packageQuantity || 1)*getUnitConversionMultiplier(mat.packageUnit,mat.unit), updatedAt:purchase.date };
      });
      next.products = cascadeRecalculateAllProducts(next.materials,next.products);
    }
    const values = allocateCents(cents(purchase.totalAmount), Array(installmentCount).fill(1));
    const bills: FinanceBill[] = values.map((amountCents, index) => ({ id: installmentCount === 1 ? `bill_${purchase.id}` : `bill_${purchase.id}_${index + 1}`, name: `Compra · ${purchase.supplierName}${installmentCount > 1 ? ` · ${index + 1}/${installmentCount}` : ''}`, category: 'Materiais', amountCents, dueDate: index === 0 ? firstDue : monthlyDueDate(firstDue, index, card?.dueDay), competenceDate: purchase.date, purchaseId: purchase.id, createdAt: new Date().toISOString(), ...(card ? { cardId: card.id } : {}), installmentNumber: index + 1, installmentCount }));
    finance.bills.push(...bills);
    const bill = bills[0];
    if (command.paidNow) entry(makeEntry('purchase_payment',purchase.totalAmount,{id:`paid_${purchase.id}`,billId:bill.id,purchaseId:purchase.id,date:purchase.date,account:command.account,note:bill.name}));
  }
  if (command.type === 'edit_purchase') {
    const previous = next.purchases?.find(purchase => purchase.id === command.purchase.id) || fail('Compra não encontrada.');
    if (previous.edits?.some(edit => edit.id === command.operationId)) return source;
    if (previous.cancelledAt) fail('Compras canceladas permanecem no histórico e não podem ser editadas.');
    if (hasPartialPurchaseReceipt(previous)) fail('Conclua o recebimento antes de editar uma compra com itens já recebidos.');
    if (!command.operationId || purchaseFingerprint(previous) !== command.expectedFingerprint) fail('Esta compra mudou em outro aparelho. Reabra a compra para conferir a versão atual antes de salvar.');
    requireDate(command.date);
    const originalStockApplied = previous.stockApplied ?? command.originalStockApplied;
    if (originalStockApplied === undefined) fail('Confirme se o estoque da compra original já foi registrado.');
    if (!!previous.awaitingReceipt !== !!command.purchase.awaitingReceipt)
      fail('Confirme a entrega em Registrar recebimento, ou cancele a compra se ela não vier.');
    const state = purchasePaymentState(previous, finance);
    // Reuse creation validation and cent allocation in an isolated preview; no original entry is applied again.
    const prepared = applyFinanceCommand({ ...next, purchases: next.purchases!.filter(purchase => purchase.id !== previous.id),
      finance: { ...finance, entries: [], bills: [] }, stockMovements: [] }, { ...command,
      ...(state.legacy ? { paidNow: false, cardId: undefined, installments: 1, dueDate: command.purchase.date } : {}), type: 'purchase', updateStock: false });
    const draft = prepared.purchases![0];
    const plan = state.legacy ? undefined : draft.paymentPlan!;
    const planChanged = purchaseFingerprint({ ...previous, paymentPlan: plan }) !== purchaseFingerprint(previous);
    if (state.locked && planChanged) fail('Os pagamentos já registrados serão mantidos. Para mudar a forma de pagamento, estorne esses pagamentos no Financeiro primeiro.');
    const { edits, ...snapshot } = previous;
    let purchase: Purchase = { ...previous, ...command.purchase, createdAt: previous.createdAt, stockApplied: command.updateStock,
      items: preservePurchaseUnits(previous, draft.items), paymentPlan: plan,
      edits: [...(edits || []), { id: command.operationId, date: command.date, previous: snapshot }] };
    const paymentChanged = !state.legacy && (cents(previous.totalAmount) !== cents(purchase.totalAmount) || previous.date !== purchase.date
      || planChanged);
    if (paymentChanged && state.locked) {
      const paid = state.payments.reduce((sum, payment) => sum + payment.amountCents, 0);
      if (cents(purchase.totalAmount) < paid) fail('O novo total é menor que o valor já pago. Estorne a diferença no Financeiro antes de reduzir a compra.');
      if (!state.bills.length) fail('Não foi possível localizar as parcelas da compra. Confira os pagamentos no Financeiro.');
      const open = state.bills.filter(bill => billBalance(bill, finance) > 0);
      const adjustable = open.length ? open : [state.bills[state.bills.length - 1]];
      const outstanding = allocateCents(cents(purchase.totalAmount) - paid, adjustable.map(bill => billBalance(bill, finance) || 1));
      finance.bills = finance.bills.map(bill => {
        if (!state.bills.some(row => row.id === bill.id)) return bill;
        const index = adjustable.findIndex(row => row.id === bill.id);
        const billPaid = bill.amountCents - billBalance(bill, finance);
        return { ...bill, amountCents: billPaid + (index >= 0 ? outstanding[index] : 0) };
      });
    } else if (paymentChanged) {
      if (state.automaticPayment) entry(makeEntry('reversal', money(state.automaticPayment.amountCents), {
        id: `purchase_reversal_${command.operationId}`, referenceId: state.automaticPayment.id, date: state.automaticPayment.date, account: state.automaticPayment.account,
        note: 'Correção do pagamento após edição da compra' }));
      finance.bills = finance.bills.map(bill => bill.purchaseId === purchase.id && !bill.cancelledAt ? { ...bill, cancelledAt: command.date } : bill);
      const bills = prepared.finance!.bills.filter(bill => bill.purchaseId === purchase.id).map((bill, index) => ({ ...bill, id: `purchase_edit_bill_${command.operationId}_${index}` }));
      finance.bills.push(...bills);
      if (plan!.paidNow) {
        const paymentId = `purchase_edit_paid_${command.operationId}`;
        entry(makeEntry('purchase_payment', purchase.totalAmount, { id: paymentId, billId: bills[0].id, purchaseId: purchase.id,
          date: purchase.date, account: plan!.account, note: bills[0].name }));
        purchase = { ...purchase, autoPaymentId: paymentId };
      } else purchase = { ...purchase, autoPaymentId: undefined };
    }
    // Keep supplier/description current without rewriting historical payments.
    if (!state.legacy) finance.bills = finance.bills.map(bill => bill.purchaseId === purchase.id && !bill.cancelledAt
      ? { ...bill, name: `Compra · ${purchase.supplierName}${(bill.installmentCount || 1) > 1 ? ` · ${bill.installmentNumber}/${bill.installmentCount}` : ''}` } : bill);
    next.purchases = next.purchases!.map(row => row.id === purchase.id ? purchase : row);
    if (!purchase.awaitingReceipt) {
      const stock = correctPurchaseStock(next.materials || [], next.stockMovements || [], next.purchases, previous, purchase,
        originalStockApplied, command.updateStock, command.operationId, command.date);
      next.materials = stock.materials;
      next.stockMovements!.push(...stock.movements);
      if (next.materials.some((material, index) => material !== source.materials?.[index])) next.products = cascadeRecalculateAllProducts(next.materials, next.products);
    }
  }
  if (command.type === 'receive_purchase') {
    const original = next.purchases?.find(p => p.id === command.purchaseId) || fail('Compra não encontrada.');
    if (original.cancelledAt) fail('Esta compra foi cancelada.');
    if (original.receivedDate && original.stockApplied && !original.awaitingReceipt) return source;
    if (!original.awaitingReceipt || (original.stockApplied !== false && !hasPartialPurchaseReceipt(original))) fail('Esta compra não está aguardando recebimento.');
    if (purchaseFingerprint(original) !== command.expectedFingerprint)
      fail('Esta compra mudou. Confira os itens antes de confirmar o recebimento.');
    requireDate(command.date);
    if (command.date < original.date) fail('O recebimento não pode ser anterior à compra.');
    const rows = original.items.map((item, index) => ({ item, id: purchaseItemId(original, index) }));
    const pending = rows.filter(({ item }) => !item.receivedDate);
    const requested = command.itemIds ?? pending.map(({ id }) => id);
    const ids = new Set(requested);
    const selected = pending.filter(({ id }) => ids.has(id));
    if (!ids.size || ids.size !== requested.length || selected.length !== ids.size || new Set(selected.map(({ id }) => id)).size !== ids.size)
      fail('Selecione somente itens desta compra que ainda não foram recebidos.');
    if (selected.some(({ item }) => !Number.isFinite(item.baseQuantity) || item.baseQuantity! <= 0 ||
      !Number.isFinite(item.landedCost) || item.landedCost! < 0 || !next.materials?.some(m => m.id === item.materialId)))
      fail('Confira os materiais e quantidades da compra antes de dar entrada no estoque.');
    const complete = selected.length === pending.length;
    const purchase = { ...original, items: rows.map(({ item, id }) =>
      !item.receivedDate && ids.has(id) ? { ...item, receivedDate: command.date } : item),
      awaitingReceipt: !complete,
      // A partially received purchase is neither fully applied nor unapplied.
      // Older clients require false to receive and block cancellation when unknown.
      stockApplied: complete ? true : undefined, ...(complete ? { receivedDate: command.date } : {}) };
    next.purchases = next.purchases!.map(row => row.id === purchase.id ? purchase : row);
    const receivedBefore = rows.length - pending.length;
    const stock = correctPurchaseStock(next.materials || [], next.stockMovements || [], next.purchases,
      { ...original, items: [] }, { ...purchase, items: selected.map(({ item }) => item) }, false, true,
      `receipt_${purchase.id}_batch_${receivedBefore}`, command.date, true);
    next.materials = stock.materials;
    next.stockMovements!.push(...stock.movements);
    next.products = cascadeRecalculateAllProducts(next.materials, next.products);
  }
  if (command.type === 'cancel_purchase') {
    const purchase = next.purchases?.find(p=>p.id===command.purchaseId) || fail('Compra não encontrada.');
    if (purchase.cancelledAt) return source;
    if (activeEntries(finance).some(e=>e.purchaseId===purchase.id)) fail('Estorne os pagamentos da compra no financeiro antes de cancelar.');
    if (purchase.stockApplied == null && !hasPartialPurchaseReceipt(purchase)) fail('Compra anterior à reforma: confira o estoque e use ajuste com histórico. Não foi presumida uma reversão.');
    if (purchase.stockApplied || hasPartialPurchaseReceipt(purchase)) {
      const receivedItems = purchaseCostItems(purchase);
      next.materials = (next.materials || []).map(mat => {
        const rows=receivedItems.filter(it=>it.materialId===mat.id), qty=rows.reduce((n,it)=>n+(it.baseQuantity||0),0);
        if (!qty) return mat;
        if (mat.currentStock < qty) fail('Parte desses materiais já foi consumida. Registre a devolução/ajuste físico em vez de cancelar a entrada.');
        const value=rows.reduce((n,it)=>n+(it.landedCost||0),0), remaining=mat.currentStock-qty;
        const average=remaining>0?Math.max(0,(mat.currentStock*(mat.inventoryUnitCost??mat.unitCost)-value)/remaining):0;
        next.stockMovements!.push({id:`cancel_${purchase.id}_${mat.id}`,date:command.date,targetId:mat.id,type:'material',quantity:-qty,reason:'Cancelamento de compra',referenceId:purchase.id});
        return {...mat,currentStock:remaining,inventoryUnitCost:average};
      });
    }
    next.purchases=next.purchases!.map(p=>p.id===purchase.id?{...p,cancelledAt:command.date}:p);
    finance.bills=finance.bills.map(b=>b.purchaseId===purchase.id?{...b,cancelledAt:command.date}:b);
  }
  if(command.type==='stock_adjust') {
    if(next.stockMovements?.some(m=>m.id===command.id))return source;
    const material=next.materials?.find(m=>m.id===command.materialId)||fail('Material não encontrado.');
    if(!Number.isFinite(command.delta)||material.currentStock+command.delta<0)fail('Saldo de estoque inválido.');
    next.materials=next.materials!.map(m=>m.id===material.id?{...m,currentStock:m.currentStock+command.delta}:m);
    next.stockMovements!.push({id:command.id,date:command.date,targetId:material.id,type:'material',quantity:command.delta,reason:'Conferência / ajuste manual'});
  }
  if (command.type === 'bill') {
    requireDate(command.bill.dueDate); requireDate(command.bill.competenceDate);
    if (command.bill.amountCents <= 0 || !command.bill.name.trim()) fail('Informe descrição e valor da conta.');
    if (!finance.bills.some(b => b.id === command.bill.id)) finance.bills.push({ ...command.bill });
  }
  if (command.type === 'cancel_bill') {
    const bill = finance.bills.find(b => b.id === command.billId) || fail('Conta não encontrada.');
    if (billBalance(bill, finance) !== bill.amountCents) fail('Estorne os pagamentos antes de cancelar a conta.');
    finance.bills = finance.bills.map(b => b.id === bill.id ? { ...b, cancelledAt: command.date } : b);
  }
  if (command.type === 'save_order') {
    const previous = next.sales.find(s => s.id === command.sale.id);
    if (previous?.commercialStatus === 'cancelled') fail('Pedidos cancelados permanecem no histórico.');
    let sale = migrateFinanceOrder({ ...command.sale, initialReceipt: previous ? previous.initialReceipt : command.sale.initialReceipt, amountPaid: previous?.amountPaid ?? 0, legacyPaidCents: previous ? legacyPaid(previous) : 0, deliveryHistory: previous?.deliveryHistory || [], quantityCorrections: previous?.quantityCorrections, returnAdjustmentCents: previous?.returnAdjustmentCents || 0 });
    if (sale.items!.some(item => !isValidLinePromotion(item))) fail('O preço original de cada promoção deve ser maior que o valor cobrado.');
    sale.commercialStatus = sale.commercialStatus || 'confirmed';
    sale.orderNumber = previous?.orderNumber || Math.max(next.settings.lastOrderNumber || 0, ...next.sales.map(s => s.orderNumber || 0)) + 1;
    if (previous?.customerId && previous.customerId !== sale.customerId && (orderPaid(previous, finance) > 0 || finance.entries.some(e => e.saleId === previous.id))) fail('O cliente não pode mudar depois de um recebimento.');
    for (const old of previous ? orderItems(migrateFinanceOrder(previous)) : []) {
      const current = sale.items?.find(it => it.id === old.id);
      const delivered = Math.max(0, (old.deliveredQuantity || 0) - (old.returnedQuantity || 0));
      if ((old.deliveredQuantity || 0) > 0 && (!current || current.productId !== old.productId || kitSignature(current) !== kitSignature(old) || current.quantity < delivered || current.unitPrice !== old.unitPrice)) fail('Itens com histórico de entrega preservam produto e preço. Registre devolução ou novo pedido para mudar o combinado.');
      if (current) Object.assign(current, { deliveredQuantity: old.deliveredQuantity || 0, returnedQuantity: old.returnedQuantity || 0, stockConsumedQuantity: old.stockConsumedQuantity || 0, unitBusinessCost: (old.deliveredQuantity || 0) > 0 || !current.kitComponents?.length ? old.unitBusinessCost ?? current.unitBusinessCost : current.unitBusinessCost, unitLaborRemuneration: (old.deliveredQuantity || 0) > 0 || !current.kitComponents?.length ? old.unitLaborRemuneration ?? current.unitLaborRemuneration : current.unitLaborRemuneration });
    }
    sale.items = sale.items!.map(it => {
      const old = previous?.items?.find(row => row.id === it.id && row.productId === it.productId);
      const template = next.products.find(p => p.id === it.productId);
      if (old?.kitComponents?.length && kitSignature(old) === kitSignature(it)) {
        return clearReservations({ ...it, kitComponents: old.kitComponents, kitPackaging: old.kitPackaging,
          unitCost: old.unitCost, unitBusinessCost: old.unitBusinessCost, unitLaborRemuneration: old.unitLaborRemuneration,
          totalCost: it.quantity * old.unitCost });
      }
      if (!template?.kitSlots?.length) {
        if (it.kitComponents?.length) fail('A receita deste kit não está disponível.');
        return clearReservations(it);
      }
      if (it.isCustom || !Number.isSafeInteger(it.quantity) || it.quantity < 1 || !validPackaging(template.items)) fail('Confira a quantidade e a composição do kit.');
      const selected = pickKit(template, Object.fromEntries((it.kitComponents || []).map(c => [c.slotId,c.productId])), next.products);
      const fields = kitLineFields(template, selected, next.products);
      return clearReservations({ ...it, ...fields, totalCost: it.quantity * (fields.unitCost || 0) });
    });
    if (isActiveOrder(sale)) {
      const available = new Map(next.products.map(p => [p.id, p.currentStock || 0]));
      for (const other of next.sales.filter(s => s.id !== sale.id && isActiveOrder(s))) {
        for (const row of orderItems(other)) for (const [id, quantity] of stockReservations(row))
          available.set(id, (available.get(id) || 0) - quantity);
      }
      sale.items = sale.items.map(item => reserveLine(item, available));
    }
    // Delivery is a separate physical operation; editing a form never invents a delivery.
    sale.deliveryStatus = deliveryStatus(sale);
    save(sale); next.settings = { ...next.settings, lastOrderNumber: Math.max(next.settings.lastOrderNumber || 0, sale.orderNumber) };
    const excess=previous?Math.max(0,orderPaid(sale,finance)-orderTotal(sale)):0;
    if(excess>0 && sale.customerId) {
      const concessions=activeEntries(finance).filter(e=>e.saleId===sale.id&&e.kind==='credit_use').reduce((n,e)=>n+(e.concessionCents||0),0);
      entry(makeEntry('credit_release',money(excess),{id:`adjust_${sale.id}_${newId()}`,saleId:sale.id,customerId:sale.customerId,concessionCents:Math.min(excess,concessions),date:localDateString(),note:'Excedente após edição do pedido'}));
    }
    if (!previous && (command.initialPaymentCents || 0) > 0) entry({ id: `initial_${sale.id}`, kind: 'receipt', amountCents: command.initialPaymentCents!, saleId: sale.id, date: sale.date, createdAt: new Date().toISOString(),
      method: sale.initialReceipt?.method || command.initialMethod || 'PIX', account: 'Principal',
      feeCalculation: sale.initialReceipt?.feeCalculation, feeCents: sale.initialReceipt?.feeCents,
      feeRatePercent: sale.initialReceipt?.feeRatePercent, pendingSettlement: sale.initialReceipt?.pendingSettlement });
  }
  if (command.type === 'confirm_order') { const s = findOrder(command.saleId); save({ ...s, commercialStatus: 'confirmed' }); return applyFinanceCommand(next, { type: 'save_order', sale: { ...s, commercialStatus: 'confirmed' } }); }
  if (command.type === 'deliver') {
    const sale = migrateFinanceOrder(findOrder(command.saleId));
    if (sale.deliveryHistory?.some(e => e.id === command.id)) return source;
    if (!isActiveOrder(sale)) fail('Este pedido não aceita entregas.');
    requireDate(command.date);
    const item = sale.items!.find(it => it.id === command.itemId) || fail('Item não encontrado.');
    if (!Number.isFinite(command.quantity) || command.quantity <= 0) fail('Informe uma quantidade positiva.');
    const net = (item.deliveredQuantity || 0) - (item.returnedQuantity || 0);
    if (command.quantity > (command.kind === 'delivery' ? item.quantity - net : net)) fail('A quantidade supera o saldo desse item.');
    if (item.kitComponents?.length) {
      if (!Number.isSafeInteger(command.quantity)) fail('Informe uma quantidade inteira de kits.');
      const needed = combineComponents(item.kitComponents);
      const protectedStock = new Map<string,number>();
      for (const order of next.sales.filter(isActiveOrder)) {
        const rows = order.id === sale.id ? sale.items! : orderItems(order);
        for (const row of rows) {
          if (order.id === sale.id && row.id === item.id) continue;
          for (const [id, reserved] of stockReservations(row)) protectedStock.set(id,(protectedStock.get(id) || 0)+reserved);
        }
      }
      for (const [id, quantity] of needed) {
        const product = next.products.find(p => p.id === id) || fail('Componente do kit não encontrado. Não foi feita nenhuma baixa.');
        if (command.kind === 'delivery' && (product.currentStock || 0) - (protectedStock.get(id) || 0) < quantity * command.quantity) {
          const choice = item.kitComponents.find(c => c.productId === id)!;
          fail(`Estoque insuficiente: ${choice.label} (${choice.aroma}). Produza ou escolha outro aroma antes de entregar.`);
        }
      }
      next.products = next.products.map(p => {
        const quantity = needed.get(p.id);
        return quantity && (command.kind === 'delivery' || command.restock)
          ? { ...p, currentStock: (p.currentStock || 0) + (command.kind === 'delivery' ? -1 : 1) * quantity * command.quantity } : p;
      });
      const delta = command.kind === 'delivery' ? -command.quantity : command.restock ? command.quantity : 0;
      for (const [id, quantity] of needed) next.stockMovements!.push({
        id: `${command.id}_kit_${id}`, date: command.date, targetId: id, type: 'product', quantity: delta * quantity,
        reason: command.kind === 'delivery' ? 'Entrega de kit' : command.restock ? 'Devolução de kit ao estoque' : 'Devolução de kit com perda', referenceId: sale.id,
      });
      if (command.kind === 'delivery' && item.kitPackaging?.length) {
        const plan = planAutomaticConsumption(item.kitPackaging, next.materials || [], next.products, command.quantity, {}, protectedStock);
        if (plan.errors.length || plan.hasStockShortage) fail(plan.errors[0] || 'Estoque insuficiente da embalagem do kit.');
        validateAutomaticManufacturing(plan.automaticManufacturing, next.productions);
        next.materials = next.materials?.map(m => {
          const d = plan.deductions.find(row => row.type === 'material' && row.targetId === m.id);
          return d ? { ...m, currentStock: Number((m.currentStock - d.quantityTotal).toFixed(4)), updatedAt: command.date } : m;
        });
        next.products = next.products.map(p => {
          const d = plan.deductions.find(row => row.type === 'product' && row.targetId === p.id);
          return d ? { ...p, currentStock: Number(((p.currentStock || 0) - d.quantityTotal).toFixed(4)) } : p;
        });
        next.stockMovements!.push(...plan.deductions.map((d,i) => ({ id:`${command.id}_pack_${i}`,date:command.date,targetId:d.targetId,type:d.type,quantity:-d.quantityTotal,reason:'Embalagem do kit',referenceId:sale.id })));
        next.stockMovements!.push(...automaticStockMovements(plan.automaticManufacturing,`${command.id}_pack_auto`,command.date,sale.id));
      }
      const split = getSaleItemFinancialSplit(item, next.products);
      const allocations = allocateCents(cents(sale.totalRevenue-(sale.shippingCharged||0)), sale.items!.map(row=>cents(row.quantity*row.unitPrice)));
      const prior = command.kind === 'return' ? sale.deliveryHistory?.find(e=>e.itemId===item.id&&e.kind==='delivery') : undefined;
      sale.deliveryHistory = [...(sale.deliveryHistory || []), { ...command,
        unitBusinessCost: prior?.unitBusinessCost ?? split.businessCostPerUnit,
        unitLaborRemuneration: prior?.unitLaborRemuneration ?? split.laborRemunerationPerUnit,
        unitRevenueCents: prior?.unitRevenueCents ?? allocations[sale.items!.indexOf(item)]/item.quantity }];
      sale.items = sale.items!.map(row => row.id !== item.id ? row : {
        ...row, deliveredQuantity:(row.deliveredQuantity || 0)+(command.kind==='delivery'?command.quantity:0),
        returnedQuantity:(row.returnedQuantity || 0)+(command.kind==='return'?command.quantity:0),
        stockConsumedQuantity: net + (command.kind === 'delivery' ? command.quantity : -command.quantity),
        reservedQuantity: Math.max(0,(row.reservedQuantity || 0)-(command.kind==='delivery'?command.quantity:0)),
        kitComponents: row.kitComponents!.map(c=>({...c,reserved:Math.max(0,(c.reserved || 0)-(command.kind==='delivery'?command.quantity*c.quantity:0))})),
      });
      sale.deliveryStatus = deliveryStatus(sale); sale.deliveryActualDate = sale.deliveryStatus === 'entregue' ? command.date : undefined; save(sale);
      validateFinanceData(finance);
      if(next.sales.some(s=>orderPaid(s,finance)<0))fail('O movimento depende de valores já devolvidos. Confira os estornos antes de continuar.');
      return next;
    }
    let productId = item.isCustom ? item.customProductId : item.productId;
    let product = next.products.find(p => p.id === productId);
    if (command.kind === 'delivery' && item.isCustom && !product) {
      product = customDeliveryProduct(sale, item, `custom_prod_${command.id}`, command.date, next.materials || [], next.products);
      productId = product.id;
      next.products.push(product);
    }
    let manufacturedQuantity = 0;
    if (command.kind === 'delivery') {
      if (!product) fail('Produto do pedido não encontrado.');
      const protectedStock = new Map<string, number>();
      for (const order of next.sales.filter(isActiveOrder)) for (const row of orderItems(order)) {
        if (order.id === sale.id && !row.kitComponents?.length) continue;
        for (const [id, quantity] of stockReservations(row)) protectedStock.set(id, (protectedStock.get(id) || 0) + quantity);
      }
      const plan = planAutomaticConsumption([{ id: item.id || product.id, type: 'product', targetId: product.id, name: product.name, unit: 'un', quantity: command.quantity, unitCost: product.unitCostFromBatch || item.unitCost, totalCost: 0 }], next.materials || [], next.products, 1, {}, protectedStock);
      if (plan.errors.length) fail(plan.errors[0]);
      if (plan.hasStockShortage) fail('Estoque insuficiente dos materiais necessários para esta entrega.');
      validateAutomaticManufacturing(plan.automaticManufacturing, next.productions);
      manufacturedQuantity = plan.automaticManufacturing.filter(event => event.type === 'product' && event.targetId === product.id).reduce((sum,event)=>sum+event.quantity,0);
      next.materials = next.materials?.map(material => { const deduction = plan.deductions.find(row => row.type === 'material' && row.targetId === material.id); return deduction ? { ...material, currentStock: Number((material.currentStock - deduction.quantityTotal).toFixed(4)), updatedAt: command.date } : material; });
      next.products = next.products.map(value => { const deduction = plan.deductions.find(row => row.type === 'product' && row.targetId === value.id); return deduction ? { ...value, currentStock: Number(((value.currentStock || 0) - deduction.quantityTotal).toFixed(4)) } : value; });
      next.stockMovements!.push(...plan.deductions.filter(row => row.type !== 'product' || row.targetId !== product.id).map((row, index) => ({ id: `${command.id}_ingredient_${index}`, date: command.date, targetId: row.targetId, type: row.type, quantity: -row.quantityTotal, reason: 'Insumo para entrega com produção automática', referenceId: sale.id })));
      next.stockMovements!.push(...automaticStockMovements(plan.automaticManufacturing, command.id, command.date, sale.id).filter(movement => movement.type !== 'product' || movement.targetId !== product.id || movement.quantity > 0));
    }
    const delta = command.kind === 'delivery' ? -command.quantity : command.restock ? command.quantity : 0;
    if (command.kind === 'return') next.products = next.products.map(p => p.id === productId ? { ...p, currentStock: (p.currentStock || 0) + delta } : p);
    const estimated = product ? getProductFinancialSplit(product) : {businessCostPerUnit:item.unitCost,laborRemunerationPerUnit:0};
    const deliveryBusinessCost = manufacturedQuantity && product ? ((command.quantity-manufacturedQuantity)*(product.inventoryBusinessCost ?? estimated.businessCostPerUnit)+manufacturedQuantity*estimated.businessCostPerUnit)/command.quantity : product?.inventoryBusinessCost ?? item.unitBusinessCost ?? estimated.businessCostPerUnit;
    const deliveryLaborCost = manufacturedQuantity && product ? ((command.quantity-manufacturedQuantity)*(product.inventoryLaborCost ?? estimated.laborRemunerationPerUnit)+manufacturedQuantity*estimated.laborRemunerationPerUnit)/command.quantity : product?.inventoryLaborCost ?? item.unitLaborRemuneration ?? estimated.laborRemunerationPerUnit;
    const allocated = allocateCents(cents(sale.totalRevenue-(sale.shippingCharged||0)),sale.items!.map(it=>cents(it.quantity*it.unitPrice)));
    const priorEvent = sale.deliveryHistory?.find(e=>e.itemId===item.id&&e.kind==='delivery');
    const event: DeliveryEvent = { ...command, unitBusinessCost: command.kind==='return' ? priorEvent?.unitBusinessCost ?? item.unitBusinessCost ?? estimated.businessCostPerUnit : deliveryBusinessCost, unitLaborRemuneration: command.kind==='return' ? priorEvent?.unitLaborRemuneration ?? item.unitLaborRemuneration ?? estimated.laborRemunerationPerUnit : deliveryLaborCost, unitRevenueCents: command.kind==='return' ? priorEvent?.unitRevenueCents ?? allocated[sale.items!.findIndex(it=>it.id===item.id)]/item.quantity : allocated[sale.items!.findIndex(it=>it.id===item.id)]/item.quantity };
    if(command.kind==='return' && command.restock && product) next.products=next.products.map(p=>p.id===product.id?{...p,inventoryBusinessCost:((product.currentStock||0)*(product.inventoryBusinessCost??estimated.businessCostPerUnit)+command.quantity*(event.unitBusinessCost||0))/((product.currentStock||0)+command.quantity),inventoryLaborCost:((product.currentStock||0)*(product.inventoryLaborCost??estimated.laborRemunerationPerUnit)+command.quantity*(event.unitLaborRemuneration||0))/((product.currentStock||0)+command.quantity)}:p);
    sale.deliveryHistory = [...(sale.deliveryHistory || []), event];
    sale.items = sale.items!.map(it => it.id === item.id ? {
      ...it,
      ...(command.kind === 'delivery' && it.isCustom ? {
        customProductId: productId,
        customProducedQuantity: (it.customProducedQuantity || 0) + manufacturedQuantity,
        customProducedAt: manufacturedQuantity > 0 ? command.date : it.customProducedAt,
        costIncomplete: it.costIncomplete || !product!.items.length,
      } : {}),
      deliveredQuantity: (it.deliveredQuantity || 0) + (command.kind === 'delivery' ? command.quantity : 0),
      returnedQuantity: (it.returnedQuantity || 0) + (command.kind === 'return' ? command.quantity : 0),
      stockConsumedQuantity: net + (command.kind === 'delivery' ? command.quantity : -command.quantity),
      reservedQuantity: Math.max(0, (it.reservedQuantity || 0) - (command.kind === 'delivery' ? command.quantity : 0)),
    } : it);
    sale.deliveryStatus = deliveryStatus(sale); sale.deliveryActualDate = sale.deliveryStatus === 'entregue' ? command.date : undefined; save(sale);
    next.stockMovements!.push({ id: command.id, date: command.date, targetId: productId || '', type: 'product', quantity: delta, reason: command.kind === 'delivery' ? 'Entrega' : command.restock ? 'Devolução ao estoque' : 'Devolução com perda', referenceId: sale.id });
  }
  if(command.type==='refund_order') {
    if(finance.entries.some(e=>e.id===command.id))return source;
    const sale=migrateFinanceOrder(findOrder(command.saleId));
    if(!isActiveOrder(sale))fail('Use o histórico do cancelamento para este pedido.');
    const weights=sale.items!.map(it=>cents(it.quantity*it.unitPrice));
    const revenues=allocateCents(cents(sale.totalRevenue-(sale.shippingCharged||0)),weights);
    const returnedValue=sale.items!.reduce((n,it,i)=>n+Math.round(revenues[i]*(it.returnedQuantity||0)/it.quantity),0);
    if(command.amountCents>returnedValue-(sale.returnAdjustmentCents||0))fail('O valor supera as peças devolvidas ainda não compensadas.');
    entry(makeEntry(command.destination==='credit'?'credit_release':'refund', money(command.amountCents),{id:command.id,saleId:sale.id,customerId:sale.customerId,date:command.date,account:command.account,note:'Compensação de devolução parcial'}));
    save({...sale,returnAdjustmentCents:(sale.returnAdjustmentCents||0)+command.amountCents});
  }
  if (command.type === 'cancel_order') {
    const sale = migrateFinanceOrder(findOrder(command.saleId));
    if (sale.commercialStatus === 'cancelled') return source;
    if (sale.items!.some(it => (it.deliveredQuantity || 0) > (it.returnedQuantity || 0))) fail('Registre a devolução dos itens entregues antes de cancelar.');
    const paid = orderPaid(sale, finance);
    if (paid > 0) {
      if (command.destination === 'credit' && !sale.customerId) fail('Selecione o cliente para devolver o valor em crédito.');
      const usedCredit=activeEntries(finance).filter(e=>e.saleId===sale.id).reduce((n,e)=>n+(e.kind==='credit_use'?e.amountCents:e.kind==='credit_release'?-(e.restoredCreditCents||0):0),0);
      const concessions=activeEntries(finance).filter(e=>e.saleId===sale.id&&e.kind==='credit_use').reduce((n,e)=>n+(e.concessionCents||0),0);
      if(command.destination==='credit') entry({ id:command.id,kind:'credit_release',saleId:sale.id,customerId:sale.customerId,amountCents:paid,concessionCents:Math.min(paid,concessions),date:command.date,createdAt:new Date().toISOString(),note:'Cancelamento do pedido',account:'Principal' });
      else {
        const restore=Math.min(paid,usedCredit);
        if(restore>0)entry({id:`${command.id}_credit`,kind:'credit_release',saleId:sale.id,customerId:sale.customerId,amountCents:restore,concessionCents:Math.min(restore,concessions),date:command.date,createdAt:new Date().toISOString(),note:'Cancelamento: crédito original restaurado'});
        if(paid>restore)entry({id:command.id,kind:'refund',saleId:sale.id,customerId:sale.customerId,amountCents:paid-restore,date:command.date,createdAt:new Date().toISOString(),note:'Cancelamento do pedido',account:'Principal'});
      }
    }
    save({ ...sale, commercialStatus: 'cancelled', cancelledAt: command.date, items: sale.items!.map(clearReservations) });
  }
  validateFinanceData(finance);
  if(next.sales.some(s=>orderPaid(s,finance)<0))fail('O movimento depende de valores já devolvidos. Confira os estornos antes de continuar.');
  return next;
}
export function deliveryStatus(sale: Sale): Sale['deliveryStatus'] {
  const items = orderItems(sale); const net = items.reduce((s, it) => s + (it.deliveredQuantity || 0) - (it.returnedQuantity || 0), 0);
  return net <= 0 ? 'pendente_entrega' : items.every(it => (it.deliveredQuantity || 0) - (it.returnedQuantity || 0) >= it.quantity) ? 'entregue' : 'parcial';
}
export function allocateCents(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, v) => s + v, 0); if (!sum) return weights.map(() => 0);
  const raw = weights.map(w => total * w / sum), result = raw.map(Math.floor);
  const indices = raw.map((v, i) => ({ i, rest: v - result[i] })).sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (let remaining = total - result.reduce((s, v) => s + v, 0), i = 0; remaining > 0; remaining--, i++) result[indices[i % indices.length].i]++;
  return result;
}
export const makeEntry = (kind: FinanceEntry['kind'], amount: number, fields: Partial<FinanceEntry> = {}): FinanceEntry => ({ id: newId(), kind, amountCents: cents(amount), date: localDateString(), createdAt: new Date().toISOString(), account: 'Principal', ...fields });
