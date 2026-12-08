import React from 'react';
import { formatCurrency } from '../utils/formatters';
import { originalPriceForLine } from '../utils/orderLinePromotion';

export function OrderLinePromoPriceField({ name, value, base, onChange }: {
  name: string; value?: number; base: number; onChange: (value?: number)=>void;
}) {
  const original = value == null ? undefined : originalPriceForLine(base,value);
  const invalid = value != null && original == null;
  return <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
    <label className="text-xs font-semibold text-[#75665c]">
      Preço promocional (opcional)
      <input type="number" min="0" step="0.01" aria-label={`Preço promocional de ${name}`} aria-invalid={invalid}
        className="mt-1 block w-32 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-900"
        placeholder="Sem promoção" value={value != null && Number.isFinite(value) ? value : ''} onChange={e=>onChange(e.target.value === '' ? undefined : Number(e.target.value))} />
    </label>
    {original != null && <span className="pb-1.5 text-xs text-emerald-800">De <s>{formatCurrency(original)}</s> por <strong>{formatCurrency(value!)}</strong> / un.</span>}
    {invalid && <span className="pb-1.5 text-xs text-red-800">O preço promocional deve ser menor que o preço unitário.</span>}
  </div>;
}
