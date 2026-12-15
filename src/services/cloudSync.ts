import { withoutReservations } from '../utils/configurableKits';
import { createRecordStore, HEAD_ID, LEGACY_ID, WorkspaceRevisionError, canonicalJSON, decodeRecordHead, digest, withoutRecordPhotos } from './workspaceRecordStore';
import { firestoreRecordAdapter } from './firestoreRecordAdapter';
import { syncFailureKind } from './syncRetryPolicy';
import { applyFinanceCommand, emptyFinance, validateFinanceData, type FinanceCommand } from "../utils/financeLedger";
import {
  doc,
  onSnapshot,
  Unsubscribe
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Material, Product, Purchase, Sale, Customer, Supplier, AtelierSettings, TodoItem, Production, ProductionProject, FinanceData, StockMovement } from '../types';

export interface WorkspaceData {
  finance?: FinanceData;
  stockMovements?: StockMovement[];
  materials: Material[];
  products: Product[];
  productions?: Production[];
  projects?: ProductionProject[];
  purchases: Purchase[];
  sales: Sale[];
  customers?: Customer[];
  paymentMethods?: string[];
  suppliers: Supplier[];
  settings: AtelierSettings;
  todos?: TodoItem[];
  version?: number;
  revision?: number;
  updatedAt?: string;
  lastModifiedBy?: string;
}

type WorkspaceEntityKey = 'materials' | 'products' | 'productions' | 'projects' | 'purchases' | 'sales' | 'customers' | 'suppliers' | 'todos';

export interface WorkspaceSyncBase {
  schema: 1;
  entities: Record<WorkspaceEntityKey, Record<string, string>>;
  paymentMethods: string;
  settings: string;
  bills?: Record<string, string>;
  accounts?: Record<string, string>;
  cards?: Record<string, string>;
  cardReceiptFee?: string;
  consignmentLocations?: Record<string,string>;
}

export type CloudSyncStatus = 'offline' | 'idle' | 'pending' | 'syncing' | 'synced' | 'error';

export class CloudSyncConflictError extends Error {
  cloudRevision: number;
  expectedRevision: number;
  cloudData?: WorkspaceData;

  constructor(cloudRevision: number, expectedRevision: number, cloudData?: WorkspaceData) {
    super('O backup da nuvem mudou desde a última sincronização. Nada foi sobrescrito.');
    this.name = 'CloudSyncConflictError';
    this.cloudRevision = cloudRevision;
    this.expectedRevision = expectedRevision;
    this.cloudData = cloudData;
  }
}

export class OrderSyncConflictError extends Error {
  constructor(order: Sale) {
    super(`O pedido #${order.orderNumber || order.id} recebeu outra alteração ou movimento na nuvem. Sua edição continua salva neste aparelho. Confira as duas versões antes de sincronizar.`);
    this.name = 'OrderSyncConflictError';
  }
}

function sanitizeForFirestore<T>(data: T): T {
  if (data === undefined) return null as unknown as T;
  if (data === null || typeof data !== 'object') return data;
  if (Array.isArray(data)) return data.map((item) => item === undefined ? null : sanitizeForFirestore(item)) as unknown as T;
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(data as Record<string, any>)) {
    if (value !== undefined) clean[key] = sanitizeForFirestore(value);
  }
  return clean as T;
}

function workspaceFromData(data: any): WorkspaceData {
  data=withoutRecordPhotos(data);
  return {
    finance: data.finance || emptyFinance(), stockMovements: data.stockMovements || [],
    materials: data.materials || [], products: data.products || [], productions: data.productions || [], projects: data.projects || [],
    purchases: data.purchases || [], sales: data.sales || [], customers: data.customers || [],
    paymentMethods: data.paymentMethods || [], suppliers: data.suppliers || [], settings: data.settings,
    todos: data.todos || [], version: data.version, revision: data.revision || 0,
    updatedAt: data.updatedAt, lastModifiedBy: data.lastModifiedBy,
  };
}

const fingerprint = (value: unknown) => JSON.stringify(value === undefined ? '__missing__' : withoutRecordPhotos(value));
const storedFingerprint = (value?: string) => {
  if(value===undefined) return fingerprint(undefined);
  if(!/"(?:imageUrl|productImageUrl)":/.test(value)) return value;
  try { return fingerprint(JSON.parse(value)); } catch { return value; }
};

function mergeEntityList<T extends { id: string }>(base: Record<string, string>, local: T[] = [], cloud: T[] = []): T[] {
  const localById = new Map(local.map((item) => [item.id, item]));
  const cloudById = new Map(cloud.map((item) => [item.id, item]));
  const orderedIds = [
    ...local.map((item) => item.id),
    ...cloud.map((item) => item.id).filter((id) => !localById.has(id)),
    ...Object.keys(base).filter((id) => !localById.has(id) && !cloudById.has(id)),
  ];

  return orderedIds.flatMap((id) => {
    const localItem = localById.get(id);
    const cloudItem = cloudById.get(id);
    const localChanged = fingerprint(localItem) !== storedFingerprint(base[id]);

    // A mudança pendente deste aparelho vence apenas para o registro alterado aqui.
    // Nos demais registros, preservamos a versão mais nova recebida da nuvem.
    const selected = localChanged ? localItem : cloudItem;
    return selected ? [selected] : [];
  });
}

function mergeValue<T>(baseFingerprint: string, local: T, cloud: T): T {
  return fingerprint(local) !== baseFingerprint ? local : cloud;
}

function mergeWixOrderSettings(base: WorkspaceSyncBase, local: WorkspaceData, cloud: WorkspaceData): AtelierSettings {
  let previous: Partial<AtelierSettings> = {};
  try { previous = JSON.parse(base.settings) || {}; } catch { /* legacy data */ }
  const fields = (settings: Partial<AtelierSettings>) => [settings.wixStockReservations || [], settings.wixInternalDeliveries || {}] as const;
  const before = canonicalJSON(fields(previous));
  const left = canonicalJSON(fields(local.settings));
  const right = canonicalJSON(fields(cloud.settings));
  const localChanged = before !== left;
  const cloudChanged = before !== right;
  const conflict = 'Há alterações de estoque ou entrega dos pedidos Wix em outro aparelho. As reservas foram preservadas; confira a versão mais recente antes de tentar de novo.';
  if (localChanged && cloudChanged && left !== right) throw new Error(conflict);
  if (localChanged || cloudChanged) {
    const cloudProducts = new Map(cloud.products.map(product => [product.id, product]));
    for (const product of local.products) {
      const other = cloudProducts.get(product.id);
      if (other && product.currentStock !== other.currentStock) {
        let beforeProduct: Product | undefined;
        try { beforeProduct = JSON.parse(storedFingerprint(base.entities.products[product.id])); } catch { /* new product */ }
        if (beforeProduct && product.currentStock !== beforeProduct.currentStock && other.currentStock !== beforeProduct.currentStock) throw new Error(conflict);
      }
    }
  }
  const mergeMap = (key: 'wixRecipeLinks' | 'wixAgreedDeliveryDates') => {
    const baseMap = previous[key] || {}, localMap = local.settings[key] || {}, cloudMap = cloud.settings[key] || {};
    const keys = new Set([...Object.keys(baseMap), ...Object.keys(localMap), ...Object.keys(cloudMap)]);
    return Object.fromEntries([...keys].flatMap(id => {
      const old = Object.hasOwn(baseMap, id) ? baseMap[id] : undefined;
      const changed = Object.hasOwn(localMap, id) ? localMap[id] : undefined;
      const remote = Object.hasOwn(cloudMap, id) ? cloudMap[id] : undefined;
      const selected = changed !== old ? changed : remote;
      return selected === undefined ? [] : [[id,selected]];
    }));
  };
  const result = { ...mergeValue(base.settings,local.settings,cloud.settings) };
  const tracked = localChanged ? local.settings : cloud.settings;
  if (tracked.wixStockReservations) result.wixStockReservations = tracked.wixStockReservations;
  else delete result.wixStockReservations;
  if (tracked.wixInternalDeliveries) result.wixInternalDeliveries = tracked.wixInternalDeliveries;
  else delete result.wixInternalDeliveries;
  for (const key of ['wixRecipeLinks','wixAgreedDeliveryDates'] as const) {
    const map = mergeMap(key);
    if (Object.keys(map).length) result[key] = map;
    else delete result[key];
  }
  return result;
}

export function createWorkspaceSyncBase(workspace: WorkspaceData): WorkspaceSyncBase {
  const entities = {} as WorkspaceSyncBase['entities'];
  const lists: Record<WorkspaceEntityKey, Array<{ id: string }>> = {
    materials: workspace.materials,
    products: workspace.products,
    productions: workspace.productions || [],
    projects: workspace.projects || [],
    purchases: workspace.purchases,
    sales: workspace.sales,
    customers: workspace.customers || [],
    suppliers: workspace.suppliers,
    todos: workspace.todos || [],
  };

  (Object.keys(lists) as WorkspaceEntityKey[]).forEach((key) => {
    entities[key] = Object.fromEntries(lists[key].map((item) => [item.id, fingerprint(item)]));
  });

  return {
    schema: 1,
    entities,
    paymentMethods: fingerprint(workspace.paymentMethods || []),
    settings: fingerprint(workspace.settings),
    bills: Object.fromEntries((workspace.finance?.bills || []).map(b => [b.id, fingerprint(b)])),
    accounts: Object.fromEntries((workspace.finance?.accounts || []).map(account => [account.id, fingerprint(account)])),
    cards: Object.fromEntries((workspace.finance?.cards || []).map(card => [card.id, fingerprint(card)])),
    cardReceiptFee: fingerprint(workspace.finance?.cardReceiptFee ?? null),
    consignmentLocations: Object.fromEntries((workspace.finance?.consignmentLocations || []).map(location => [location.id,fingerprint(location)])),
  };
}

/**
 * Mesclagem em três vias: compara a cópia que este aparelho recebeu por último
 * com o estado local pendente e com a revisão atual da nuvem.
 */
export function mergeWorkspaceData(
  base: WorkspaceSyncBase,
  local: WorkspaceData,
  cloud: WorkspaceData
): WorkspaceData {
  // An offline edit may change reservations or release an overpayment as credit.
  // Never combine it blindly with a newer delivery, cancellation or receipt.
  // Unrelated orders, recipes and customer movements can still merge normally.
  const localEntries = new Map((local.finance?.entries || []).map(entry => [entry.id, entry]));
  const cloudSales = new Map(cloud.sales.map(sale => [sale.id, sale]));
  const editedSales: Sale[] = [];
  const same = (left: unknown, right: unknown) => canonicalJSON(sanitizeForFirestore(withoutRecordPhotos(left ?? null))) === canonicalJSON(sanitizeForFirestore(withoutRecordPhotos(right ?? null)));
  // Reservations are derived from current stock, rather than a competing edit.
  const orderContent = (sale?: Sale) => sale && ({ ...sale, items: sale.items?.map(withoutReservations) });
  const sameOrder = (left?: Sale, right?: Sale) => same(orderContent(left), orderContent(right));
  for (const sale of compactWorkspaceForCloud(local).sales) {
    const stored = base.entities.sales[sale.id];
    const previous = stored ? JSON.parse(stored) as Sale : undefined;
    if (sameOrder(sale, previous)) continue;
    const remote = cloudSales.get(sale.id);
    if (!sameOrder(remote, previous) && !sameOrder(remote, sale)) throw new OrderSyncConflictError(sale);
    if ((cloud.finance?.entries || []).some(entry => entry.saleId === sale.id && !same(entry, localEntries.get(entry.id)))) {
      throw new OrderSyncConflictError(sale);
    }
    // A cancellation already applied locally carries cleared reservations and
    // its original ledger movements. It is also an immutable history item:
    // merging it as an ordinary edit replays save_order against a cancelled row.
    if (sale.commercialStatus !== 'cancelled') editedSales.push(sale);
  }
  let merged: WorkspaceData = {
    ...cloud,
    finance: {
      ...cloud.finance, ...local.finance, version: 1,
      entries: unionRecords(local.finance?.entries, cloud.finance?.entries),
      ...(local.finance?.consignmentLocations || cloud.finance?.consignmentLocations ? {consignmentLocations: mergeEntityList(base.consignmentLocations || {},local.finance?.consignmentLocations,cloud.finance?.consignmentLocations)} : {}),
      ...(local.finance?.cardReceiptFee || cloud.finance?.cardReceiptFee ? { cardReceiptFee: base.cardReceiptFee === undefined ? cloud.finance?.cardReceiptFee || local.finance?.cardReceiptFee : mergeValue(base.cardReceiptFee, local.finance?.cardReceiptFee ?? null, cloud.finance?.cardReceiptFee ?? null) || undefined } : {}),
      bills: mergeEntityList(base.bills || {}, local.finance?.bills, cloud.finance?.bills),
      ...(local.finance?.accounts || cloud.finance?.accounts ? { accounts: mergeEntityList(base.accounts || {}, local.finance?.accounts, cloud.finance?.accounts) } : {}),
      ...(local.finance?.cards || cloud.finance?.cards ? { cards: mergeEntityList(base.cards || {}, local.finance?.cards, cloud.finance?.cards) } : {}),
    },
    stockMovements: unionRecords(local.stockMovements, cloud.stockMovements),
    materials: mergeEntityList(base.entities.materials, local.materials, cloud.materials),
    products: mergeEntityList(base.entities.products, local.products, cloud.products),
    productions: mergeEntityList(base.entities.productions, local.productions || [], cloud.productions || []),
    projects: mergeEntityList(base.entities.projects, local.projects || [], cloud.projects || []),
    purchases: mergeEntityList(base.entities.purchases, local.purchases, cloud.purchases),
    sales: mergeEntityList(base.entities.sales, local.sales, cloud.sales),
    customers: mergeEntityList(base.entities.customers, local.customers || [], cloud.customers || []),
    suppliers: mergeEntityList(base.entities.suppliers, local.suppliers, cloud.suppliers),
    todos: mergeEntityList(base.entities.todos, local.todos || [], cloud.todos || []),
    paymentMethods: mergeValue(base.paymentMethods, local.paymentMethods || [], cloud.paymentMethods || []),
    settings: mergeWixOrderSettings(base, local, cloud),
  };
  // Recompute reservations with the latest merged stock and other orders. Local
  // receipts/credit releases keep their IDs and are not registered a second time.
  for (const sale of editedSales) if (!sale.consignmentLocationId) merged = applyFinanceCommand(merged, { type: 'save_order', sale });
  return merged;
}

export function compactWorkspaceForCloud(workspace: WorkspaceData): WorkspaceData {
  return withoutRecordPhotos(workspace);
}

/**
 * Upload protegido por revisão (optimistic concurrency control).
 * Só grava se a revisão na nuvem ainda for exatamente a que este aparelho leu.
 * Antes de substituir o backup atual, preserva uma cópia na área de recuperação desta base.
 */
const stores = new Map<string, ReturnType<typeof createRecordStore>>();
function recordStore(userId:string) {
  let store=stores.get(userId);
  if(!store){store=createRecordStore(firestoreRecordAdapter(db,userId),userId);stores.set(userId,store);}
  return store;
}
async function mutateRecords(userId:string,mutator:(current:WorkspaceData|null)=>WorkspaceData,expectedRevision?:number,label='Web',flattenExisting=false) {
  try { return workspaceFromData(await recordStore(userId).mutate(mutator,expectedRevision,label,flattenExisting)); }
  catch(error){if(error instanceof WorkspaceRevisionError)throw new CloudSyncConflictError(error.cloudData.revision||0,error.expectedRevision,workspaceFromData(error.cloudData));throw error;}
}
/** Opt-in sweep. The previous manifest and immutable history remain available. */
export async function optimizeWorkspaceRecords(userId:string,expectedRevision:number):Promise<WorkspaceData> {
  if(!userId || !Number.isSafeInteger(expectedRevision) || expectedRevision<1)throw new Error('Sincronize este aparelho antes de otimizar as fichas.');
  return mutateRecords(userId,current=>{
    if(!current) throw new Error('Nenhum backup foi encontrado na nuvem.');
    return current;
  },expectedRevision,'Otimização de fichas',true);
}
export async function uploadWorkspaceToCloud(
  userId:string,workspace:WorkspaceData,deviceLabel='Web',expectedRevision?:number
):Promise<WorkspaceData> {
  if(!userId)throw new Error('Usuário não autenticado.');
  const compact=compactWorkspaceForCloud(workspace);
  validateFinanceData(compact.finance||emptyFinance(),compact.stockMovements||[]);
  return mutateRecords(userId,()=>sanitizeForFirestore(compact),expectedRevision,deviceLabel);
}
const workspaceReads = new Map<string, Promise<WorkspaceData | null>>();
const workspaceObservations = new Map<string, { head: string | null; legacyDigest: string }>();
export function fetchWorkspaceFromCloud(userId:string):Promise<WorkspaceData|null> {
  if(!userId)return Promise.resolve(null);
  const pending=workspaceReads.get(userId);
  if(pending)return pending;
  const read=recordStore(userId).read()
    .then(async loaded=>{
      if(loaded)workspaceObservations.set(userId,{head:loaded.head?canonicalJSON(loaded.head):null,legacyDigest:loaded.head?.legacyDigest||await digest(loaded.data)});
      return loaded?workspaceFromData(loaded.data):null;
    })
    .finally(()=>{workspaceReads.delete(userId);});
  workspaceReads.set(userId,read);
  return read;
}
export async function fetchPreviousWorkspaceFromCloud(userId:string):Promise<WorkspaceData|null> {
  if(!userId)return null;
  const loaded=await recordStore(userId).previous();
  return loaded?workspaceFromData(loaded.data):null;
}
export function subscribeToWorkspace(userId:string,onData:(data:WorkspaceData)=>void,onError?:(error:Error)=>void):Unsubscribe {
  let stopped=false,sequence=0;
  let running=false,requested=false;
  let timer:ReturnType<typeof setTimeout>|undefined;
  const listeners: Unsubscribe[]=[];
  const stop=()=>{if(stopped)return;stopped=true;sequence++;if(timer!==undefined)clearTimeout(timer);listeners.splice(0).forEach(unsubscribe=>unsubscribe());};
  const report=(error:Error)=>{
    if(stopped)return;
    if(syncFailureKind(error)==='quota')stop();
    onError?.(error);
  };
  // Both listeners are needed during cutover: a stale tab must never silently
  // change the legacy workspace behind the new record-based store.
  const refresh=async()=>{
    running=true;
    try {
      while(requested&&!stopped){
        requested=false;const current=sequence;
        try{const data=await fetchWorkspaceFromCloud(userId);if(!stopped&&current===sequence&&data)onData(data);}
        catch(error){if(!stopped&&(current===sequence||syncFailureKind(error)==='quota'))report(error as Error);}
      }
    } finally {running=false;}
  };
  const schedule=()=>{
    sequence++;requested=true;
    if(stopped||running||timer!==undefined)return;
    // The two initial snapshots describe one workspace, not two full downloads.
    timer=setTimeout(()=>{timer=undefined;void refresh();},0);
  };
  for(const id of [HEAD_ID,LEGACY_ID]) {
    if(stopped)break;
    const unsubscribe=onSnapshot(doc(db,'users',userId,'workspaces',id),async snapshot=>{
    if(snapshot.metadata.hasPendingWrites||snapshot.metadata.fromCache||stopped)return;
    try {
      const known=workspaceObservations.get(userId);
      if(known && typeof snapshot.exists==='function') {
        if(id===HEAD_ID) {
          const fingerprint=snapshot.exists()?canonicalJSON(decodeRecordHead(snapshot.data(),userId)):null;
          if(fingerprint===known.head)return;
        } else if(await digest(snapshot.exists()?snapshot.data():null)===known.legacyDigest)return;
      }
      if(!stopped)schedule();
    }catch(error){report(error as Error);}
  },report);
    if(stopped)unsubscribe();else listeners.push(unsubscribe);
  }
  return stop;
}

function unionRecords<T extends { id: string }>(local: T[] = [], cloud: T[] = []): T[] {
  const map = new Map(local.map(e => [e.id, e])); for (const e of cloud) map.set(e.id, e); return [...map.values()];
}
/** Each credit/order operation is recomputed inside the Firestore transaction. */
export async function executeFinanceInCloud(userId:string,local:WorkspaceData,base:WorkspaceSyncBase|null,command:FinanceCommand,expectedRevision=local.revision):Promise<WorkspaceData> {
  // Re-read and recalculate inside one transaction. A retry never consumes
  // stock or credit twice, and unrelated record changes are preserved.
  let expected=expectedRevision;
  for(let attempt=0;attempt<3;attempt++) {
    try{return await mutateRecords(userId,cloud=>{
      const merged=cloud?mergeWorkspaceData(base||createWorkspaceSyncBase(cloud),local,cloud):local;
      if(cloud)merged.sales=merged.sales.map(s=>{
        const current=cloud.sales.find(x=>x.id===s.id);
        if(!current?.financialTracking)return s;
        return {...s,commercialStatus:current.commercialStatus,cancelledAt:current.cancelledAt,financialTracking:true,legacyPaidCents:current.legacyPaidCents,returnAdjustmentCents:current.returnAdjustmentCents,deliveryHistory:current.deliveryHistory,items:s.items?.map(it=>{const ci=current.items?.find(x=>x.id===it.id);return ci?{...it,deliveredQuantity:ci.deliveredQuantity,returnedQuantity:ci.returnedQuantity,stockConsumedQuantity:ci.stockConsumedQuantity}:it;})};
      });
      return sanitizeForFirestore(compactWorkspaceForCloud(applyFinanceCommand(merged,command)));
    },expected,'Financeiro');}catch(error){if(error instanceof CloudSyncConflictError&&attempt<2){expected=error.cloudRevision;continue;}throw error;}
  }
  throw new Error('Não foi possível concluir a operação financeira.');
}
