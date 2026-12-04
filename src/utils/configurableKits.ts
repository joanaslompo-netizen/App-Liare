import type { KitComponent, Product, RecipeItem, SaleItem } from '../types';
import { getProductModels, getVariantLabel } from './productModels';
import { getProductFinancialSplit } from './financials';

export const kitModels = (products: Product[]) => getProductModels(products.filter(p => !p.kitSlots?.length));
export function kitOptions(products: Product[], modelId: string) {
  const model = kitModels(products).find(m => m.id === modelId);
  return model?.products.filter(p => !p.isPaused).map(product => ({ product, label: getVariantLabel(product, model) })) || [];
}
export function pickKit(kit: Product, selections: Record<string, string>, products: Product[]): KitComponent[] {
  return (kit.kitSlots || []).map(slot => {
    const option = kitOptions(products, slot.modelId).find(o => o.product.id === selections[slot.id]);
    if (!option) throw new Error(`Escolha o aroma: ${slot.label}.`);
    return { slotId: slot.id, productId: option.product.id, label: slot.label, aroma: option.label,
      quantity: slot.quantity, reserved: 0 };
  });
}
export function kitLineFields(kit: Product, components: KitComponent[], products: Product[]): Partial<SaleItem> {
  if (!components.length) return {};
  const split = getProductFinancialSplit(kit);
  const cost = components.reduce((s, c) => {
    const p = products.find(p => p.id === c.productId)!;
    const estimate = getProductFinancialSplit(p);
    return { business: s.business + c.quantity * (p.inventoryBusinessCost ?? estimate.businessCostPerUnit),
      labor: s.labor + c.quantity * (p.inventoryLaborCost ?? estimate.laborRemunerationPerUnit) };
  }, { business: split.businessCostPerUnit, labor: split.laborRemunerationPerUnit });
  return { kitComponents: components, kitPackaging: kit.items, unitCost: cost.business + cost.labor,
    unitBusinessCost: cost.business, unitLaborRemuneration: cost.labor };
}
export const kitSummary = (item: Pick<SaleItem,'kitComponents'>) =>
  item.kitComponents?.map(c => `${c.label}: ${c.aroma}`).join(' · ') || '';
export const kitSignature = (item: Pick<SaleItem,'kitComponents'>) =>
  JSON.stringify(item.kitComponents?.map(c => [c.slotId,c.productId,c.quantity]) ?? []);
export function combineComponents(components: KitComponent[]): Map<string,number> {
  const amounts = new Map<string,number>();
  for (const c of components) amounts.set(c.productId, (amounts.get(c.productId) || 0) + c.quantity);
  return amounts;
}
export function stockReservations(item: SaleItem): [string,number][] {
  if (item.kitComponents?.length) return item.kitComponents.map(c => [c.productId,c.reserved || 0]);
  const id = item.isCustom ? item.customProductId : item.productId;
  return id ? [[id,item.reservedQuantity || 0]] : [];
}
export function clearReservations(item: SaleItem): SaleItem {
  return { ...item, reservedQuantity: 0,
    ...(item.kitComponents ? { kitComponents: item.kitComponents.map(c => ({...c,reserved:0})) } : {}) };
}
export function withoutReservations(item: SaleItem) {
  const { reservedQuantity, ...rest } = item;
  return { ...rest, ...(item.kitComponents ? { kitComponents: item.kitComponents.map(({reserved, ...c}) => c) } : {}) };
}
/** Reserve real components, including incomplete kits, but count only complete kits as ready. */
export function reserveLine(item: SaleItem, available: Map<string,number>): SaleItem {
  const remaining = Math.max(0, item.quantity - (item.deliveredQuantity || 0) + (item.returnedQuantity || 0));
  const take = (id: string, demand: number) => {
    const total = available.get(id) || 0;
    const n = Math.min(demand, Math.max(0,total)); available.set(id,total-n); return n;
  };
  if (item.kitComponents?.length) {
    const need = combineComponents(item.kitComponents);
    const took = new Map([...need].map(([id, qty]) => [id, take(id, remaining * qty)]));
    const ready = Math.min(remaining, ...[...need].map(([id, qty]) => Math.floor((took.get(id) || 0)/qty)));
    return { ...item, reservedQuantity: ready, kitComponents: item.kitComponents.map(c => {
      const reserved = Math.min(remaining*c.quantity,took.get(c.productId) || 0);
      took.set(c.productId,(took.get(c.productId) || 0)-reserved);
      return { ...c, reserved };
    }) };
  }
  const id = item.isCustom ? item.customProductId : item.productId;
  return { ...item, reservedQuantity: id ? take(id,remaining) : 0 };
}
export const validPackaging = (rows: RecipeItem[]) =>
  rows.every(r => r.type === 'material' && r.selectionMode !== 'category' && r.quantity > 0);
