import type { Material, Product, ProductionProject, ProjectProductLine, RecipeItem, Sale, SaleItem } from '../types';
import { migrateFinanceOrder } from './financeLedger';
import { formatOrderNumber } from './orderNumbers';
import { expandVirtualRecipeItems } from './virtualMaterials';

export type PlanRow = {
  key: string;
  name: string;
  quantity: number;
  pending: number;
  productId?: string;
  customItems?: RecipeItem[];
  customYield?: number;
  saleId?: string;
  saleLabel?: string;
  dueDate?: string;
  included: boolean;
};

export function planOrderLabel(sale: Sale) {
  return sale.orderNumber == null
    ? (sale.customerName || 'Pedido avulso')
    : `Pedido #${formatOrderNumber(sale.orderNumber)}${sale.customerName ? ' · ' + sale.customerName : ''}`;
}

export function eligiblePlanOrder(sale: Sale) {
  return sale.commercialStatus !== 'cancelled' && !sale.consignmentLocationId;
}

export function planRowsForOrder(sale: Sale): PlanRow[] {
  if (!eligiblePlanOrder(sale)) return [];
  return (migrateFinanceOrder(sale).items || []).flatMap((item: SaleItem, index): PlanRow[] => {
    const outstanding = Math.max(0, item.quantity - Math.max(0, (item.deliveredQuantity || 0) - (item.returnedQuantity || 0)));
    const key = `${sale.id}:${item.id || index}`;
    const source = { saleId: sale.id, saleLabel: planOrderLabel(sale), dueDate: sale.deliveryScheduledDate };
    if (item.kitComponents?.length) return item.kitComponents.flatMap((part, partIndex) => {
      const pending = Math.max(0, outstanding * part.quantity - (part.reserved || 0));
      return pending > 0 ? [{ ...source, key: `${key}:kit:${partIndex}`, name: `${part.label} · ${part.aroma}`, productId: part.productId, pending, quantity: pending, included: true }] : [];
    });
    const pending = Math.max(0, outstanding - (item.reservedQuantity || 0));
    if (pending <= 0 || (item.isCustom && !item.customRecipeItems?.length)) return [];
    return [{ ...source, key, name: item.productName, pending, quantity: pending, included: true,
      ...(item.isCustom ? { customItems: item.customRecipeItems } : { productId: item.productId }) }];
  });
}

export function addCatalogPlanRow(rows: PlanRow[], product: Product) {
  const key = `catalog:${product.id}`;
  return rows.some(row => row.key === key)
    ? rows.map(row => row.key === key ? { ...row, quantity: row.quantity + 1, included: true } : row)
    : [...rows, { key, productId: product.id, name: product.name, pending: 0, quantity: 1, included: true }];
}

type IngredientKind = 'wax' | 'fragrance' | 'additive' | 'other';
type Ingredient = { key: string; name: string; quantity: number; unit: string; kind: IngredientKind };
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const ingredientKind = (category: string): IngredientKind => {
  const c = normalize(category);
  if (/^ceras?\b|^parafinas?\b/.test(c)) return 'wax';
  if (/^essencias?\b|^aromas?\b|^fragrancias?\b/.test(c)) return 'fragrance';
  if (/^pigmentos?\b|^corantes?\b|^aditivos?\b/.test(c)) return 'additive';
  return 'other';
};
const safeNonMix = (category: string) => /^(pavios?\b|frascos?\b|rotulos?\b|embalagens?\b|fitas?\b|moldes?\b)/.test(normalize(category));
const mass = (unit: string) => unit === 'g' || unit === 'kg';
const selected = (row: PlanRow) => row.included && Number.isFinite(row.quantity) && row.quantity > 0;

const addIngredient = (map: Map<string, Ingredient>, item: Ingredient) => {
  const earlier = map.get(item.key);
  map.set(item.key, { ...item, quantity: (earlier?.quantity || 0) + item.quantity });
};

export function calculateOrderProductionPlan(rows: PlanRow[], products: Product[], materials: Material[]) {
  const totals = new Map<string, Ingredient>();
  const materialById = new Map(materials.map(m => [m.id, m]));
  const groups = new Map<string, { rows: { name: string; quantity: number; key: string }[]; ingredients: Map<string, Ingredient>; mayCombine: boolean }>();
  const issues: string[] = [];
  let selectedCount = 0;
  for (const row of rows.filter(selected)) {
    selectedCount++;
    const product = products.find(p => p.id === row.productId);
    const recipe = row.customItems || product?.items;
    const yieldCount = row.customItems ? (row.customYield ?? 1) : (product?.batchYield ?? 1);
    if (!recipe?.length || !Number.isFinite(yieldCount) || yieldCount <= 0 || product?.kitSlots?.length) {
      issues.push(`${row.name}: não há uma receita válida para calcular.`);
      continue;
    }
    const expanded = expandVirtualRecipeItems(recipe, materials, products);
    if (expanded.errors.length) issues.push(...expanded.errors.map(error => `${row.name}: ${error}`));
    const ingredients = new Map<string, Ingredient>(), stages = new Set<string>();
    let unknownMix = false, virtualMixes = 0, directMix = false;
    for (const root of expanded.tree) {
      let mixing = false;
      const visit = (node: typeof root) => {
        if (node.children.length) { node.children.forEach(visit); return; }
        const leaf = node.item, material = materialById.get(leaf.targetId);
        if (!Number.isFinite(leaf.quantity) || leaf.quantity <= 0) {
          issues.push(`${row.name}: confira a quantidade de ${leaf.name} na receita.`);
          return;
        }
        const kind = leaf.type === 'material' && material ? ingredientKind(material.category) : 'other';
        const unit = leaf.unit === 'kg' ? 'g' : leaf.unit;
        const quantity = leaf.quantity * (leaf.unit === 'kg' ? 1000 : 1) * row.quantity / yieldCount;
        const entry = { key: `${leaf.type}:${leaf.targetId}:${unit}`, name: leaf.name, unit, quantity, kind };
        addIngredient(totals, entry);
        if (kind !== 'other') { addIngredient(ingredients, entry); mixing = true; }
        else if (!material || !safeNonMix(material.category)) unknownMix = true;
      };
      visit(root);
      if (mixing) {
        const original = recipe.find(i => i.id === root.item.id);
        stages.add(original?.productionStageId || 'default');
        if (root.isVirtualRecipe) virtualMixes++;
        else directMix = true;
      }
    }
    if (!ingredients.size) continue;
    const formula = [...ingredients.values()].sort((a,b) => a.key.localeCompare(b.key));
    const totalWax = formula.filter(i => i.kind === 'wax').reduce((n,i)=>n+i.quantity,0);
    // Volumes cannot be converted to mass without density; different stages or separate
    // bases must not be suggested as a common pour just because aggregate ratios match.
    const mayCombine = totalWax > 0 && formula.some(i => i.kind === 'fragrance') &&
      formula.every(i => i.unit === 'g') && !unknownMix && !expanded.errors.length &&
      stages.size === 1 && virtualMixes <= 1 && !(virtualMixes && directMix);
    const signature = mayCombine ? JSON.stringify(formula.map(i=>[i.key, +(i.quantity/totalWax).toFixed(8)])) : row.key;
    const group = groups.get(signature) || { rows: [], ingredients: new Map<string, Ingredient>(), mayCombine };
    group.rows.push({ name: row.name, quantity: row.quantity, key: row.key });
    formula.forEach(item => addIngredient(group.ingredients, item));
    groups.set(signature, group);
  }
  const all = [...totals.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
  return { selectedCount, issues: [...new Set(issues)],
    wax: all.filter(i=>i.kind==='wax'), fragrance: all.filter(i=>i.kind==='fragrance'), other: all.filter(i=>i.kind!=='wax' && i.kind!=='fragrance'),
    waxGrams: all.filter(i=>i.kind==='wax' && mass(i.unit)).reduce((n,i)=>n+i.quantity,0),
    fragranceGrams: all.filter(i=>i.kind==='fragrance' && mass(i.unit)).reduce((n,i)=>n+i.quantity,0),
    groups: [...groups.values()].map(group=>({...group, ingredients:[...group.ingredients.values()]})),
  };
}

export function projectFromProductionPlan(rows: PlanRow[], products: Product[], primary: Sale, id: string, now: string): ProductionProject {
  const lines = rows.filter(selected).map((row, index): ProjectProductLine => {
    const product = products.find(p => p.id === row.productId);
    return {
      id: `${id}_line_${index + 1}`,
      name: row.name,
      source: row.customItems ? 'custom' : 'catalog',
      ...(row.customItems ? { customRecipeItems: row.customItems } : { productId: row.productId }),
      quantity: row.quantity,
      producedQuantity: 0,
      batchYield: row.customItems ? 1 : product?.batchYield || 1,
      ...(row.saleId ? { sourceSaleId: row.saleId, notes: row.saleLabel } : {}),
    };
  });
  const used = rows.filter(selected);
  const sources = [...new Set(used.flatMap(row => row.saleId ? [row.saleId] : []))];
  const labels = [...new Set(used.flatMap(row => row.saleLabel ? [row.saleLabel] : []))];
  return { id, name: `Produção · ${sources.length > 1 ? sources.length + ' pedidos' : labels[0] || planOrderLabel(primary)}`,
    status: 'planning', lines, checklist: [], sourceSaleIds: sources,
    dueDate: used.flatMap(row => row.dueDate ? [row.dueDate] : []).sort()[0],
    notes: labels.length ? `Planejamento de: ${labels.join('; ')}.` : 'Planejamento de peças extras do catálogo.',
    createdAt: now, updatedAt: now };
}
