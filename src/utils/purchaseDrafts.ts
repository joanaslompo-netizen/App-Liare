import type { Material, PurchaseItem, Supplier, UnitOfMeasure } from '../types';
import { UNIT_LABELS } from './formatters';
import { localDateString } from './localDate';
import { workspaceStorage } from './workspaceStorage';

export interface QuickMaterialDraft { name: string; category: string; unit: UnitOfMeasure }
export interface PurchaseDraft {
  id: string;
  savedAt: string;
  date: string;
  supplierId: string;
  freeSupplierName: string;
  invoiceNumber: string;
  shippingCost: string;
  notes: string;
  updateStock: boolean;
  awaitingReceipt?: boolean;
  expectedDeliveryDate?: string;
  paymentType: 'paid' | 'later' | 'card';
  cardId: string;
  installments: number;
  dueDate: string;
  account: string;
  items: PurchaseItem[];
  selectedMatId: string;
  qty: string;
  pricePaid: string;
  quickMaterial: QuickMaterialDraft | null;
}
const key = (scope: string) => `purchase-drafts-v1:${scope}`;
export function readPurchaseDrafts(scope: string): PurchaseDraft[] {
  try {
    const data: unknown = JSON.parse(workspaceStorage.getItem(key(scope)) || '[]');
    if (!Array.isArray(data)) return [];
    return data.filter((row): row is PurchaseDraft => !!row && typeof row.id==='string' &&
      typeof row.savedAt==='string' && Array.isArray(row.items) && typeof row.date==='string');
  } catch { return []; }
}
export function writePurchaseDrafts(scope: string, drafts: PurchaseDraft[]) {
  return workspaceStorage.setItemDurably(key(scope),JSON.stringify(drafts));
}
export const normalizeMaterialName = (name: string) =>
  name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim().replace(/\s+/g,' ');
const stockUnit = (unit: UnitOfMeasure): UnitOfMeasure => unit==='kg'?'g':unit==='l'?'ml':unit==='m'?'cm':unit;
export function makeQuickPurchaseMaterial(input: QuickMaterialDraft, id: string, existing: Material[], supplier?: Supplier): Material {
  const name=input.name.trim().replace(/\s+/g,' ');
  if (!name) throw new Error('Informe o nome do material.');
  if (existing.some(m=>normalizeMaterialName(m.name)===normalizeMaterialName(name)))
    throw new Error('Já existe um material com esse nome. Pesquise por ele para não cadastrar em duplicidade.');
  if (!Object.prototype.hasOwnProperty.call(UNIT_LABELS,input.unit)) throw new Error('Escolha a unidade de compra.');
  const date=localDateString();
  return {
    id, name, category:input.category.trim() || 'Outros', materialType:'internal', usageType:'consumable',
    unit:stockUnit(input.unit), packageUnit:input.unit, packageQuantity:1, packagePrice:0, unitCost:0, currentStock:0, minStock:0,
    supplierId:supplier?.id,supplierName:supplier?.name,createdAt:date,updatedAt:date,
  };
}
