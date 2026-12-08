import assert from 'node:assert/strict';
import type { Material, Purchase, StockMovement } from '../types';
import { applyFinanceCommand, emptyFinance, type FinanceCommand } from './financeLedger';
import { purchaseFingerprint, purchaseItemId } from './purchaseEditing';
import { DEFAULT_MATERIALS, DEFAULT_SETTINGS } from './storage';

const wax: Material = { ...DEFAULT_MATERIALS[0], id: 'wax', name: 'Cera de coco', unit: 'g', packageUnit: 'kg', packageQuantity: 1,
  currentStock: 1000, unitCost: .05, inventoryUnitCost: .05 };
const start = { settings: DEFAULT_SETTINGS, products: [], sales: [], purchases: [] as Purchase[], materials: [wax],
  stockMovements: [] as StockMovement[], finance: { ...emptyFinance(),
    cards: [{ id: 'nubank', name: 'Nubank', closingDay: 25, dueDay: 1, paymentAccount: 'Principal' }] } };
const input: Purchase = { id: 'wax-purchase', date: '2026-12-04', createdAt: '2026-12-04', expectedDeliveryDate: '2026-12-06',
  awaitingReceipt: true, supplierName: 'Mercado Livre', totalAmount: 95, shippingCost: 0,
  items: [{ materialId: 'wax', materialName: 'Cera de coco', quantity: 2, unit: 'kg', packagePrice: 47.5, totalPrice: 95 }] };
const register = { type: 'purchase', purchase: input, updateStock: false, paidNow: false, cardId: 'nubank',
  account: 'Principal', dueDate: '2027-01-01', installments: 1 } satisfies FinanceCommand;
assert.throws(() => applyFinanceCommand(start, { ...register, updateStock: true }), /só entra no estoque/);
assert.throws(() => applyFinanceCommand(start, { ...register, purchase: { ...input, expectedDeliveryDate: '2026-02-31' } }), /data válida/);
const pending = applyFinanceCommand(start, register);
assert.deepEqual(pending.materials, [wax]);
assert.equal(pending.stockMovements.length, 0);
assert.equal(pending.purchases[0].items[0].baseQuantity, 2000);
assert.equal(pending.finance.bills[0].amountCents, 9500);
assert.equal(pending.finance.bills[0].cardId, 'nubank');
const receive = { type: 'receive_purchase', purchaseId: input.id, date: '2026-12-06',
  expectedFingerprint: purchaseFingerprint(pending.purchases[0]) } satisfies FinanceCommand;
const redated = applyFinanceCommand(pending, { ...register, type: 'edit_purchase',
  purchase: { ...pending.purchases[0], expectedDeliveryDate: '2026-12-08' },
  expectedFingerprint: receive.expectedFingerprint, operationId: 'edit', date: '2026-12-05' });
assert.deepEqual(redated.materials, pending.materials);
assert.deepEqual(redated.finance, pending.finance);
assert.throws(() => applyFinanceCommand(redated, receive), /compra mudou/);
assert.throws(() => applyFinanceCommand(pending, { ...receive, date: '2026-12-03' }), /anterior/);
assert.throws(() => applyFinanceCommand({ ...pending, materials: [] }, receive), /materiais e quantidades/);

const changedPackage = { ...pending, materials: [{ ...wax, packageQuantity: 5 }] };
const received = applyFinanceCommand(changedPackage, receive);
assert.equal(received.purchases[0].awaitingReceipt, false);
assert.equal(received.purchases[0].receivedDate, '2026-12-06');
assert.equal(received.purchases[0].stockApplied, true);
assert.equal(received.materials[0].currentStock, 3000);
assert(Math.abs(received.materials[0].inventoryUnitCost! - 145 / 3000) < 1e-9);
assert.equal(received.stockMovements.length, 1);
assert.equal(received.stockMovements[0].quantity, 2000);
assert.equal(received.stockMovements[0].date, '2026-12-06');
assert.deepEqual(received.finance, pending.finance, 'Confirmar chegada não repete nem altera a fatura');
assert.equal(applyFinanceCommand(received, receive), received);
const cancelled = applyFinanceCommand(pending, { type: 'cancel_purchase', purchaseId: input.id, date: '2026-12-05' });
assert.deepEqual(cancelled.materials, pending.materials);
assert.equal(cancelled.stockMovements.length, 0);
assert.throws(() => applyFinanceCommand(cancelled, receive), /cancelada/);
const legacy = applyFinanceCommand(start, { ...register, purchase: { ...input, awaitingReceipt: undefined } });
assert.throws(() => applyFinanceCommand(legacy, receive), /não está aguardando/);
console.log('Recebimento: valores e estoque separados, conversão preservada e recebimento idempotente.');

// Two parcels may even contain separate lines for the same material.
const twoParcels = applyFinanceCommand(start, { ...register, purchase: {
  ...input, items: [
    { ...input.items[0], id: 'wax-a', quantity: 1, totalPrice: 40 },
    { ...input.items[0], id: 'wax-b', quantity: 1, totalPrice: 55 },
  ],
} });
const first = { ...receive, expectedFingerprint: purchaseFingerprint(twoParcels.purchases[0]), itemIds: ['wax-a'] };
for (const itemIds of [[], ['wax-a','wax-a'], ['missing']])
  assert.throws(() => applyFinanceCommand(twoParcels, { ...first, itemIds }), /Selecione somente itens/);
const partial = applyFinanceCommand(twoParcels, first);
assert.equal(partial.materials[0].currentStock,2000);
assert.equal(partial.materials[0].unitCost,.04);
assert.equal(partial.stockMovements.length,1);
assert.equal(partial.purchases[0].awaitingReceipt,true);
assert.equal(partial.purchases[0].stockApplied,undefined);
assert.deepEqual(partial.purchases[0].items.map(i=>i.receivedDate),['2026-12-06',undefined]);
assert.deepEqual(partial.finance,twoParcels.finance);
assert.throws(() => applyFinanceCommand(partial, first), /compra mudou/);
const reloaded = JSON.parse(JSON.stringify(partial)) as typeof partial;
const last = { ...first,date:'2026-12-08',expectedFingerprint:purchaseFingerprint(reloaded.purchases[0]),itemIds:[purchaseItemId(reloaded.purchases[0],1)] };
assert.throws(() => applyFinanceCommand(reloaded, { ...last,itemIds:['wax-a','wax-b'] }), /Selecione somente itens/);
const complete = applyFinanceCommand(reloaded,last);
assert.equal(complete.materials[0].currentStock,3000);
assert(Math.abs(complete.materials[0].inventoryUnitCost! -145/3000)<1e-9);
assert.deepEqual(complete.purchases[0].items.map(i=>i.receivedDate),['2026-12-06','2026-12-08']);
assert.equal(complete.purchases[0].awaitingReceipt,false);
assert.equal(complete.purchases[0].receivedDate,'2026-12-08');
assert.equal(new Set(complete.stockMovements.map(m=>m.id)).size,2);
assert.deepEqual(complete.finance,twoParcels.finance);
assert.equal(applyFinanceCommand(complete,last),complete);
assert.throws(() => applyFinanceCommand(partial,{ ...register,type:'edit_purchase',operationId:'change',date:'2026-12-07',
  expectedFingerprint:purchaseFingerprint(partial.purchases[0]),purchase:partial.purchases[0] }), /Conclua o recebimento/);
const undoPartial = applyFinanceCommand(partial,{type:'cancel_purchase',purchaseId:input.id,date:'2026-12-09'});
assert.equal(undoPartial.materials[0].currentStock,1000);
assert.equal(undoPartial.stockMovements.at(-1)?.quantity,-1000);
console.log('Recebimento parcial: conferiu pacotes em dias diferentes, histórico, repetição e cancelamento.');
