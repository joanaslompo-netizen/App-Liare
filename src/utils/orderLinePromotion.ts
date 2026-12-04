import type { SaleItem } from '../types';

type LinePrice = Pick<SaleItem,'unitPrice'|'originalUnitPrice'>;
const cents = (price: number) => Math.round(price * 100);

export function originalPriceForLine(reference: number | undefined, charged: number): number | undefined {
  if (reference == null || !Number.isFinite(reference) || !Number.isFinite(charged) || charged < 0) return undefined;
  const original = cents(reference);
  return original > cents(charged) ? original / 100 : undefined;
}
export const visibleOriginalPrice = (item: LinePrice) => originalPriceForLine(item.originalUnitPrice,item.unitPrice);
export const isValidLinePromotion = (item: LinePrice) => item.originalUnitPrice == null || visibleOriginalPrice(item) != null;
export const editedOriginalPrice = (item: LinePrice, charged: number, reference?: number) =>
  originalPriceForLine(item.originalUnitPrice ?? reference, charged);
