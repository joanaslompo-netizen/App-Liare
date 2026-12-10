export type UnitOfMeasure = 
  | 'un'      // Unidade
  | 'm'       // Metro
  | 'cm'      // Centímetro
  | 'mm'      // Milímetro
  | 'kg'      // Quilograma
  | 'g'       // Grama
  | 'l'       // Litro
  | 'ml'      // Mililitro
  | 'folha'   // Folha
  | 'rolo'    // Rolo
  | 'par'     // Par
  | 'pct';    // Pacote

export interface UnitDefinition {
  value: UnitOfMeasure;
  label: string;
  symbol: string;
  category: 'length' | 'weight' | 'volume' | 'count';
  baseRatio: number; // Ratio relative to base unit of category (m, kg, l, un)
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  website?: string;
  notes?: string;
  createdAt: string;
}

export type MaterialType = 'internal' | 'for_sale'; // 'internal' = insumo interno/etiqueta/aviamento/embalagem, 'for_sale' = produto pronto para venda direta
export type MaterialUsageType = 'consumable' | 'durable';
export type DurableItemKind = 'mold' | 'tool' | 'equipment' | 'other';

export interface Material {
  id: string;
  name: string;
  category: string;
  materialType?: MaterialType; // Tipo de material: insumo interno vs venda direta
  /** Consumível por padrão. Duráveis podem entrar em receitas sem serem consumidos nem baixados do estoque. */
  usageType?: MaterialUsageType;
  /** Classificação específica do item durável. */
  durableKind?: DurableItemKind;
  /** Material físico do item durável (ex.: silicone, policarbonato, metal). */
  durableMaterial?: string;
  /** Medidas livres do item durável (ex.: 12 x 8 x 5 cm). */
  durableDimensions?: string;
  /** Número de cavidades, quando aplicável. */
  durableCavities?: number;
  /** Formatos disponíveis no mesmo molde. */
  moldShapes?: string[];
  /** Capacidade aproximada de cada cavidade/formato em gramas, quando conhecida. */
  durableCapacityGrams?: number;
  unit: UnitOfMeasure; // Base unit used in recipes (e.g. cm, g, un)
  packageQuantity: number; // How much came in the package (e.g. 50 metros)
  packageUnit: UnitOfMeasure; // Unit of package (e.g. m)
  packagePrice: number; // Price paid for package in R$
  inventoryUnitCost?: number;
  lastPurchaseUnitCost?: number;
  businessUnitCost?: number;
  laborUnitCost?: number;
  unitCost: number; // Cost per base unit (R$ / unit)
  currentStock: number; // Current quantity in stock (in base unit)
  minStock: number; // Minimum stock threshold for alert
  /** Include this material in the monthly physical stock check. Defaults to true. */
  monthlyStocktakeEnabled?: boolean;
  /** Date of the last confirmed physical count (YYYY-MM-DD). */
  lastStocktakeAt?: string;
  /** Pausa manual do material. Independente do estoque mínimo para alerta. */
  isPaused?: boolean;
  supplierId?: string;
  supplierName?: string;
  imageUrl?: string;
  notes?: string;
  /** True when this material is built from an atelier recipe instead of being purchased ready-made. */
  isMadeInAtelier?: boolean;
  /** Virtual recipes are prepared on demand and therefore do not keep their own stock. */
  isVirtualRecipe?: boolean;
  /** Recipe/BOM used when isMadeInAtelier is true. */
  recipeItems?: RecipeItem[];
  /** Quantity produced by one recipe batch, in the material base unit. */
  batchYield?: number;
  /** Automático soma os insumos; manual informa o rendimento real do lote. */
  recipeYieldMode?: 'auto' | 'manual';
  productionTimeMinutes?: number;
  hourlyRate?: number;
  recipeLaborCost?: number;
  recipeFixedCostPercent?: number;
  recipeOtherCosts?: number;
  /** Estimated total cost of one recipe batch. */
  recipeTotalCost?: number;
  /** Estimated cost per base unit produced by the recipe. */
  unitCostFromBatch?: number;
  createdAt: string;
  updatedAt: string;
}

export type RecipeItemType = 'material' | 'product';

export interface RecipeItem {
  id: string; // unique item row id
  type: RecipeItemType;
  targetId: string; // ID of Material/Product, or a synthetic category key for category-choice ingredients
  name: string;
  quantity: number;
  unit: string;
  unitCost: number;
  totalCost: number;
  /** Fixed item by default; category items are chosen only when the final production is launched. */
  selectionMode?: 'fixed' | 'category';
  /** Material category used when selectionMode is "category" (ex: "Essências"). */
  targetCategory?: string;
  /** Choices made for category-based ingredients when a virtual recipe is used inside a one-off/custom item. */
  categorySelections?: Record<string, string>;
  /** Formato/opção escolhida de um item durável, como o desenho específico de um molde multicavidade. */
  durableOption?: string;
  /** Etapa da produção à qual este item pertence, quando a receita usa produção em etapas. */
  productionStageId?: string;
}

export interface ProductionStageDefinition {
  id: string;
  name: string;
  order: number;
  /** Tempo estimado desta etapa por batelada da receita. */
  laborMinutes: number;
}

export interface KitSlot {
  id: string;
  label: string;
  modelId: string;
  quantity: number;
}
export interface KitComponent {
  slotId: string;
  productId: string;
  label: string;
  aroma: string;
  quantity: number;
  reserved: number;
}
export interface Product {
  /** Configured during ordering, not manufactured or counted as a separate stock item. */
  kitSlots?: KitSlot[];
  id: string;
  /** Receita mãe que fornece composição e preço de venda; aroma e estoque continuam individuais. */
  parentRecipeId?: string;
  /** Vincula explicitamente as variações existentes desta família a esta mãe. */
  isFamilyMother?: boolean;
  /** Nome de apresentação efetivo, mantido para compatibilidade com pedidos, produção e relatórios. */
  name: string;
  /** Sobrescrita opcional. Quando vazio, o nome é gerado por Produto-base/Família + Variação. */
  customName?: string;
  category: string;
  /** Família/produto-base usada para agrupar variações da mesma peça (ex: Castiçal Lapidado). */
  productFamily?: string;
  /** Aroma/variação desta receita dentro da família (ex: Chá Branco). */
  fragrance?: string;
  /** Define se a variação acompanha automaticamente o primeiro aroma da receita ou foi escolhida manualmente. */
  fragranceMode?: 'auto' | 'manual';
  description?: string;
  imageUrl?: string;
  isIntermediate: boolean; // True if this item is a sub-component (like "Etiqueta", "Tag Kraft", "Laço")
  items: RecipeItem[];
  /** Ativa o fluxo de produção por etapas sem transformar cada fase em um produto separado. */
  useProductionStages?: boolean;
  /** Etapas configuradas para esta receita, na ordem em que são executadas. */
  productionStages?: ProductionStageDefinition[];
  embeddedLaborCost?: number;
  inventoryBusinessCost?: number;
  inventoryLaborCost?: number;
  materialsCost: number; // Sum of material + sub-product items
  productionTimeMinutes: number;
  hourlyRate: number; // R$/hour for artisan pro-labore
  laborCost: number; // (productionTimeMinutes / 60) * hourlyRate
  fixedCostPercent: number; // % of indirect atelier costs (energy, tools)
  fixedCost: number;
  otherCosts: number; // packaging, shipping boxes, gifts
  totalCost: number;
  profitMarginPercent: number; // Desired margin applied to material costs only (e.g. 50%)
  suggestedPrice: number; // Materials with margin + labor and remaining costs at cost value
  actualPrice: number; // Actual selling price chosen
  calculatedMarginPercent: number; // Share of the sale price left after non-labor business costs
  netProfit: number; // Amount left for the artisan after non-labor business costs; includes labor remuneration + commercial profit
  batchYield: number; // Number of units produced with this recipe (defaults to 1, or e.g. 50 tags)
  unitCostFromBatch: number; // totalCost / batchYield
  currentStock?: number; // Estoque atual disponível (peças/unidades prontas)
  /** Include this product in the monthly physical stock check. Defaults to true. */
  monthlyStocktakeEnabled?: boolean;
  /** Date of the last confirmed physical count (YYYY-MM-DD). */
  lastStocktakeAt?: string;
  minStock?: number; // Estoque mínimo de segurança para alerta
  /** Pausa manual do item. Independente do estoque mínimo/recomendado. */
  isPaused?: boolean;
  standardStock?: number; // Estoque padrão (meta ideal de peças em pronta-entrega)
  notes?: string; // Notas ou observações da receita/peça
  /** Receita criada a partir de um item personalizado de pedido; fica fora do catálogo normal. */
  isCustomRecipe?: boolean;
  /** Pedido/item que originou esta receita personalizada. */
  sourceSaleId?: string;
  sourceSaleItemId?: string;
  sourceCustomerId?: string;
  sourceCustomerName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseItem {
  id?: string;
  baseQuantity?: number;
  landedCost?: number;
  materialId: string;
  materialName: string;
  quantity: number;
  unit: UnitOfMeasure;
  packagePrice: number;
  totalPrice: number;
}

export interface Purchase {
  edits?: { id: string; date: string; previous: Omit<Purchase, 'edits'> }[];
  autoPaymentId?: string;
  paymentPlan?: PurchasePayment;
  cancelledAt?: string;
  stockApplied?: boolean;
  awaitingReceipt?: boolean;
  expectedDeliveryDate?: string;
  receivedDate?: string;
  id: string;
  date: string; // YYYY-MM-DD
  supplierId?: string;
  supplierName: string;
  invoiceNumber?: string;
  items: PurchaseItem[];
  shippingCost: number;
  totalAmount: number;
  notes?: string;
  createdAt: string;
}

export interface PurchaseEditOptions {
  operationId: string;
  expectedFingerprint: string;
  originalStockApplied?: boolean;
}

export interface PurchasePayment {
  paidNow: boolean;
  dueDate: string;
  account: string;
  cardId?: string;
  installments?: number;
}

export type DiscountType = 'percentage' | 'fixed';

export interface OrderDiscount {
  type: DiscountType;
  value: number;
  amount: number;
  code?: string;
  codeId?: string;
}

export interface DiscountCode {
  id: string;
  code: string;
  type: DiscountType;
  value: number;
  active?: boolean;
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  birthdate?: string; // YYYY-MM-DD
  email?: string;
  notes?: string;
  /** Reusable discount code automatically applied to new orders for this customer. */
  defaultDiscountCodeId?: string;
  /** Direct percentage discount when no reusable code is linked. */
  defaultDiscountPercent?: number;
  createdAt: string;
}

export type OrderType = 'pronta_entrega' | 'encomenda';
export type DeliveryStatus = 'entregue' | 'pendente_entrega' | 'parcial';
export type PaymentStatus = 'pago' | 'pendente_pagamento';

export interface SaleItem {
  kitComponents?: KitComponent[];
  kitPackaging?: RecipeItem[];
  deliveredQuantity?: number;
  returnedQuantity?: number;
  costIncomplete?: boolean;
  id?: string;
  productId: string;
  productName: string;
  productImageUrl?: string;
  quantity: number;
  unitPrice: number;
  /** Snapshot of the original unit price displayed to the customer; not charged. */
  originalUnitPrice?: number;
  unitCost: number;
  /** Snapshot of non-labor cost per unit used for financial margin calculations. */
  unitBusinessCost?: number;
  /** Snapshot of the artisan remuneration per unit. It helps form the price, but is not treated as an expense. */
  unitLaborRemuneration?: number;
  totalRevenue?: number;
  subtotal?: number;
  totalCost: number;
  totalProfit?: number;
  /** Item criado somente para este pedido; não entra no catálogo de produtos. */
  isCustom?: boolean;
  /** Composição opcional do item personalizado, preenchida quando os insumos forem conhecidos. */
  customRecipeItems?: RecipeItem[];
  /** Receita personalizada criada quando o item é produzido. */
  customProductId?: string;
  /** Quantidade já produzida e colocada em estoque para este item. */
  customProducedQuantity?: number;
  /** Última produção gerada a partir deste item personalizado. */
  customProductionId?: string;
  customProducedAt?: string;
  /** Quantidade fisicamente separada no ateliê e vinculada a este pedido. */
  reservedQuantity?: number;
  /** Quantidade já baixada do estoque físico por entrega/venda concluída. */
  stockConsumedQuantity?: number;
  /** Compatibilidade com itens personalizados criados antes do controle geral de reservas. */
  customStockConsumed?: boolean;
}

export interface Sale {
  consignmentLocationId?: string;
  consignmentCommissionPercent?: number;
  consignmentCommissionCents?: number;
  consignmentPeriodStart?: string;
  quantityCorrections?: {
    id: string;
    date: string;
    previousTotalRevenue: number;
    previousDeliveryHistory: DeliveryEvent[];
    items: { itemId: string; productName: string; quantityBefore: number; quantityAfter: number; deliveredBefore: number; deliveredAfter: number; stockRestored: number }[];
  }[];
  shippingCharged?: number;
  commercialStatus?: 'draft' | 'confirmed' | 'cancelled';
  cancelledAt?: string;
  financialTracking?: boolean;
  legacyPaidCents?: number;
  legacyDeliveryDate?: string;
  returnAdjustmentCents?: number;
  deliveryHistory?: DeliveryEvent[];
  paymentLabel?: string;
  orderNumber?: number;
  amountPaid?: number;
  id: string;
  date: string; // YYYY-MM-DD (data do pedido/venda)
  items?: SaleItem[]; // Lista de itens múltiplos do pedido
  productId: string; // Mantido para compatibilidade (primeiro item ou item principal)
  productName: string; // Resumo ou nome do produto principal
  productImageUrl?: string;
  quantity: number; // Total de peças somadas
  unitPrice: number;
  unitCost: number;
  totalRevenue: number;
  totalCost: number;
  /** Non-labor business cost snapshot (materials/fixed/other), when available. */
  totalBusinessCost?: number;
  /** Artisan remuneration snapshot included in the sold items, when available. */
  totalLaborRemuneration?: number;
  /** Profit remaining after covering both business costs and the intended labor remuneration. */
  commercialProfit?: number;
  /** Amount left for the artisan after non-labor business costs. Includes labor remuneration + commercial profit. */
  totalProfit: number;
  /** Percentage of revenue left after non-labor business costs. */
  marginPercent: number;
  customerId?: string; // ID do cliente cadastrado
  customerName?: string;
  customerContact?: string; // Telefone/WhatsApp do cliente
  channel?: string; // Elo7, Instagram, Feira, WhatsApp, etc.
  paymentMethod?: string; // 'offline', 'site' ou categoria personalizada
  /** Initial receipt settings, independent of the sale category. */
  initialReceipt?: { method: string; feeCalculation: 'automatic' | 'manual'; feeCents?: number; feeRatePercent?: number; pendingSettlement?: boolean };
  /** Order subtotal before discount. Kept as a snapshot for historical accuracy. */
  subtotalRevenue?: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountAmount?: number;
  /** Saved terms and applied amount for each discount. discountAmount remains the combined total. */
  discounts?: OrderDiscount[];
  /** Snapshot of the code used at checkout, so old orders never change retroactively. */
  discountCode?: string;
  discountCodeId?: string;
  notes?: string;

  // Novos campos para flexibilidade de Pedidos & Pronta Entrega
  orderType?: OrderType; // 'pronta_entrega' ou 'encomenda'
  deliveryStatus?: DeliveryStatus; // 'entregue' ou 'pendente_entrega'
  deliveryScheduledDate?: string; // YYYY-MM-DD (data prevista para entrega)
  deliveryActualDate?: string; // YYYY-MM-DD (quando foi entregue)
  paymentStatus?: PaymentStatus; // 'pago' ou 'pendente_pagamento'
  paymentScheduledDate?: string; // YYYY-MM-DD (data prevista para receber)
  paymentActualDate?: string; // YYYY-MM-DD (quando foi pago)

  createdAt: string;
}

export interface ProductionIngredientDeduction {
  id: string; // ID do item na receita
  targetId: string; // ID do Material ou Product
  type: RecipeItemType;
  name: string;
  unit: string;
  quantityPerBatch: number; // Qtd necessária por lote
  quantityTotal: number; // Qtd total consumida nesta produção
  unitCost: number; // Custo unitário do insumo
  totalCost: number; // Custo total do insumo consumido
  stockBefore: number; // Estoque antes da produção
  stockAfter: number; // Estoque após a baixa da produção
}

export type ProductionStatus = 'in_progress' | 'completed';

export interface ProductionStageProgress {
  stageId: string;
  stageName: string;
  order: number;
  /** Quantidade total planejada para passar por esta etapa. */
  plannedQuantity: number;
  /** Quantidade que já concluiu esta etapa. */
  completedQuantity: number;
  /** Tempo estimado desta etapa por batelada. */
  laborMinutes: number;
  /** Baixas acumuladas realizadas especificamente nesta etapa. */
  deductedItems: ProductionIngredientDeduction[];
}

export interface Production {
  automaticManufacturing?: AutomaticManufacture[];
  id: string;
  date: string; // YYYY-MM-DD
  productId: string;
  productName: string;
  productCategory?: string;
  productImageUrl?: string;
  isIntermediate?: boolean; // Peça final vs Componente/Sub-produto
  batchYield: number; // Rendimento por lote da receita (ex: 1 un, 10 un)
  batchCount: number; // Quantidade de lotes/bateladas produzidas
  quantityProduced: number; // Total de peças/unidades finalizadas. Em produção por etapas cresce apenas na última etapa.
  /** Quantidade total planejada para esta ordem de produção. */
  targetQuantity?: number;
  /** Situação atual. Registros antigos sem status são tratados como concluídos. */
  status?: ProductionStatus;
  costPerUnit: number; // Custo por peça da receita
  totalCost: number; // Custo acumulado da produção realizada até agora
  /** Custo total planejado caso a ordem seja concluída integralmente. */
  plannedTotalCost?: number;
  deductedItems: ProductionIngredientDeduction[]; // Insumos e sub-produtos consumidos
  /** Progresso das etapas, quando esta ordem usa produção em etapas. */
  stageProgress?: ProductionStageProgress[];
  /** Última composição adotada em um registro; as próximas etapas seguem a receita atual. */
  productionStagesSnapshot?: ProductionStageDefinition[];
  recipeItemsSnapshot?: RecipeItem[];
  /** Frontiers of already executed work; future work follows the catalog. */
  recipeProgress?: { items: Record<string, number>; labor: Record<string, number> };
  /** Prior definitions retained when the next step adopts an updated recipe. */
  recipeHistory?: Array<{
    id: string;
    date: string;
    batchYield: number;
    items: RecipeItem[];
    stages: ProductionStageProgress[];
  }>;
  /** Escolhas de ingredientes variáveis feitas no início desta ordem. */
  variableSelections?: Record<string, string>;
  /** Se false, a ordem é apenas registro e não movimenta estoque. */
  stockTrackingEnabled?: boolean;
  /** Registrada já pronta, sem lançamentos individuais das etapas. */
  recordedAsCompleted?: boolean;
  notes?: string;
  createdAt: string;
  completedAt?: string;
}

export type ProjectStatus = 'planning' | 'in_progress' | 'completed';

export interface ProjectChecklistItem {
  id: string;
  text: string;
  completed: boolean;
}

export interface ProjectMaterialQuote {
  category: string;
  unit: UnitOfMeasure;
  packageQuantity: number;
  packageUnit: UnitOfMeasure;
  packagePrice: number;
}

export interface ProjectRecipeItem extends RecipeItem {
  /** Quoted material used only in this project until the recipe is approved. */
  materialQuote?: ProjectMaterialQuote;
}

export interface ProjectProductLine {
  id: string;
  sourceSaleId?: string;
  /** Catalog recipes follow the current registered product. Custom recipes live only inside this project. */
  source: 'catalog' | 'custom';
  productId?: string;
  name: string;
  quantity: number;
  producedQuantity: number;
  batchYield: number;
  targetSalePrice?: number;
  notes?: string;
  customRecipeItems?: ProjectRecipeItem[];
  /** A comparison copy stays outside the production plan until approved. */
  isSimulation?: boolean;
  excludedFromBudget?: boolean;
  /** Project recipe pricing, initialized from the source when copying a catalog recipe. */
  recipePricing?: Pick<Product, 'productionTimeMinutes' | 'hourlyRate' | 'fixedCostPercent' | 'otherCosts'>;
  approvedAt?: string;
}

export interface ProjectMaterialLine {
  id: string;
  materialId: string;
  name: string;
  quantity: number;
  unit: string;
  /** "project" = quantidade total do projeto; "per_unit" = quantidade para cada unidade planejada. */
  scope: 'project' | 'per_unit';
  /** Choices for variable ingredients of a virtual material, specific to this project line. */
  categorySelections?: Record<string, string>;
  notes?: string;
}

export interface ProductionProject {
  id: string;
  sourceSaleIds?: string[];
  name: string;
  status: ProjectStatus;
  dueDate?: string;
  notes?: string;
  lines: ProjectProductLine[];
  /** Materiais usados diretamente no projeto, fora das receitas (embalagens, papéis, fitas etc.). */
  directMaterials?: ProjectMaterialLine[];
  checklist: ProjectChecklistItem[];
  createdAt: string;
  updatedAt: string;
}

export interface AtelierSettings {
  creditOrigins?: CreditOrigin[];
  lastOrderNumber?: number;
  pixKey?: string;
  pixHolder?: string;
  invoiceContact?: string;
  invoiceAddress?: string;
  atelierName: string;
  artisanName: string;
  defaultHourlyRate: number; // R$/h
  defaultFixedCostPercent: number; // %
  defaultProfitMargin: number; // %
  paymentMethods?: string[]; // Lista de formas/categorias de pagamento ('offline', 'site', etc.)
  discountCodes?: DiscountCode[];
}

export type NavTab = 
  | 'management'
  | 'discount-codes'
  | 'consignments'
  | 'home' 
  | 'materials' 
  | 'products' 
  | 'projects'
  | 'productions'
  | 'purchases' 
  | 'sales' 
  | 'reports' 
  | 'finance'
  | 'suppliers'
  | 'customers';

export interface TodoItem {
  id: string;
  text: string;
  completed: boolean;
  priority?: 'high' | 'normal' | 'low';
  dueDate?: string;
  createdAt: string;
}


export interface DeliveryEvent {
  id: string;
  date: string;
  itemId: string;
  quantity: number;
  kind: 'delivery' | 'return';
  restock?: boolean;
  unitBusinessCost?: number;
  unitLaborRemuneration?: number;
  unitRevenueCents?: number;
  note?: string;
}
export type FinanceEntryKind = 'receipt' | 'credit_use' | 'credit_grant' | 'credit_opening' | 'credit_release' | 'credit_refund' | 'refund' | 'expense_payment' | 'purchase_payment' | 'capital' | 'withdrawal' | 'cash_opening' | 'transfer' | 'settlement' | 'reversal';
export type CreditMovementKind = 'receipt' | 'credit_opening' | 'credit_grant' | 'credit_refund';
export interface CreditOrigin { id: string; name: string; kind: CreditMovementKind; }
export interface FinanceEntry {
  consignmentPaymentId?: string;
  consignmentPaymentFingerprint?: string;
  origin?: string;
  id: string;
  kind: FinanceEntryKind;
  date: string;
  createdAt: string;
  amountCents: number;
  allocatedCents?: number;
  feeCents?: number;
  feeCalculation?: 'automatic' | 'manual';
  /** Percentage saved with the receipt; later configuration changes do not recalculate it. */
  feeRatePercent?: number;
  concessionCents?: number;
  restoredCreditCents?: number;
  customerId?: string;
  saleId?: string;
  purchaseId?: string;
  billId?: string;
  referenceId?: string;
  method?: string;
  account?: string;
  targetAccount?: string;
  pendingSettlement?: boolean;
  note?: string;
  legacy?: boolean;
}
export interface FinanceBill {
  cardId?: string;
  installmentNumber?: number;
  installmentCount?: number;
  includedInRecipeCosts?: boolean;
  id: string;
  name: string;
  category: string;
  amountCents: number;
  dueDate: string;
  competenceDate: string;
  createdAt: string;
  cancelledAt?: string;
  purchaseId?: string;
}
export interface FinancialAccount { id: string; name: string; }
export interface CreditCard {
  id: string;
  name: string;
  closingDay: number;
  dueDay: number;
  paymentAccount: string;
}
export interface FinanceData {
  consignmentLocations?: ConsignmentLocation[];
  version: 1;
  entries: FinanceEntry[];
  bills: FinanceBill[];
  accounts?: FinancialAccount[];
  cards?: CreditCard[];
  cardReceiptFee?: { creditPercent: number };
}
export interface StockMovement {
  note?: string;
  /** Absent means the atelier. Local movements never change atelier stock twice. */
  consignment?: {
    locationId: string;
    kind: 'send' | 'opening' | 'sale' | 'return' | 'loss' | 'adjustment' | 'reclassify' | 'check' | 'undo';
    lotId?: string;
    productName?: string;
    unitPriceCents?: number;
    laborUnitCost?: number;
    operationId: string;
    fingerprint: string;
    periodStart?: string;
    commissionPercent?: number;
    checkRows?: (Omit<ConsignmentCountRow, 'sold'> & { sold?: number; remaining: number })[];
    originalOperationId?: string;
    originalSaleItemId?: string;
  };
  /** Local ID for a partner's stock; absent for the atelier. */
  locationId?: string;
  id: string;
  date: string;
  targetId: string;
  type: 'material' | 'product';
  quantity: number;
  reason: string;
  referenceId?: string;
  businessUnitCost?: number;
}

export interface ConsignmentLocation {
  id: string;
  name: string;
  contact: string;
  commissionPercent: number;
  notes: string;
  archived?: boolean;
  updatedAt: string;
}
export interface ConsignmentCountRow {
  productId: string;
  sold: number;
  returned: number;
  lost: number;
}

export interface AutomaticManufacture {
  type: 'material' | 'product';
  targetId: string;
  name: string;
  quantity: number;
  unit: string;
}
