import type { WixOperationalOrder } from './wixOperationalOrders';

export type WixOrderSnapshot = { orders: WixOperationalOrder[]; checkedAt: string };
const CACHE_KEY = 'liare:wix-open-orders:v1:';
const orderStatuses = new Set(['APPROVED', 'PENDING']);
const openFulfillment = new Set(['NOT_FULFILLED', 'PARTIALLY_FULFILLED']);
const aroma = /^aromas?$|^aroma da (primeira|segunda) vela$/i;

export function parseWixOrderSnapshot(data: unknown): WixOrderSnapshot | null {
  if (!data || typeof data !== 'object') return null;
  const {orders, checkedAt} = data as Partial<WixOrderSnapshot>;
  if (typeof checkedAt !== 'string' || !Number.isFinite(Date.parse(checkedAt)) || !Array.isArray(orders)) return null;
  if (orders.some(o => !o || typeof o.id !== 'string' || typeof o.date !== 'string' ||
    (o.date !== '' && !Number.isFinite(Date.parse(o.date))) || !Array.isArray(o.items) ||
    o.items.some(i => !i || typeof i.id !== 'string' || typeof i.name !== 'string' ||
      !Number.isInteger(i.quantity) || !Array.isArray(i.options) ||
      i.options.some(opt => !opt || typeof opt.name !== 'string' || typeof opt.value !== 'string')))) return null;
  return { checkedAt, orders: orders.filter(o => orderStatuses.has(o.status) && openFulfillment.has(o.fulfillment)) };
}

export function readWixOrderSnapshot(store: Pick<Storage, 'getItem'>, uid: string): WixOrderSnapshot | null {
  try { return parseWixOrderSnapshot(JSON.parse(store.getItem(CACHE_KEY + uid) ?? 'null')); }
  catch { return null; }
}

// Device cache only: no buyer names or free-form personalization in the saved copy.
export function writeWixOrderSnapshot(store: Pick<Storage, 'setItem' | 'removeItem'>, uid: string, snapshot: WixOrderSnapshot) {
  try {
    store.setItem(CACHE_KEY + uid, JSON.stringify({
      checkedAt: snapshot.checkedAt,
      orders: snapshot.orders.map(o => ({
        id: o.id, number: o.number, date: o.date, customer: '', status: o.status, fulfillment: o.fulfillment, paid: o.paid,
        items: o.items.map(i => ({ id: i.id, name: i.name, quantity: i.quantity, sku: i.sku, ...(typeof i.catalogKey==='string'&&/^[a-z0-9-]{1,80}:[a-z0-9-]{0,80}$/.test(i.catalogKey)?{catalogKey:i.catalogKey}:{}), ...(i.packingGift===true?{packingGift:true}:{}),
          options: i.options.filter(opt => aroma.test(opt.name.trim())) })),
      })),
    }));
  } catch { clearWixOrderSnapshot(store, uid); }
}

export function clearWixOrderSnapshot(store: Pick<Storage, 'removeItem'>, uid: string) {
  try { store.removeItem(CACHE_KEY + uid); } catch { /* storing may be disabled */ }
}
