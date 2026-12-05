import React, { useMemo, useState } from 'react';
import { ArrowLeft, Store, Plus, Package, PackageMinus, ClipboardCheck, Wallet, SlidersHorizontal } from 'lucide-react';
import type { ConsignmentLocation, ConsignmentCountRow, FinanceData, Product, Sale, StockMovement } from '../types';
import type { FinanceAction } from './FinanceView';
import { activeEntries, cents, isActiveOrder, money, newId, orderBalance, orderPaid } from '../utils/financeLedger';
import { availableAtelier, consignmentChecks, consignmentFingerprint, consignmentLots, consignmentSaleMovements, consignmentStock, consignmentStockFingerprint, previewConsignmentCheck } from '../utils/consignments';
import { formatCurrency, formatDate, formatNumber } from '../utils/formatters';
import { localDateString } from '../utils/localDate';
import { FinancialAccountSelect } from './FinancialAccountSelect';
import { ProductModelPicker } from './ProductModelPicker';

const panel = 'min-w-0 rounded-2xl border border-[#e5dad1] bg-white p-4 sm:p-5';
const input = 'w-full min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base';
const primary = 'rounded-xl bg-[#b96f55] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50';
const secondary = 'rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold disabled:opacity-50';
const currency = (value: number) => formatCurrency(money(value));
const Field = ({ label, children }: { key?: string; label: string; children: React.ReactNode }) => <label className="block min-w-0 space-y-1 text-sm font-medium"><span>{label}</span>{children}</label>;
const Metric = ({ label, value }: { label: string; value: React.ReactNode }) => <div className="min-w-0 rounded-xl bg-[#faf7f2] p-3"><p className="text-xs text-stone-500">{label}</p><p className="mt-1 break-words text-lg font-semibold">{value}</p></div>;
type Props = { key?: string; products: Product[]; sales: Sale[]; finance: FinanceData; stockMovements: StockMovement[]; onAction: FinanceAction; initialLocationId?: string | null; selectedReportSaleId?: string; onBackToReport?: () => void };

export function ConsignmentsView({ products, sales, finance, stockMovements, onAction, initialLocationId, selectedReportSaleId, onBackToReport }: Props) {
  const [showReportLocation, setShowReportLocation] = useState(false);
  const [selected, setSelected] = useState(initialLocationId || '');
  const [form, setForm] = useState<'location' | 'send' | 'withdraw' | 'check' | 'adjust' | 'payment' | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const locations = finance.consignmentLocations || [];
  const location = locations.find(location => location.id === selected);
  const orders = sales.filter(sale => sale.consignmentLocationId === selected && isActiveOrder(sale)).sort((a,b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
  const reportSale = orders.find(sale => sale.id === selectedReportSaleId);
  const due = orders.reduce((sum, sale) => sum + orderBalance(sale, finance), 0);
  const rows = location ? consignmentStock(stockMovements, location.id) : [];
  const hasLocalHistory = !!location && consignmentLots(stockMovements, location.id).length > 0;
  const checks = location ? consignmentChecks(stockMovements, location.id) : [];
  const lastMove = stockMovements.filter(move => move.consignment?.locationId === selected).at(-1);
  const latestCheck = checks.find(check => check.consignment?.operationId === lastMove?.consignment?.operationId);
  const latestCheckPaid = !!latestCheck && activeEntries(finance).some(entry => entry.saleId === `consignment:${latestCheck.consignment!.operationId}`);
  const action: FinanceAction = async command => { setNotice(''); const ok = await onAction(command); if (ok) { setForm(null); setNotice(command.type === 'consignment_withdraw' ? 'Retirada registrada. As peças voltaram para o estoque do ateliê.' : command.type === 'consignment_adjust' ? 'Saldo local corrigido, sem registrar venda ou descarte.' : command.type === 'consignment_reclassify' ? 'Venda corrigida. O saldo físico do local não mudou.' : 'Registrado. Estoques e saldos foram atualizados.'); } return ok; };
  const open = (next: typeof form) => { setNotice(''); setForm(next); };
  if (selectedReportSaleId && !showReportLocation) return <section className="mx-auto max-w-4xl space-y-4">
    <button type="button" className="flex min-h-10 items-center gap-1 text-sm font-semibold text-[#92553f]" onClick={onBackToReport}>
      <ArrowLeft className="h-4 w-4" />Voltar ao relatório
    </button>
    <div><p className="text-sm text-stone-600">Venda em consignação</p>
      <h2 className="text-2xl font-bold">{location?.name || reportSale?.customerName || 'Local consignado'}</h2></div>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {reportSale ? <div className={panel}><ConsignmentSaleCard sale={reportSale} finance={finance} location={location}
      moves={stockMovements} onAction={action} showDetails /></div> :
      <p className="text-sm text-stone-600">Não foi possível localizar esse lançamento.</p>}
    {location && <button type="button" className={secondary} onClick={() => setShowReportLocation(true)}>Abrir gestão deste local</button>}
  </section>;
  return <div className="liare-consignments space-y-5">
    {showReportLocation && <button type="button" className="min-h-10 text-sm font-semibold text-[#92553f]" onClick={() => setShowReportLocation(false)}>Voltar ao lançamento</button>}
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="flex items-center gap-2 text-2xl font-bold"><Store className="h-6 w-6" />Consignações</h2><p className="mt-1 text-sm text-stone-500">Velas em cada local, conferências e repasses.</p></div>{!location && <button className={primary} onClick={() => open('location')}><Plus className="mr-1 inline h-4 w-4" />Novo local</button>}</header>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {form === 'location' ? <LocationForm key={location?.id || 'new'} location={location} onAction={action} onSaved={id => setSelected(id)} onCancel={() => setForm(null)} /> : location ? <>
      {!showReportLocation && <button className="flex items-center gap-1 text-sm font-semibold text-[#92553f]" onClick={() => { setSelected(''); setForm(null); }}><ArrowLeft className="h-4 w-4" />Todos os locais</button>}
      <section className={panel}><div className="flex flex-wrap justify-between gap-3"><div><h3 className="text-xl font-semibold">{location.name}{location.archived && ' · Inativo'}</h3><p className="mt-1 text-sm text-stone-500">Comissão: {formatNumber(location.commissionPercent, 4)}%{location.contact ? ` · ${location.contact}` : ''}</p>{location.notes && <p className="mt-2 whitespace-pre-wrap text-sm">{location.notes}</p>}</div><button className={secondary} onClick={() => open('location')}>Editar local</button></div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4"><Metric label="Peças no local" value={rows.reduce((sum, row) => sum + row.quantity, 0)} /><Metric label="Valor das peças no local" value={currency(rows.reduce((sum, row) => sum + row.valueCents, 0))} /><Metric label="Repasse a receber" value={currency(due)} /><Metric label="Última conferência" value={checks.length ? formatDate(checks.at(-1)!.date) : 'Ainda não conferido'} /></div>
        <p className="mt-3 text-xs text-stone-500">As peças no local continuam sendo suas. Só vendas confirmadas geram repasse a receber.</p>
      </section>
      {!location.archived && <div className="flex flex-wrap gap-2"><button className={primary} onClick={() => open('send')}><Package className="mr-1 inline h-4 w-4" />Enviar / repor velas</button><button className={secondary} disabled={!rows.length} onClick={() => open('withdraw')}><PackageMinus className="mr-1 inline h-4 w-4" />Retirar produtos</button><button className={secondary} disabled={!rows.length} onClick={() => open('check')}><ClipboardCheck className="mr-1 inline h-4 w-4" />Conferir período</button><button className={secondary} disabled={!hasLocalHistory} onClick={() => open('adjust')}><SlidersHorizontal className="mr-1 inline h-4 w-4" />Ajustar estoque</button><button className={secondary} disabled={!due} onClick={() => open('payment')}><Wallet className="mr-1 inline h-4 w-4" />Registrar repasse</button></div>}
      {form === 'send' && <SendForm key={location.id} location={location} products={products} sales={sales} onAction={action} onCancel={() => setForm(null)} />}
      {form === 'withdraw' && <WithdrawForm key={location.id} location={location} products={products} moves={stockMovements} onAction={action} onCancel={() => setForm(null)} />}
      {form === 'check' && <CountForm key={location.id} location={location} moves={stockMovements} onAction={action} onCancel={() => setForm(null)} />}
      {form === 'adjust' && <AdjustForm key={location.id} location={location} moves={stockMovements} onAction={action} onCancel={() => setForm(null)} />}
      {form === 'payment' && <PaymentForm key={location.id} location={location} due={due} finance={finance} onAction={action} onCancel={() => setForm(null)} />}
      {!form && <section className={panel}><h3 className="mb-3 font-semibold">Estoque neste local</h3><div className="divide-y">{rows.map(row => <div key={row.productId} className="flex items-center justify-between gap-3 py-3 text-sm"><span>{row.name}</span><strong className="shrink-0">{row.quantity} un.</strong></div>)}</div>{!rows.length && <p className="text-sm text-stone-500">Registre o primeiro envio ou o saldo que já está neste local.</p>}</section>}
      <section className={panel}><div className="mb-3 flex flex-wrap justify-between gap-3"><h3 className="font-semibold">Acertos do local</h3><span className="text-sm text-stone-500">A comissão fica separada das vendas.</span></div>
        <div className="space-y-3">{orders.map(sale => <ConsignmentSaleCard key={sale.id} sale={sale} finance={finance} location={location} moves={stockMovements} onAction={action} />)}</div>
        {!orders.length && <p className="text-sm text-stone-500">Ainda não há vendas confirmadas neste local.</p>}
      </section>
      <section className={panel}><h3 className="mb-3 font-semibold">Histórico de movimentações</h3><div className="space-y-2">{[...stockMovements].reverse().filter(move => move.locationId === selected && move.consignment && move.consignment.kind !== 'sale' && move.consignment.kind !== 'reclassify').map(move => <p key={move.id} className="border-b border-stone-100 pb-2 text-sm"><span className="text-stone-500">{formatDate(move.date)}</span> · {move.reason}{move.quantity !== 0 && ` · ${Math.abs(move.quantity)} × ${move.consignment!.productName}`}{move.note && ` · ${move.note}`}</p>)}</div>
        {latestCheck && !form && <button className="mt-4 text-sm text-[#92553f] underline disabled:opacity-50" disabled={busy || latestCheckPaid} title={latestCheckPaid ? 'Estorne os recebimentos vinculados no Financeiro antes de corrigir.' : undefined} onClick={async () => { if (!confirm('Desfazer a última conferência e restaurar suas quantidades? O histórico será preservado. Recebimentos vinculados precisam ser estornados antes.')) return; setBusy(true); try { await action({ type: 'consignment_undo', id: newId(), locationId: location.id, originalId: latestCheck.consignment!.operationId, date: localDateString(), expectedStock: consignmentStockFingerprint(stockMovements, location.id) }); } finally { setBusy(false); } }}>Desfazer última conferência</button>}{latestCheckPaid && <p className="mt-2 text-xs text-stone-500">Para corrigir esta conferência, estorne os recebimentos vinculados no Financeiro.</p>}
      </section>
    </> : <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{locations.map(value => {
        const stock = consignmentStock(stockMovements, value.id), last = consignmentChecks(stockMovements, value.id).at(-1);
        const pending = sales.filter(sale => sale.consignmentLocationId === value.id && isActiveOrder(sale)).reduce((n, sale) => n + orderBalance(sale, finance), 0);
        return <button className={`${panel} text-left transition-colors hover:border-[#b96f55]`} key={value.id} onClick={() => { setSelected(value.id); setForm(null); }}><div className="flex items-center justify-between gap-2"><h3 className="text-lg font-semibold">{value.name}</h3><Store className="h-5 w-5 shrink-0 text-[#b96f55]" /></div><p className="mt-1 text-xs text-stone-500">Comissão de {formatNumber(value.commissionPercent, 4)}%{value.archived && ' · Inativo'}</p><p className="mt-4 text-sm">{stock.reduce((n, row) => n + row.quantity, 0)} peças no local</p><p className="mt-1 text-sm font-semibold">A receber: {currency(pending)}</p><p className="mt-3 text-xs text-stone-500">Última conferência: {last ? formatDate(last.date) : 'Ainda não realizada'}</p></button>;
      })}</div>{!locations.length && <div className={`${panel} py-10 text-center`}><Store className="mx-auto mb-3 h-10 w-10 text-[#b96f55]" /><h3 className="text-lg font-semibold">Suas velas em outros locais</h3><p className="mx-auto mt-2 max-w-md text-sm text-stone-500">Cadastre cada parceiro, envie as velas e confira as vendas do período para calcular comissão e repasse.</p><button className={`${primary} mt-5`} onClick={() => open('location')}>Cadastrar primeiro local</button></div>}
    </>}
  </div>;
}

function ConsignmentSaleCard({ sale, finance, showDetails, location, moves, onAction }: {
  key?: string; sale: Sale; finance: FinanceData; showDetails?: boolean; location?: ConsignmentLocation;
  moves: StockMovement[]; onAction: FinanceAction;
}) {
  const [correcting, setCorrecting] = useState(false);
  const hasReceipt = !!sale.legacyPaidCents || activeEntries(finance).some(entry => entry.saleId === sale.id);
  const originalMoves = consignmentSaleMovements(sale, moves);
  const canCorrect = !!location && (sale.items || []).some(item => item.id && originalMoves.get(item.id)?.targetId === item.productId);
  return <article className="rounded-xl border border-[#e5dad1] p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{formatDate(sale.consignmentPeriodStart || sale.date)} a {formatDate(sale.date)}</strong><span className={orderBalance(sale, finance) ? 'text-amber-800' : 'text-emerald-800'}>{orderBalance(sale, finance) ? 'Repasse pendente' : 'Repasse recebido'}</span></div>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4"><div><dt className="text-xs text-stone-500">Vendas · {sale.quantity} un.</dt><dd>{formatCurrency(sale.totalRevenue)}</dd></div><div><dt className="text-xs text-stone-500">Comissão · {formatNumber(sale.consignmentCommissionPercent || 0, 4)}%</dt><dd>−{currency(sale.consignmentCommissionCents || 0)}</dd></div><div><dt className="text-xs text-stone-500">Repassado</dt><dd>{currency(orderPaid(sale, finance))}</dd></div><div><dt className="text-xs text-stone-500">Falta receber</dt><dd className="font-semibold">{currency(orderBalance(sale, finance))}</dd></div></dl>
          <details className="mt-3" open={showDetails ? true : undefined}><summary className="cursor-pointer text-[#92553f]">Ver produtos e recebimentos</summary><ul className="mt-2 space-y-1">{sale.items?.map(item => <li key={item.id}>{item.quantity} × {item.productName} · {formatCurrency(item.unitPrice)}</li>)}</ul>{activeEntries(finance).filter(entry => entry.saleId === sale.id && entry.kind === 'receipt').map(entry => <p className="mt-2" key={entry.id}>{formatDate(entry.date)} · {entry.method} · {currency(entry.amountCents)}</p>)}{sale.notes && <p className="mt-2 whitespace-pre-wrap">{sale.notes}</p>}</details>
          {canCorrect && (correcting ? <ReclassifyForm key={consignmentFingerprint(sale)} sale={sale} moves={moves} onAction={onAction} onCancel={() => setCorrecting(false)} /> :
      <><button type="button" className="mt-3 min-h-10 text-sm font-semibold text-[#92553f] underline disabled:text-stone-500"
        disabled={hasReceipt} onClick={() => setCorrecting(true)}>Corrigir venda registrada por engano</button>
        {hasReceipt && <p className="text-xs text-stone-600">Já há repasse neste acerto. Confira no Financeiro antes de corrigir.</p>}</>)}
  </article>;
}

function LocationForm({ location, onAction, onSaved, onCancel }: { key?: string; location?: ConsignmentLocation; onAction: FinanceAction; onSaved: (id: string) => void; onCancel: () => void }) {
  const [id] = useState(() => location?.id || newId()), [expected] = useState(() => location ? consignmentFingerprint(location) : null);
  const [name, setName] = useState(location?.name || ''), [contact, setContact] = useState(location?.contact || ''), [rate, setRate] = useState(location ? String(location.commissionPercent) : '');
  const [notes, setNotes] = useState(location?.notes || ''), [archived, setArchived] = useState(location?.archived || false), [busy, setBusy] = useState(false);
  return <form aria-label="Cadastro de local consignado" className={`${panel} space-y-4`} onSubmit={async event => { event.preventDefault(); if (busy) return; setBusy(true); try { if (await onAction({ type: 'consignment_location', expected, location: { id, name, contact, commissionPercent: Number(rate), notes, archived, updatedAt: new Date().toISOString() } })) onSaved(id); } finally { setBusy(false); } }}>
    <h3 className="text-lg font-semibold">{location ? 'Editar local' : 'Novo local de consignação'}</h3><div className="grid gap-4 sm:grid-cols-2"><Field label="Nome do local"><input required className={input} value={name} onChange={event => setName(event.target.value)} /></Field><Field label="Contato do local"><input className={input} value={contact} onChange={event => setContact(event.target.value)} /></Field><Field label="Comissão do local (%)"><input required type="number" min="0" max="100" step="0.01" inputMode="decimal" className={input} value={rate} onChange={event => setRate(event.target.value)} /></Field></div>
    <Field label="Combinados / observações"><textarea className={input} value={notes} onChange={event => setNotes(event.target.value)} /></Field><p className="text-xs text-stone-500">A porcentagem será usada nas próximas conferências. Acertos já registrados mantêm a comissão original.</p>{location && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={archived} onChange={event => setArchived(event.target.checked)} />Local inativo (somente após retirar o estoque e acertar os repasses)</label>}
    <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy}>{busy ? 'Salvando…' : 'Salvar local'}</button><button type="button" className={secondary} onClick={onCancel} disabled={busy}>Cancelar</button></div>
  </form>;
}

function WithdrawForm({ location, products, moves, onAction, onCancel }: { key?: string; location: ConsignmentLocation; products: Product[]; moves: StockMovement[]; onAction: FinanceAction; onCancel: () => void }) {
  const [snapshot] = useState(() => [...moves]), [id] = useState(newId);
  const [date, setDate] = useState(localDateString()), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const stock = useMemo(() => consignmentStock(snapshot, location.id), [snapshot, location.id]);
  const availableProductIds = useMemo(() => stock.map(row => row.productId), [stock]);
  const [selectedItems, setSelectedItems] = useState<{ productId: string; quantity: string }[]>([]);
  const [productId, setProductId] = useState(''), [quantity, setQuantity] = useState('1');
  const [draftTouched, setDraftTouched] = useState(false), [pickerReset, setPickerReset] = useState(0), [error, setError] = useState('');
  const selected = stock.find(row => row.productId === productId);
  const alreadyAdded = selectedItems.some(item => item.productId === productId);
  const validQuantity = (value: string, available: number) => Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) <= available;
  const validDraft = !!selected && !alreadyAdded && validQuantity(quantity, selected.quantity);
  const valid = selectedItems.every(item => validQuantity(item.quantity, stock.find(row => row.productId === item.productId)?.quantity || 0));
  const items = selectedItems.map(item => ({ productId: item.productId, quantity: Number(item.quantity) }));
  const total = items.reduce((sum, item) => sum + item.quantity, 0);
  const clearDraft = () => { setProductId(''); setQuantity('1'); setDraftTouched(false); setError(''); };
  return <form aria-label="Retirada de produtos consignados" className={`${panel} space-y-4`} onSubmit={async event => {
    event.preventDefault(); if (busy || !valid || !items.length) return;
    if (draftTouched) { setError('Adicione o produto em preenchimento à retirada ou limpe a seleção antes de confirmar.'); return; }
    setBusy(true);
    try { await onAction({ type: 'consignment_withdraw', id, locationId: location.id, date, expectedStock: consignmentStockFingerprint(snapshot, location.id), items, note }); } finally { setBusy(false); }
  }}>
    <div><h3 className="text-lg font-semibold">Retirar produtos</h3><p className="mt-1 text-sm text-stone-500">Selecione os produtos que vão sair de {location.name} e voltar para o estoque do ateliê. A lista mostra somente os que têm estoque neste local.</p></div>
    <Field label="Data da retirada"><input required type="date" className={input} value={date} onChange={event => setDate(event.target.value)} /></Field>
    <div className="space-y-3 rounded-xl border border-[#e5dad1] bg-[#faf7f2] p-3">
      <div key={pickerReset}><ProductModelPicker id="consignment-withdrawal-picker" products={products} availableProductIds={availableProductIds} selectedProductId={productId} searchable stockAvailable={selected?.quantity} stockLabel="Estoque neste local" showPrice={false} onSelectProduct={product => { setProductId(product?.id || ''); setQuantity('1'); setDraftTouched(true); setError(''); }} /></div>
      <Field label="Quantidade para retirar"><input type="number" min="1" max={selected?.quantity} step="1" inputMode="numeric" disabled={!selected} className={input} value={quantity} onChange={event => setQuantity(event.target.value)} /></Field>
      {alreadyAdded && <p className="text-sm text-amber-800">Este produto já está na retirada. Ajuste a quantidade na lista abaixo.</p>}
      {selected && !validQuantity(quantity, selected.quantity) && <p className="text-sm text-amber-800">Use uma quantidade inteira entre 1 e {selected.quantity}.</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy || !validDraft} onClick={() => { if (!validDraft) return; setSelectedItems([...selectedItems, { productId, quantity }]); clearDraft(); }}>Adicionar à retirada</button>{draftTouched && <button type="button" className="text-sm text-[#92553f] underline" onClick={() => { clearDraft(); setPickerReset(value => value + 1); }}>Limpar seleção</button>}</div>
    </div>
    {error && <p role="alert" className="text-sm text-amber-800">{error}</p>}
    <button type="button" className={secondary} disabled={busy || !stock.length} onClick={() => { setSelectedItems(stock.map(row => ({ productId: row.productId, quantity: String(row.quantity) }))); clearDraft(); setPickerReset(value => value + 1); }}>Retirar todos os produtos</button>
    <div className="space-y-3">{selectedItems.map(item => {
      const row = stock.find(row => row.productId === item.productId)!;
      const quantity = Number(item.quantity), invalid = !validQuantity(item.quantity, row.quantity);
      return <div key={row.productId} className="rounded-xl border border-[#e5dad1] p-3">
        <div className="mb-2 flex items-start justify-between gap-2"><strong className="text-sm">{row.name}</strong><button type="button" className="text-sm text-[#92553f] underline" disabled={busy} aria-label={`Remover ${row.name} da retirada`} onClick={() => setSelectedItems(selectedItems.filter(value => value.productId !== row.productId))}>Remover</button></div>
        <span className="text-sm text-stone-500">{row.quantity} un. no local</span>
        <div className="mt-3 grid items-end gap-3 sm:grid-cols-2"><Field label={`Retirar · ${row.name}`}><input required type="number" min="1" max={row.quantity} step="1" inputMode="numeric" className={input} value={item.quantity} aria-invalid={invalid} onChange={event => setSelectedItems(selectedItems.map(value => value.productId === row.productId ? { ...value, quantity: event.target.value } : value))} /></Field><p className="pb-2 text-sm text-stone-500">{invalid ? 'Use uma quantidade inteira entre 1 e ' + row.quantity + '.' : `${row.quantity - quantity} un. vão continuar no local`}</p></div>
      </div>;
    })}</div>
    <Field label="Observações da retirada (opcional)"><textarea className={input} value={note} onChange={event => setNote(event.target.value)} /></Field>
    <div aria-live="polite"><Metric label="Peças que voltam para o ateliê" value={valid ? `${total} un.` : 'Confira as quantidades'} /></div>
    <p className="text-xs text-stone-500">A retirada fica registrada no histórico do local.</p>
    <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy || !valid || !items.length}>{busy ? 'Registrando…' : 'Confirmar retirada'}</button><button type="button" className={secondary} onClick={onCancel} disabled={busy}>Cancelar</button></div>
  </form>;
}

function SendForm({ location, products, sales, onAction, onCancel }: { key?: string; location: ConsignmentLocation; products: Product[]; sales: Sale[]; onAction: FinanceAction; onCancel: () => void }) {
  const [id] = useState(newId), [date, setDate] = useState(localDateString()), [opening, setOpening] = useState(false);
  const [items, setItems] = useState<{ productId: string; quantity: string; price: string }[]>([]), [busy, setBusy] = useState(false);
  const catalog = useMemo(() => products.filter(product => !product.isIntermediate && !product.isCustomRecipe && !product.isPaused), [products]);
  const [productId, setProductId] = useState(''), [quantity, setQuantity] = useState('1'), [price, setPrice] = useState('');
  const [draftTouched, setDraftTouched] = useState(false), [pickerReset, setPickerReset] = useState(0), [error, setError] = useState('');
  const product = catalog.find(product => product.id === productId);
  const available = product ? availableAtelier(product, sales) : 0;
  const alreadyAdded = items.some(item => item.productId === productId);
  const validDraft = !!product && !alreadyAdded && Number.isSafeInteger(Number(quantity)) && Number(quantity) > 0 && cents(Number(price)) > 0 && (opening || Number(quantity) <= available);
  const clearDraft = () => { setProductId(''); setQuantity('1'); setPrice(''); setDraftTouched(false); setError(''); };
  return <form aria-label="Envio de velas consignadas" className={`${panel} space-y-4`} onSubmit={async event => { event.preventDefault(); if (busy || !items.length) return; if (draftTouched) { setError('Adicione o produto em preenchimento ao envio ou limpe a seleção antes de confirmar.'); return; } setBusy(true); try { await onAction({ type: 'consignment_send', id, locationId: location.id, date, opening, items: items.map(item => ({ productId: item.productId, quantity: Number(item.quantity), unitPriceCents: cents(Number(item.price)) })) }); } finally { setBusy(false); } }}>
    <h3 className="text-lg font-semibold">Enviar / repor velas</h3><div className="grid gap-3 sm:grid-cols-2"><Field label="Data do envio"><input required type="date" className={input} value={date} onChange={event => setDate(event.target.value)} /></Field><Field label="Origem das peças"><select className={input} value={opening ? 'opening' : 'atelier'} onChange={event => setOpening(event.target.value === 'opening')}><option value="atelier">Transferir do estoque do ateliê</option><option value="opening">Saldo inicial que já está no local</option></select></Field></div>
    <p className="text-xs text-stone-500">{opening ? 'Use apenas para cadastrar peças que já estão no parceiro e não fazem parte do saldo atual do ateliê. Não desconta novamente do ateliê.' : 'Retira somente peças disponíveis no ateliê, preservando as reservas dos pedidos. Não registra venda nem entrada de dinheiro.'}</p>
    <div className="space-y-3 rounded-xl border border-[#e5dad1] bg-[#faf7f2] p-3">
      <div key={pickerReset}><ProductModelPicker id="consignment-product-picker" products={catalog} selectedProductId={productId} searchable stockAvailable={product ? available : undefined} onSelectProduct={selected => {
        setProductId(selected?.id || ''); setQuantity('1'); setPrice(selected ? String(selected.actualPrice || selected.suggestedPrice || 0) : ''); setDraftTouched(true); setError('');
      }} /></div>
      <div className="grid grid-cols-2 gap-3"><Field label="Quantidade para adicionar"><input type="number" min="1" step="1" max={opening ? undefined : available} disabled={!product} className={input} value={quantity} onChange={event => setQuantity(event.target.value)} /></Field><Field label="Preço de venda (R$)"><input type="number" min="0.01" step="0.01" inputMode="decimal" disabled={!product} className={input} value={price} onChange={event => setPrice(event.target.value)} /></Field></div>
      {alreadyAdded && <p className="text-sm text-amber-800">Este produto já está no envio. Ajuste a quantidade na lista abaixo.</p>}
      {product && !opening && Number(quantity) > available && <p className="text-sm text-amber-800">A quantidade supera o estoque disponível no ateliê.</p>}
      <div className="flex flex-wrap gap-2"><button type="button" className={secondary} disabled={busy || !validDraft} onClick={() => { if (!validDraft) return; setItems([...items, { productId: product!.id, quantity, price }]); clearDraft(); }}>Adicionar ao envio</button>{draftTouched && <button type="button" className="text-sm text-[#92553f] underline" onClick={() => { clearDraft(); setPickerReset(value => value + 1); }}>Limpar seleção</button>}</div>
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    <div className="space-y-3">{items.map((item, index) => <div key={item.productId} className="rounded-xl border p-3"><div className="mb-3 flex items-start justify-between gap-2"><strong className="text-sm">{products.find(product => product.id === item.productId)?.name}</strong><button type="button" className="text-sm text-[#92553f] underline" onClick={() => setItems(items.filter((_, row) => row !== index))}>Remover</button></div><div className="grid grid-cols-2 gap-3"><Field label={`Quantidade do envio ${index + 1}`}><input required type="number" min="1" step="1" className={input} value={item.quantity} onChange={event => setItems(items.map((item, row) => row === index ? { ...item, quantity: event.target.value } : item))} /></Field><Field label={`Preço de venda ${index + 1} (R$)`}><input required type="number" min="0.01" step="0.01" inputMode="decimal" className={input} value={item.price} onChange={event => setItems(items.map((item, row) => row === index ? { ...item, price: event.target.value } : item))} /></Field></div></div>)}</div>
    <p className="text-xs text-stone-500">O preço fica registrado no envio. Na conferência, as peças dos envios mais antigos são consideradas primeiro.</p><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy || !items.length}>{busy ? 'Salvando…' : opening ? 'Registrar saldo inicial no local' : 'Confirmar envio'}</button><button type="button" className={secondary} onClick={onCancel} disabled={busy}>Cancelar</button></div>
  </form>;
}

function CountForm({ location, moves, onAction, onCancel }: { key?: string; location: ConsignmentLocation; moves: StockMovement[]; onAction: FinanceAction; onCancel: () => void }) {
  const [snapshot] = useState(() => [...moves]), [id] = useState(newId), [date, setDate] = useState(localDateString());
  const [expectedCommission] = useState(location.commissionPercent);
  const [periodStart, setPeriodStart] = useState(() => consignmentChecks(moves, location.id).at(-1)?.date || moves.find(move => move.consignment?.locationId === location.id)?.date || localDateString());
  const stock = consignmentStock(snapshot, location.id);
  const [rows, setRows] = useState<ConsignmentCountRow[]>(() => stock.map(row => ({ productId: row.productId, sold: 0, returned: 0, lost: 0 })));
  const [note, setNote] = useState(''), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false);
  let plan: ReturnType<typeof previewConsignmentCheck> | null = null, error = '';
  try { plan = previewConsignmentCheck(snapshot, location.id, rows, expectedCommission); } catch (cause) { error = (cause as Error).message; }
  const update = (productId: string, key: 'sold' | 'lost', value: string) => { setConfirmed(false); setRows(rows.map(row => row.productId === productId ? { ...row, [key]: value === '' ? NaN : Number(value) } : row)); };
  return <form aria-label="Conferência do período consignado" className={`${panel} space-y-4`} onSubmit={async event => { event.preventDefault(); if (busy || !plan || !confirmed) return; setBusy(true); try { await onAction({ type: 'consignment_check', id, locationId: location.id, date, periodStart, expectedStock: consignmentStockFingerprint(snapshot, location.id), expectedCommission, rows, note }); } finally { setBusy(false); } }}>
    <h3 className="text-lg font-semibold">Conferir período</h3><div className="grid grid-cols-2 gap-3"><Field label="Início do período"><input required type="date" className={input} value={periodStart} onChange={event => setPeriodStart(event.target.value)} /></Field><Field label="Data da conferência"><input required type="date" className={input} value={date} onChange={event => setDate(event.target.value)} /></Field></div>
    <p className="text-sm text-stone-500">Preencha só o que foi vendido e descartado. O saldo no local é calculado automaticamente. Se alguma peça voltou ao ateliê, use Retirar produtos.</p>
    {stock.map(item => {
      const row = rows.find(row => row.productId === item.productId)!;
      const remaining = item.quantity - row.sold - row.lost;
      return <div key={item.productId} className="space-y-3 rounded-xl border p-3">
        <div><strong className="text-sm">{item.name}</strong><p className="text-xs text-stone-500">Estoque registrado: {item.quantity} un.</p></div>
        <div className="grid grid-cols-2 gap-2">{([['sold', 'Vendidas'], ['lost', 'Descartadas']] as const).map(([key, label]) =>
          <Field label={label} key={key}><input aria-label={`${label} · ${item.name}`} required type="number" min="0" max={item.quantity} step="1" inputMode="numeric"
            className={input} value={Number.isNaN(row[key]) ? '' : row[key]} onChange={event => update(item.productId, key, event.target.value)} /></Field>)}
        </div>
        <p aria-live="polite" className={`text-sm font-semibold ${remaining >= 0 ? 'text-emerald-800' : 'text-red-700'}`}>Restam no local: {Number.isFinite(remaining) && remaining >= 0 ? `${remaining} un.` : 'Confira as quantidades'}</p>
      </div>;
    })}
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {plan && <div aria-label="Prévia do acerto" className="grid gap-3 sm:grid-cols-3"><Metric label="Total vendido" value={currency(plan.grossCents)} /><Metric label={`Comissão do local · ${formatNumber(expectedCommission, 4)}%`} value={`−${currency(plan.commissionCents)}`} /><Metric label="Repasse para você" value={currency(plan.netCents)} /></div>}
    <Field label="Observação da conferência"><textarea className={input} value={note} onChange={event => setNote(event.target.value)} /></Field>
    <label className="flex items-start gap-2 text-sm"><input required type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} className="mt-1" />Conferi as quantidades de vendas e descartes.</label>
    <p className="text-xs text-stone-500">Confirmar registra o acerto. O dinheiro entra no caixa apenas quando você registrar o repasse. As vendas entram nos relatórios na data desta conferência.</p>
    <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy || !plan || !confirmed}>{busy ? 'Salvando…' : 'Confirmar conferência'}</button><button type="button" className={secondary} onClick={onCancel} disabled={busy}>Cancelar</button></div>
  </form>;
}

function AdjustForm({ location, moves, onAction, onCancel }: {
  key?: string; location: ConsignmentLocation; moves: StockMovement[]; onAction: FinanceAction; onCancel: () => void;
}) {
  const [id] = useState(newId), [snapshot] = useState(() => [...moves]);
  const [target, setTarget] = useState(''), [counted, setCounted] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const catalog = new Map<string, { name: string; quantity: number }>();
  for (const lot of consignmentLots(snapshot, location.id)) {
    const entry = catalog.get(lot.productId) ?? { name: lot.name, quantity: 0 };
    catalog.set(lot.productId, { name: entry.name, quantity: entry.quantity + lot.quantity });
  }
  const original = catalog.get(target);
  const valid = !!original && counted.trim() !== '' && Number.isSafeInteger(Number(counted)) && Number(counted) >= 0 &&
    Number(counted) !== original.quantity;
  return <form aria-label="Ajuste de estoque consignado" className={`${panel} space-y-4`}
    onSubmit={async event => {
      event.preventDefault(); if (busy || !valid) return;
      setBusy(true);
      try { await onAction({ type: 'consignment_adjust', id, locationId: location.id, date: localDateString(),
        expectedStock: consignmentStockFingerprint(snapshot, location.id), productId: target, counted: Number(counted), note }); }
      finally { setBusy(false); }
    }}>
    <h3 className="text-lg font-semibold">Ajustar estoque</h3>
    <p className="text-sm text-stone-600">Use para corrigir um saldo registrado errado. Não gera venda, descarte, repasse nem movimentação no ateliê.</p>
    <Field label="Produto do ajuste"><select required className={input} value={target} onChange={event => { setTarget(event.target.value); setCounted(''); }}>
      <option value="">Selecione um produto</option>
      {[...catalog.entries()].sort((a,b) => a[1].name.localeCompare(b[1].name, 'pt-BR')).map(([productId, value]) =>
        <option key={productId} value={productId}>{value.name} · {value.quantity} un.</option>)}
    </select></Field>
    <Field label="Saldo real no local"><input required disabled={!original} type="number" min="0" step="1" inputMode="numeric"
      className={input} value={counted} onChange={event => setCounted(event.target.value)} /></Field>
    {original && <p className="text-sm text-stone-700">Saldo registrado: {original.quantity} un.{counted !== '' && ` · Novo saldo: ${counted} un.`}</p>}
    <Field label="Observação do ajuste (opcional)"><input className={input} value={note} onChange={event => setNote(event.target.value)} /></Field>
    <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy || !valid}>{busy ? 'Salvando…' : 'Salvar ajuste'}</button>
      <button type="button" className={secondary} disabled={busy} onClick={onCancel}>Cancelar</button></div>
  </form>;
}

function ReclassifyForm({ sale, moves, onAction, onCancel }: { key?: string; sale: Sale; moves: StockMovement[]; onAction: FinanceAction; onCancel: () => void }) {
  const [id] = useState(newId), [snapshot] = useState(() => [...moves]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [destination, setDestination] = useState<''|'loss'|'adjustment'>('');
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false);
  const originalMoves = consignmentSaleMovements(sale, snapshot);
  const rows = (sale.items || []).map((item, index) => {
    const move = item.id ? originalMoves.get(item.id) : undefined;
    const eligible = !!move && move.targetId === item.productId && -move.quantity >= item.quantity &&
      move.consignment?.unitPriceCents === cents(item.unitPrice);
    const raw = amounts[item.id || ''] || '';
    const quantity = raw === '' ? 0 : Number(raw);
    const invalid = !Number.isSafeInteger(quantity) || quantity < 0 || quantity > item.quantity;
    return { item, index, eligible, raw, quantity, invalid };
  });
  const chosen = rows.filter(row => row.eligible && !row.invalid && row.quantity > 0);
  const valid = chosen.length > 0 && !rows.some(row => row.invalid);
  const totalQuantity = chosen.reduce((sum,row) => sum + row.quantity,0);
  const value = chosen.reduce((sum,row) => sum + row.quantity * cents(row.item.unitPrice),0);
  const setQuantity = (itemId: string, raw: string) => setAmounts(previous => ({ ...previous, [itemId]: raw }));
  return <form aria-label="Corrigir venda consignada" className="mt-3 min-w-0 space-y-3 rounded-xl bg-[#faf7f2] p-3"
    onSubmit={async event => {
      event.preventDefault();
      if (!valid || !destination || busy || !sale.consignmentLocationId) return;
      const kind = destination === 'loss' ? 'descarte' : 'ajuste de estoque';
      if (!confirm(`Corrigir ${totalQuantity} un. para ${kind} e retirar ${currency(value)} das vendas? O saldo físico permanece igual.`)) return;
      setBusy(true);
      try { if (await onAction({ type: 'consignment_reclassify', id, locationId: sale.consignmentLocationId,
        date: localDateString(), expectedStock: consignmentStockFingerprint(snapshot, sale.consignmentLocationId),
        saleId: sale.id, expectedSale: consignmentFingerprint(sale),
        items: chosen.map(row => ({ itemId: row.item.id!, quantity: row.quantity })), destination, note })) onCancel(); }
      finally { setBusy(false); }
    }}>
    <p className="text-sm text-stone-600">Escolha quantas unidades corrigir de cada item. Deixe em branco os itens que continuam como venda.</p>
    <ul aria-label="Itens da venda" className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white">
      {rows.map(({ item, index, eligible, raw, invalid }) => <li key={item.id || index} className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0"><strong className="block wrap-break-word text-sm">{item.productName}</strong>
            <span className="block text-xs text-stone-600">{item.quantity} un. × {currency(cents(item.unitPrice))}</span></div>
          <strong className="shrink-0 whitespace-nowrap text-sm">{currency(item.quantity * cents(item.unitPrice))}</strong>
        </div>
        {eligible ? <div className="space-y-1.5">
          <label htmlFor={`${id}-qty-${index}`} className="block text-xs font-semibold text-stone-600">Quantidade a corrigir</label>
          <div className="flex items-center gap-2">
          <input id={`${id}-qty-${index}`} aria-label={`Quantidade para corrigir: ${item.productName} (item ${index + 1})`}
            type="number" min="0" max={item.quantity} step="1" inputMode="numeric" value={raw} placeholder="0" aria-invalid={invalid}
            className={`${input} !w-20 min-h-11 py-1`} onChange={event => setQuantity(item.id!, event.target.value)} disabled={busy} />
          <button type="button" aria-label={`Máximo de ${item.productName} (item ${index + 1})`}
            className={`${secondary} min-h-11 px-3 py-1`} onClick={() => setQuantity(item.id!, String(item.quantity))} disabled={busy}>Máx.</button>
          </div>
          {invalid && <p role="alert" className="text-xs text-red-800">Informe de 0 a {item.quantity}, sem frações.</p>}
        </div> : <p className="text-xs text-amber-800">Não foi possível vincular este item ao lote original.</p>}
      </li>)}
    </ul>
    <Field label="Classificar como"><select required className={input} value={destination} onChange={event => setDestination(event.target.value as typeof destination)}>
      <option value="">Selecione</option><option value="loss">Descarte (lote ruim, avaria)</option><option value="adjustment">Ajuste de estoque (registro errado)</option>
    </select></Field>
    <Field label="Observação da correção (opcional)"><input className={input} value={note} onChange={event => setNote(event.target.value)} /></Field>
    {totalQuantity > 0 && <p aria-live="polite" className="rounded-lg bg-white p-2 text-sm font-semibold">
      {totalQuantity} un. a corrigir · {currency(value)} a retirar das vendas
    </p>}
    <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy || !valid || !destination}>{busy ? 'Corrigindo…' : 'Confirmar correção'}</button>
      <button type="button" className={secondary} disabled={busy} onClick={onCancel}>Cancelar</button></div>
  </form>;
}

function PaymentForm({ location, due, finance, onAction, onCancel }: { key?: string; location: ConsignmentLocation; due: number; finance: FinanceData; onAction: FinanceAction; onCancel: () => void }) {
  const [id] = useState(newId), [amount, setAmount] = useState(String(money(due))), [date, setDate] = useState(localDateString()), [account, setAccount] = useState('Principal'), [method, setMethod] = useState('PIX'), [busy, setBusy] = useState(false);
  return <form aria-label="Recebimento de repasse consignado" className={`${panel} space-y-4`} onSubmit={async event => { event.preventDefault(); if (busy) return; setBusy(true); try { await onAction({ type: 'consignment_payment', id, locationId: location.id, amountCents: cents(Number(amount)), date, account, method }); } finally { setBusy(false); } }}>
    <h3 className="text-lg font-semibold">Registrar repasse de {location.name}</h3><p className="text-sm">Saldo após comissão: <strong>{currency(due)}</strong></p><div className="grid gap-3 sm:grid-cols-2"><Field label="Valor do repasse recebido (R$)"><input required type="number" min="0.01" max={money(due)} step="0.01" className={input} value={amount} onChange={event => setAmount(event.target.value)} /></Field><Field label="Data do repasse"><input required type="date" className={input} value={date} onChange={event => setDate(event.target.value)} /></Field><Field label="Forma do repasse"><select className={input} value={method} onChange={event => setMethod(event.target.value)}>{['PIX', 'Transferência', 'Dinheiro', 'Outro'].map(value => <option key={value}>{value}</option>)}</select></Field><Field label="Conta do repasse"><FinancialAccountSelect required finance={finance} className={input} value={account} onChange={setAccount} /></Field></div><p className="text-xs text-stone-500">Você pode registrar um valor parcial. O repasse abate primeiro os acertos mais antigos, sem descontar a comissão novamente.</p><div className="flex flex-wrap gap-2"><button className={primary} disabled={busy}>{busy ? 'Salvando…' : 'Confirmar recebimento do repasse'}</button><button type="button" className={secondary} onClick={onCancel} disabled={busy}>Cancelar</button></div>
  </form>;
}
