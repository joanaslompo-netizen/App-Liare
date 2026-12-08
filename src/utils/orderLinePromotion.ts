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

// The optional promotional field controls whether we store a comparison.
export const lineUnitPrice = (item: LinePrice) => item.originalUnitPrice ?? item.unitPrice;
export function lineWithPromotion(unitPrice: number, promotionalPrice?: number): LinePrice {
  return promotionalPrice == null
    ? { unitPrice, originalUnitPrice: undefined }
    : { unitPrice: promotionalPrice, originalUnitPrice: unitPrice };
}
export const editLineUnitPrice = (item: LinePrice, price: number) =>
  lineWithPromotion(price, item.originalUnitPrice == null ? undefined : item.unitPrice);
export const editLinePromotionalPrice = (item: LinePrice, price?: number) =>
  lineWithPromotion(lineUnitPrice(item), price);
