import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { DEFAULT_PRODUCTS, DEFAULT_SETTINGS } from '../src/utils/storage';

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Event', 'MouseEvent', 'localStorage']) {
  Object.defineProperty(globalThis, key, { value: (dom.window as any)[key], configurable: true });
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
const alerts: string[] = [];
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, alert: (message: string) => alerts.push(message), confirm: () => true, requestAnimationFrame: (f: () => void) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout });
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
dom.window.scrollTo = () => {};
const fixture = {
  materials: [], products: [{ ...DEFAULT_PRODUCTS[0], id: 'p', name: 'Vela teste', actualPrice: 50, currentStock: 10, isIntermediate: false, isCustomRecipe: false, productFamily: undefined, fragrance: undefined }],
  sales: [], purchases: [], productions: [], customers: [], suppliers: [], todos: [], projects: [], paymentMethods: ['PIX'],
  settings: DEFAULT_SETTINGS, finance: { version: 1, entries: [], bills: [] }, stockMovements: [], revision: 1,
};
const scenario = { cloud: fixture as any, uploads: 0, financeCalls: 0, quota: true, delayedRead: null as Promise<any> | null, delayedUpload: null as Promise<any> | null, lastUpload: null as any, errors: new Set<(error: Error) => void>() };
(globalThis as any).__orderLocalSave = scenario;
const quotaError = Object.assign(new Error('Quota limit exceeded. Free daily write units per project'), { code: 'resource-exhausted' });
const mocks: Record<string, string> = {
  firebase: `export const auth={},googleProvider={},db={}; export const signInWithPopup=async()=>{},firebaseSignOut=async()=>{};
    export const onAuthStateChanged=(_auth,callback)=>{let active=true;queueMicrotask(()=>{if(active)callback({uid:'test',email:'test@example.com'});});return ()=>{active=false;};};`,
  cloud: `const s=globalThis.__orderLocalSave;
    export {createWorkspaceSyncBase,mergeWorkspaceData,compactWorkspaceForCloud,CloudSyncConflictError,OrderSyncConflictError} from ${JSON.stringify(resolve('src/services/cloudSync.ts'))};
    export const syncUserProfile=async()=>{};
    export const fetchWorkspaceFromCloud=()=>s.delayedRead || Promise.resolve(s.cloud);
    export const optimizeWorkspaceRecords=async()=>{throw Error("Unexpected maintenance");};
    export const fetchPreviousWorkspaceFromCloud=async()=>null;
    export const subscribeToWorkspace=(_uid,_data,error)=>{s.errors.add(error);return ()=>s.errors.delete(error);};
    export const executeFinanceInCloud=async()=>{s.financeCalls++;throw Object.assign(Error('Quota limit exceeded. Free daily write units per project'),{code:'resource-exhausted'});};
    export const uploadWorkspaceToCloud=async(_uid,data)=>{s.uploads++;s.lastUpload=data;if(s.delayedUpload)return s.delayedUpload;if(s.quota)throw Object.assign(Error('Quota limit exceeded'),{code:'resource-exhausted'});s.cloud={...data,revision:(s.cloud.revision||0)+1};return s.cloud;};`,
};
const bundle = await build({ entryPoints: ['src/App.tsx'], bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', plugins: [{ name: 'cloud-quota', setup(build) {
  build.onResolve({ filter: /\/lib\/firebase$/ }, () => ({ path: 'firebase', namespace: 'mock' }));
  build.onResolve({ filter: /\/services\/cloudSync$/ }, () => ({ path: 'cloud', namespace: 'mock' }));
  build.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js', resolveDir: process.cwd() }));
} }] });
const module = { exports: {} as any };
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const App = module.exports.default;
const snapshotKey = 'liare:liare_connected_v1:atelie_workspace_finance_v1';
const pendingKey = 'liare:liare_connected_v1:atelie_cloud_sync_pending_v1';
localStorage.setItem(snapshotKey, JSON.stringify(fixture));
const saved = () => JSON.parse(localStorage.getItem(snapshotKey)!);
const { createRoot } = await import('react-dom/client');
let root = createRoot(document.querySelector('#root')!);
const click = async (text: string) => {
  const button = [...document.querySelectorAll('button')].find(node => node.textContent?.trim() === text);
  assert(button, `Botão ${text}`);
  await act(async () => button.click());
};
const fill = async (label: string, value: string) => {
  const input = document.querySelector(`[aria-label="${label}"]`) as HTMLInputElement;
  assert(input, `Campo ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
};
async function prepareOrder(name: string) {
  await click('Pedidos');
  await click('Registrar Novo Pedido / Venda');
  await fill('Nome avulso', name);
  await click('Continuar para produtos');
  const model = document.querySelector('#order-product-search-combobox-model') as HTMLSelectElement;
  assert(model);
  await act(async () => { model.value = 'product:p'; model.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
  await fill('Quantidade do produto', '2');
  await click('Adicionar');
  await click('Conferir pedido');
  await fill('Valor já pago', '35');
}
async function mount() { await act(async () => root.render(<App />)); }
async function remount() { await act(async () => root.unmount()); root = createRoot(document.querySelector('#root')!); await mount(); }
async function cloudPanel() {
  await act(async () => (document.querySelector('[aria-label="Configurações"]') as HTMLElement).click());
  await click('Gerenciar conta e sincronização');
}
await mount();
await act(async () => scenario.errors.forEach(onError => onError(quotaError)));
await prepareOrder('Cliente com cota bloqueada');
await click('Concluir Pedido');
assert.equal(alerts.length, 0, alerts.join('; '));
assert.equal(scenario.financeCalls, 0, 'Salvar pedido nunca exige a transação remota');
assert.equal(scenario.uploads, 0, 'Uma cota já bloqueada não é chamada novamente ao salvar');
assert.equal(saved().sales.length, 1);
assert.equal(saved().sales[0].customerName, 'Cliente com cota bloqueada');
assert.equal(saved().finance.entries[0].amountCents, 3500);
assert.equal(saved().sales[0].items[0].reservedQuantity, 2);
assert.equal(localStorage.getItem(pendingKey), 'true');
assert(document.querySelector('[data-testid="order-detail"]'), 'Pedido salvo pode ser aberto para gerar fatura');
const firstId = saved().sales[0].id;
await remount();
assert.equal(saved().sales[0].id, firstId, 'Reabertura preserva o pedido pendente contra a nuvem antiga');
assert.equal(saved().finance.entries.length, 1);

// The same local document syncs after the outage without creating a second receipt.
scenario.quota = false;
const originalNow = Date.now;
Date.now = () => originalNow() + 27 * 60 * 60 * 1000; // provider's next daily renewal
await cloudPanel();
await click('Enviar agora');
assert.equal(localStorage.getItem(pendingKey), null);
assert.equal(scenario.cloud.sales.length, 1);
assert.equal(scenario.cloud.finance.entries.length, 1);
await click('Fechar');

// Editing an already-synced order also works with quota exhausted.
scenario.quota = true;
await act(async () => scenario.errors.forEach(onError => onError(quotaError)));
const receiptsBeforeEdit = structuredClone(saved().finance.entries);
const originalOrderNumber = saved().sales[0].orderNumber;
const uploadsBeforeEdit = scenario.uploads;
async function openFirstOrder() {
  await click('Pedidos');
  await click(`Pedido #${String(originalOrderNumber).padStart(6, '0')}`);
}
async function fillOrderLabel(label: string, value: string) {
  const form = document.querySelector('[aria-label="Editar pedido"]')!;
  const row = [...form.querySelectorAll('label')].find(node => node.textContent?.includes(label));
  const control = row?.querySelector('input,textarea') as HTMLInputElement;
  assert(control, label);
  await act(async () => {
    const prototype = control.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(control, value);
    control.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}
await openFirstOrder();
await click('Editar pedido');
await fillOrderLabel('Contato', '11999990000');
await fillOrderLabel('Prazo de entrega', '2026-11-10');
await click('Continuar para produtos');
await click('Conferir pedido');
await fillOrderLabel('Combinado / observações', 'Entregar na portaria');
await click('Salvar alterações');
assert(!document.querySelector('[aria-label="Editar pedido"]'));
await click('Editar itens');
await fill('Quantidade de Vela teste', '3');
await fill('Preço de Vela teste', '20');
await click('Conferir pedido');
await click('Salvar alterações');
assert.equal(scenario.financeCalls, 0, 'Editar pedido sincronizado não exige transação remota');
assert.equal(scenario.uploads, uploadsBeforeEdit, 'Editar durante a pausa não chama a nuvem');
assert.equal(alerts.length, 0, alerts.join('; '));
assert.equal(saved().sales.length, 1);
assert.equal(saved().sales[0].orderNumber, originalOrderNumber);
assert.equal(saved().sales[0].totalRevenue, 60);
assert.equal(saved().sales[0].items[0].reservedQuantity, 3);
assert.equal(saved().products[0].currentStock, 10);
assert.deepEqual(saved().finance.entries, receiptsBeforeEdit);
await remount();
assert.equal(saved().sales[0].customerContact, '11999990000');
assert.equal(saved().sales[0].deliveryScheduledDate, '2026-11-10');
assert.equal(saved().sales[0].notes, 'Entregar na portaria');
assert.equal(saved().sales[0].totalRevenue, 60);
assert.equal(localStorage.getItem(pendingKey), 'true');
scenario.quota = false;
Date.now = () => originalNow() + 54 * 60 * 60 * 1000;
await cloudPanel();
await click('Enviar agora');
await click('Fechar');
assert.equal(localStorage.getItem(pendingKey), null);
assert.equal(scenario.cloud.sales.length, 1);
assert.equal(scenario.cloud.sales[0].totalRevenue, 60);
assert.equal(scenario.cloud.sales[0].notes, 'Entregar na portaria');
assert.deepEqual(scenario.cloud.finance.entries, receiptsBeforeEdit);

// A connected account is allowed to save while its initial cloud read hangs/offline.
scenario.delayedRead = new Promise(() => {});
Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
await remount();
await prepareOrder('Cliente sem conexão');
await click('Concluir Pedido');
assert.equal(saved().sales.length, 2);
assert.equal(saved().finance.entries.length, 2);
assert.equal(scenario.financeCalls, 0);
assert.equal(alerts.length, 0, alerts.join('; '));
scenario.delayedRead = null;
Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
await remount();

// An old upload response cannot clear a newer order or existing-order edit.
await openFirstOrder();
await click('Editar pedido');
await click('Continuar para produtos');
await click('Conferir pedido');
await fillOrderLabel('Combinado / observações', 'Edição anterior ao envio');
await click('Salvar alterações');
let resolveUpload!: (value: any) => void;
scenario.delayedUpload = new Promise(resolve => { resolveUpload = resolve; });
await cloudPanel();
await click('Enviar agora');
await click('Fechar');
await prepareOrder('Cliente durante envio');
await click('Concluir Pedido');
const latestId = saved().sales[0].id;
await openFirstOrder();
await click('Editar pedido');
await click('Continuar para produtos');
await click('Conferir pedido');
await fillOrderLabel('Combinado / observações', 'Edição mais recente durante envio');
await click('Salvar alterações');
await act(async () => resolveUpload({ ...scenario.lastUpload, revision: 10 }));
assert.equal(saved().sales.find((sale:any)=>sale.id===firstId).notes, 'Edição mais recente durante envio');
assert.equal(saved().sales.length, 3);
assert(saved().sales.some((sale: any) => sale.id === latestId));
assert.equal(localStorage.getItem(pendingKey), 'true');
scenario.delayedUpload = null;
await cloudPanel();
await click('Enviar agora');
await click('Fechar');
assert.equal(scenario.cloud.sales.length, 3);
assert.equal(scenario.cloud.finance.entries.length, 3);
assert.equal(scenario.cloud.sales.find((sale:any)=>sale.id===firstId).notes, 'Edição mais recente durante envio');

// A real device-storage failure keeps the form; retry reuses its document ID.
await prepareOrder('Cliente com falha no aparelho');
const nativeSet = dom.window.Storage.prototype.setItem;
dom.window.Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
await click('Concluir Pedido');
assert(document.querySelector('.liare-new-order'), 'Falha local não fecha o formulário');
assert(alerts.at(-1)?.includes('Não foi possível confirmar a cópia'));
dom.window.Storage.prototype.setItem = nativeSet;
await click('Concluir Pedido');
assert.equal(saved().sales.length, 4, 'Uma nova tentativa não duplica o pedido mantido na sessão');
assert.equal(saved().finance.entries.length, 4, 'Uma nova tentativa não duplica o pagamento inicial');
await act(async () => root.unmount());
Date.now = originalNow;
console.log('PASS pedidos: criação e edição de pedido já sincronizado com cota bloqueada; dados, itens, pagamentos e reservas preservados ao reabrir e sincronizar; abertura offline, envio em andamento e falha real de persistência com nova tentativa.');
process.exit(0);
