import type { Sale } from '../src/types';
import { emptyFinance } from '../src/utils/financeLedger';
import { localDateString } from '../src/utils/localDate';
import { DEFAULT_PRODUCTS, DEFAULT_SETTINGS } from '../src/utils/storage';

export function salesMonthFixture() {
  const month = localDateString().slice(0, 7);
  const prior = new Date(month + '-01T12:00:00Z');
  prior.setUTCDate(0);
  const priorMonth = prior.toISOString().slice(0, 7);
  const now = month + '-03', earlier = priorMonth + '-22';
  const product = { ...DEFAULT_PRODUCTS[0], id:'p', name: 'Vela Pera Silvestre', currentStock: 10 };
  const sale=(id: string, orderNumber: number, totalRevenue: number, date: string, patch: Partial<Sale> = {}): Sale => ({
    id, orderNumber, date, productId: 'p', productName: product.name, quantity: 1, unitPrice: totalRevenue, unitCost: 20,
    totalRevenue, totalCost: 20, totalProfit: totalRevenue - 20, marginPercent: 50, financialTracking: true,
    legacyPaidCents: 0, deliveryStatus: 'pendente_entrega', commercialStatus: 'confirmed', createdAt: date,
    items: [{ id: id+'_line', productId:'p', productName:product.name, quantity:1, unitPrice:totalRevenue, unitCost:20,
      totalCost:20, unitBusinessCost:15, unitLaborRemuneration:5 }], ...patch,
  });
  const sales = [
    sale('direct', 12, 110.25, now, { customerName: 'Márcia', shippingCharged: 10 }),
    sale('direct2', 11, 40.10, month + '-01', { customerName: 'Carolina Cliente Com um Nome Longo Para Testar a Linha do Celular' }),
    sale('consigned', 0, 25.05, month + '-04', { consignmentLocationId: 'shop', deliveryStatus: 'entregue', consignmentCommissionCents: 500 }),
    sale('previous', 10, 300, earlier, { customerName: 'Entregue este mês', deliveryStatus: 'entregue', deliveryActualDate: now }),
    sale('draft', 13, 700, now, { customerName: 'Ignorar rascunho', commercialStatus:'draft' }),
    sale('cancelled', 14, 800, now, { customerName: 'Ignorar cancelado', commercialStatus:'cancelled' }),
  ];
  return { month, priorMonth, data: { sales, products: [product], purchases: [], materials: [], productions: [],
    customers: [], paymentMethods: ['Pix'], suppliers: [], settings: { ...DEFAULT_SETTINGS, lastOrderNumber:14 }, todos:[], projects:[],
    finance: { ...emptyFinance(), consignmentLocations: [{ id:'shop', name:'Loja Parceira', commissionPercent:20, contact:'', notes:'', updatedAt:now }] }, stockMovements:[] } };
}
