import React, { useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Search } from 'lucide-react';
import type { FinanceData, Product, Purchase, Sale, StockMovement } from '../types';
import { aggregateReportLines, recordedSalesReport, salesReportLines } from '../utils/salesReports';
import { activeEntries, cashEffect, cents, emptyFinance, isActiveOrder, money, orderBalance, orderItems } from '../utils/financeLedger';
import { formatCurrency, formatDate, formatNumber, formatPercent } from '../utils/formatters';
import { localDateString } from '../utils/localDate';
import { formatOrderNumber } from '../utils/orderNumbers';

interface ReportsViewProps {
  stockMovements?: StockMovement[];
  sales: Sale[];
  purchases: Purchase[];
  products: Product[];
  finance?: FinanceData;
  onOpenPurchaseHistory?: () => void;
  onOpenFinance?: () => void;
  onOpenSale: (id: string) => void;
  backLabel: string;
  onBack: () => void;
}

const currency = (value: number) => formatCurrency(money(value));
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR').trim();
const field = 'w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2 text-base text-stone-900';
const panel = 'min-w-0 rounded-2xl border border-[#e5dad1] bg-white';
const monthLabel = (month: string) => month === 'all' ? 'Todo o histórico' :
  new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(month + '-01T12:00:00Z'));

export function ReportsView(props: ReportsViewProps) {
  const { sales, finance, purchases, stockMovements = [], onOpenSale, backLabel, onBack } = props;
  const [month, setMonth] = useState(localDateString().slice(0, 7));
  const [query, setQuery] = useState('');
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const { records, totalCents } = useMemo(() => recordedSalesReport(sales, month), [sales, month]);
  const months = useMemo(() => [...new Set([localDateString().slice(0, 7),
    ...[...sales, ...purchases, ...stockMovements, ...(finance?.entries || [])].map(row => row.date.slice(0, 7)),
    ...(finance?.bills || []).map(bill => bill.competenceDate.slice(0, 7))
  ].filter(value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value)))].sort().reverse(), [sales, finance, purchases, stockMovements]);
  const term = normalize(query);
  const list = records.map(sale => {
    const location = sale.consignmentLocationId && finance?.consignmentLocations?.find(item => item.id === sale.consignmentLocationId);
    const name = location ? location.name : sale.customerName || (sale.consignmentLocationId ? 'Local consignado' : 'Cliente avulso');
    const number = sale.orderNumber ? formatOrderNumber(sale.orderNumber) : '';
    const description = sale.consignmentLocationId ? 'Consignação' : number ? `Pedido #${number}` : 'Pedido';
    const products = orderItems(sale).map(item => item.productName).filter(Boolean);
    return { sale, name, number, description, products };
  }).filter(({ name, number, products, description }) => !term || normalize([name, number, description, ...products].join(' ')).includes(term));
  const visibleCents = list.reduce((sum, row) => sum + cents(row.sale.totalRevenue), 0);

  return <div className="liare-sales-report mx-auto max-w-4xl space-y-5 pb-6">
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <button type="button" onClick={onBack} className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-[#92553f]">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />{backLabel}
        </button>
        <h2 className="mt-1 text-2xl font-bold tracking-tight text-stone-900">Vendas por mês</h2>
      </div>
      <label className="block w-full min-w-0 text-xs font-semibold text-stone-700 sm:w-52">
        Mês
        <select aria-label="Período de vendas" className={`${field} mt-1 min-h-11`} value={month}
          onChange={event => setMonth(event.target.value)}>
          {months.map(value => <option key={value} value={value}>{monthLabel(value)}</option>)}
          <option value="all">Todo o histórico</option>
        </select>
      </label>
    </header>
    <section aria-label="Total das vendas" className="rounded-2xl border border-[#dfc5b8] bg-[#f7eae2] px-4 py-4 sm:px-5">
      <p className="text-sm font-semibold text-[#75452f]">Total registrado</p>
      <strong data-testid="reported-sales-total" className="mt-1 block break-words text-3xl font-bold text-[#603827]">{currency(totalCents)}</strong>
      <p className="mt-1 text-sm text-[#75452f]">{records.length} {records.length === 1 ? 'lançamento' : 'lançamentos'}</p>
      <p className="mt-2 text-xs leading-relaxed text-stone-700">É a soma dos pedidos confirmados e das vendas consignadas pela data do lançamento, com frete quando cobrado. Não é o valor recebido no mês.</p>
    </section>
    <section aria-label="Lançamentos que compõem o total" className={panel}>
      <div className="border-b border-stone-200 p-4">
        <h3 className="text-base font-bold">Lançamentos</h3>
        {records.length > 0 && <label className="relative mt-3 block">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-stone-500" />
          <input type="search" aria-label="Buscar lançamento" className={`${field} pl-9`} placeholder="Cliente, pedido ou produto"
            value={query} onChange={event => setQuery(event.target.value)} />
        </label>}
        {term && records.length > 0 && <p role="status" className="mt-2 text-xs text-stone-600">{list.length} {list.length === 1 ? 'resultado' : 'resultados'} · {currency(visibleCents)} na busca</p>}
      </div>
      {list.length ? <ul className="divide-y divide-stone-100">
        {list.map(({ sale, name, description, products }) => <li key={sale.id}>
          <button type="button" onClick={() => onOpenSale(sale.id)}
            className="flex w-full min-w-0 items-center gap-2 px-4 py-3.5 text-left hover:bg-[#faf5f0] focus-visible:outline-2 focus-visible:outline-[#92553f]">
            <span className="min-w-0 flex-1">
              <span className="block break-words text-sm font-semibold text-stone-900">{name}</span>
              <span className="mt-0.5 block text-xs text-stone-600">{formatDate(sale.date)} · {description}</span>
              {products.length > 0 && <span className="mt-1 block truncate text-xs text-stone-600">{products[0]}{products.length > 1 && ` + ${products.length - 1}`}</span>}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <strong className="whitespace-nowrap text-sm tabular-nums text-stone-900">{currency(cents(sale.totalRevenue))}</strong>
              <ChevronRight aria-hidden="true" className="h-4 w-4 text-[#92553f]" />
            </span>
          </button>
        </li>)}
      </ul> : <p className="p-4 text-sm text-stone-600">{records.length ? 'Nenhum lançamento corresponde à busca.' : 'Nenhuma venda registrada neste período.'}</p>}
    </section>
    <details className={`${panel} group`} onToggle={event => setAnalysisOpen(event.currentTarget.open)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-stone-800 [&::-webkit-details-marker]:hidden">
        Análise de produtos e custos <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-[#92553f] group-open:rotate-180" />
      </summary>
      {analysisOpen && <ReportAnalysis {...props} month={month} />}
    </details>
  </div>;
}

function ReportAnalysis({ sales, purchases, products, stockMovements = [], finance = emptyFinance(),
  onOpenPurchaseHistory, onOpenFinance, month }: ReportsViewProps & { month: string }) {
  const [basis, setBasis] = useState<'orders'|'delivered'>('delivered');
  const [family, setFamily] = useState('all');
  const [fragrance, setFragrance] = useState('all');
  const lines = useMemo(() => salesReportLines(sales, products, finance, month, basis)
    .filter(line => (family === 'all' || line.family === family) && (fragrance === 'all' || line.fragrance === fragrance)),
    [sales, products, finance, month, basis, family, fragrance]);
  const rankings = useMemo(() => aggregateReportLines(lines), [lines]);
  const matches = (date: string) => month === 'all' || date.startsWith(month);
  const sum = (field: 'revenueCents' | 'businessCostCents' | 'laborCents' | 'feeCents' | 'commissionCents' | 'concessionCents') =>
    lines.reduce((total, line) => total + line[field], 0);
  const revenue = sum('revenueCents'), cost = sum('businessCostCents'), labor = sum('laborCents'), fees = sum('feeCents');
  const commissions = sum('commissionCents'), concessions = sum('concessionCents');
  const productById = new Map(products.map(product => [product.id, product]));
  const losses = stockMovements.filter(move => move.locationId && move.consignment?.kind === 'loss' && matches(move.date)
    && (family === 'all' || productById.get(move.targetId)?.productFamily === family)
    && (fragrance === 'all' || productById.get(move.targetId)?.fragrance === fragrance))
    .reduce((total, move) => total - cents(move.quantity * (move.businessUnitCost || 0)), 0);
  const shipping = family === 'all' && fragrance === 'all' ? sales.filter(isActiveOrder).filter(sale => matches(basis === 'orders'
    ? sale.date : sale.deliveryHistory?.find(event => event.kind === 'delivery')?.date ||
    (sale.deliveryStatus === 'entregue' ? sale.deliveryActualDate || sale.date : '0000-00-00')))
    .reduce((total, sale) => total + cents(sale.shippingCharged || 0), 0) : 0;
  const contribution = revenue + shipping - cost - fees - concessions - commissions;
  const expense = finance.bills.filter(bill => !bill.cancelledAt && !bill.purchaseId && !bill.includedInRecipeCosts
    && bill.category !== 'Investimento' && matches(bill.competenceDate)).reduce((total, bill) => total + bill.amountCents, 0);
  const cash = finance.entries.filter(entry => matches(entry.date)).reduce((total, entry) => total + cashEffect(entry, finance), 0);
  const refunds = activeEntries(finance).filter(entry => entry.kind === 'refund' && matches(entry.date)).reduce((total, entry) => total + entry.amountCents, 0);
  const overview = [
    ['Valor das peças (sem frete)', revenue], ['Frete cobrado', shipping], ['Custo empresarial das peças', cost],
    ['Taxas atribuídas', fees], ['Comissões de consignação', commissions], ['Cortesias utilizadas', concessions],
    ['Contribuição das vendas', contribution], ['Remuneração estimada', labor], ['Lucro comercial das peças', contribution - labor],
    ['Despesas adicionais do período', expense], ['Perdas em consignação', losses], ['Resultado antes da remuneração', contribution - expense - losses],
  ] as const;
  const balance = sales.filter(isActiveOrder).reduce((total, sale) => total + orderBalance(sale, finance), 0);
  const spend = purchases.filter(purchase => !purchase.cancelledAt && matches(purchase.date)).reduce((total, purchase) => total + cents(purchase.totalAmount), 0);
  const link = 'inline-flex min-h-10 items-center rounded-lg text-sm font-semibold text-[#92553f] underline underline-offset-2';

  return <div className="space-y-4 border-t border-stone-200 p-4">
    <p className="text-sm text-stone-600">Esta análise pode usar a data de entrega em vez da data do pedido. Os filtros abaixo valem só para os produtos e custos.</p>
    <div className="grid min-w-0 gap-2 sm:grid-cols-3">
      <label className="block min-w-0 text-xs font-medium">Base da análise
        <select className={`${field} mt-1`} value={basis} onChange={event => setBasis(event.target.value as typeof basis)}>
          <option value="delivered">Peças entregues</option><option value="orders">Pedidos confirmados</option>
        </select>
      </label>
      <label className="block min-w-0 text-xs font-medium">Família
        <select className={`${field} mt-1`} value={family} onChange={event => setFamily(event.target.value)}>
          <option value="all">Todas as famílias</option>
          {[...new Set(products.map(product => product.productFamily).filter(Boolean))].map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <label className="block min-w-0 text-xs font-medium">Aroma
        <select className={`${field} mt-1`} value={fragrance} onChange={event => setFragrance(event.target.value)}>
          <option value="all">Todos os aromas</option>
          {[...new Set(products.map(product => product.fragrance).filter(Boolean))].map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
    </div>
    <dl className="divide-y divide-stone-100 rounded-xl border border-stone-200 px-3">
      {overview.map(([label, value]) => <Metric key={label} label={label} value={currency(value)} />)}
    </dl>
    <p className="text-xs leading-relaxed text-stone-600">A contribuição inclui remuneração e não é saldo para retirada. Despesas adicionais excluem os custos indiretos já estimados nas receitas. Descontos são distribuídos entre os itens. Em pedidos antigos sem histórico de entrega, usa-se a data registrada ou a data do pedido.</p>
    {lines.some(line => line.legacy || line.incomplete) && <p role="status" className="text-sm text-amber-800">Há {lines.filter(line => line.legacy).length} linhas antigas sem separação de remuneração e {lines.filter(line => line.incomplete).length} com custo incompleto.</p>}
    <div>
      <h3 className="mb-2 text-sm font-bold">Resultado por produto</h3>
      <div className="divide-y divide-stone-200 rounded-xl border border-stone-200 px-3">
        {rankings.map(line => {
          const result = line.revenueCents - line.businessCostCents - line.feeCents - line.concessionCents - line.commissionCents;
          return <details key={line.productId}>
            <summary className="cursor-pointer py-3 text-sm font-medium text-stone-800">{line.name} · {formatNumber(line.quantity)} un. · {currency(line.revenueCents)}</summary>
            <dl className="mb-2 divide-y divide-stone-100">
              <Metric label="Comissão" value={currency(line.commissionCents)} />
              <Metric label="Custo" value={currency(line.businessCostCents)} />
              <Metric label="Trabalho" value={currency(line.laborCents)} />
              <Metric label="Contribuição" value={currency(result)} />
              <Metric label="Margem" value={formatPercent(line.revenueCents > 0 ? result / line.revenueCents * 100 : 0)} />
            </dl>
            {line.incomplete && <p className="pb-3 text-xs text-amber-800">Custo incompleto</p>}
          </details>;
        })}
        {!rankings.length && <p className="py-3 text-sm text-stone-600">Nenhuma peça neste período e filtro.</p>}
      </div>
    </div>
    <div>
      <h3 className="mb-2 text-sm font-bold">Caixa e compras</h3>
      <dl className="divide-y divide-stone-100 rounded-xl border border-stone-200 px-3">
        <Metric label="Movimento de caixa no período" value={currency(cash)} />
        <Metric label="A receber dos pedidos (todos os meses)" value={currency(balance)} />
        <Metric label="Reembolsos em dinheiro no período" value={currency(refunds)} />
        <Metric label="Compras no período" value={currency(spend)} />
      </dl>
      <div className="flex flex-wrap gap-x-4">
        {onOpenFinance && <button type="button" className={link} onClick={onOpenFinance}>Abrir financeiro</button>}
        {onOpenPurchaseHistory && <button type="button" className={link} onClick={onOpenPurchaseHistory}>Ver compras</button>}
        <button type="button" className={link} onClick={() => window.print()}>Imprimir análise</button>
      </div>
    </div>
  </div>;
}

function Metric({ label, value }: { key?: string; label: string; value: string }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 py-2.5 text-sm">
    <dt className="text-stone-700">{label}</dt><dd className="whitespace-nowrap font-semibold tabular-nums">{value}</dd>
  </div>;
}
