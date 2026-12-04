import React from 'react';
import type { Product } from '../types';
import { kitOptions } from '../utils/configurableKits';

export function KitAromaPicker({ kit, products, choices, onChange }: {
  kit: Product; products: Product[]; choices: Record<string,string>; onChange: (choices: Record<string,string>) => void;
}) {
  return <fieldset className="grid gap-3 rounded-xl border border-amber-200 bg-white p-3 sm:grid-cols-2">
    <legend className="px-1 text-xs font-semibold text-[#75665c]">Aromas do kit</legend>
    {kit.kitSlots?.map(slot => {
      const options = kitOptions(products,slot.modelId);
      return <label key={slot.id} className="block text-sm font-medium text-[#57493f]">Aroma: {slot.label}
        <select aria-label={`Aroma: ${slot.label}`} className="mt-1 block w-full rounded-lg border border-stone-300 bg-white p-2 text-sm" value={choices[slot.id] || ''} onChange={e => onChange({...choices,[slot.id]:e.target.value})}>
          <option value="">Escolha o aroma</option>
          {options.map(({product,label}) => <option key={product.id} value={product.id}>{label}{(product.currentStock || 0) <= 0 ? ' · a produzir' : ''}</option>)}
        </select>
        {!options.length && <span className="mt-1 block text-xs text-red-800">Nenhuma opção ativa neste modelo.</span>}
      </label>;
    })}
  </fieldset>;
}
