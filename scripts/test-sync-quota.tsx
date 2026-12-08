import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { DEFAULT_SETTINGS } from '../src/utils/storage';

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Event', 'MouseEvent', 'localStorage']) Object.defineProperty(globalThis, key, { value: (dom.window as any)[key], configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, alert: (message: string) => assert.fail(message), confirm: () => true, requestAnimationFrame: (f: () => void) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout });
dom.window.HTMLElement.prototype.scrollIntoView = () => {}; dom.window.scrollTo = () => {};
const fixture = { materials: [], products: [], productions: [], purchases: [], sales: [], customers: [], paymentMethods: [], suppliers: [], settings: DEFAULT_SETTINGS, todos: [], projects: [], finance: { version: 1, entries: [], bills: [] }, stockMovements: [], revision: 1 };
const scenario = { cloud: fixture, uploads: 0, profiles: 0, quota: true, readQuota: false, reads: 0, subscriptions: 0 };
(globalThis as any).__syncQuota = scenario;
const mocks: Record<string, string> = {
  firebase: `export const auth={},googleProvider={},db={};export const signInWithPopup=async()=>{},firebaseSignOut=async()=>{};
    export const onAuthStateChanged=(_auth,callback)=>{let active=true;queueMicrotask(()=>{if(active)callback({uid:'quota-owner',email:'test@example.com'});});return ()=>{active=false;};};`,
  cloud: `const s=globalThis.__syncQuota;
    export {createWorkspaceSyncBase,mergeWorkspaceData,compactWorkspaceForCloud,CloudSyncConflictError,OrderSyncConflictError} from ${JSON.stringify(resolve('src/services/cloudSync.ts'))};
    export const syncUserProfile=async()=>{s.profiles++;};export const fetchWorkspaceFromCloud=async()=>{s.reads++;if(s.readQuota)throw Object.assign(Error('Free daily read units per project'),{code:'resource-exhausted'});return s.cloud;};
    export const fetchPreviousWorkspaceFromCloud=async()=>null;export const subscribeToWorkspace=()=>{s.subscriptions++;return ()=>{};};
    export const executeFinanceInCloud=async()=>{throw Error('Unexpected financial operation');};
    export const uploadWorkspaceToCloud=async(_uid,data)=>{s.uploads++;if(s.quota)throw Object.assign(Error('Free daily write units per project: quota exceeded'),{code:'resource-exhausted'});s.cloud={...data,revision:s.cloud.revision+1};return s.cloud;};`,
};
const bundle = await build({ entryPoints: ['src/App.tsx'], bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external', plugins: [{ name: 'quota-lifecycle', setup(build) {
  build.onResolve({ filter: /\/lib\/firebase$/ }, () => ({ path: 'firebase', namespace: 'mock' }));
  build.onResolve({ filter: /\/services\/cloudSync$/ }, () => ({ path: 'cloud', namespace: 'mock' }));
  build.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js', resolveDir: process.cwd() }));
} }] });
const nativeSetTimeout = globalThis.setTimeout, nativeClearTimeout = globalThis.clearTimeout, nativeNow = Date.now;
let now = Date.parse('2026-10-22T17:00:00Z');
Date.now = () => now;
const timers = new Map<any, { delay: number; callback: () => any }>();
globalThis.setTimeout = ((callback: any, delay: number, ...args: any[]) => {
  if (delay >= 10000) { const id = {}; timers.set(id, { delay, callback: () => callback(...args) }); return id; }
  return nativeSetTimeout(callback, delay, ...args);
}) as any;
globalThis.clearTimeout = ((id: any) => { if (!timers.delete(id)) nativeClearTimeout(id); }) as any;
const module = { exports: {} as any };
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const App = module.exports.default;
const snapshotKey = 'liare:liare_connected_v1:atelie_workspace_finance_v1', pendingKey = 'liare:liare_connected_v1:atelie_cloud_sync_pending_v1';
localStorage.setItem(snapshotKey, JSON.stringify(fixture));
const { createRoot } = await import('react-dom/client');
let root = createRoot(document.querySelector('#root')!);
async function mount() { await act(async () => root.render(<App />)); }
async function editName(name: string) {
  const before = JSON.parse(localStorage.getItem(snapshotKey)!).settings.atelierName;
  const choose = async (label: string) => {
    const button = [...document.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') === label || b.textContent?.trim() === label));
    assert(button, label); await act(async () => button.click());
  };
  if (!document.querySelector('#atelier-atelierName')) { await choose('Gestão'); await choose('Dados do ateliê'); }
  const input = [...document.querySelectorAll('input')].find(input => input.value === before)!;
  assert(input);
  await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!.call(input, name); input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); });
  await act(async () => input.closest('form')!.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })));
}
async function runTimer(predicate: (delay: number) => boolean) {
  const task = [...timers].find(([, task]) => predicate(task.delay));
  if (!task) return false;
  timers.delete(task[0]); await act(async () => task[1].callback()); return true;
}
await mount();
assert.equal(scenario.profiles, 0, 'Opening the app never writes a profile');
assert.equal(await runTimer(delay => delay === 15000), false, 'Idle opening schedules no upload');
await editName('Primeira alteração'); await editName('Alterações agrupadas');
assert.equal([...timers.values()].filter(task => task.delay === 15000).length, 1);
await runTimer(delay => delay === 15000);
assert.equal(scenario.uploads, 1);
await editName('Pendente após quota');
assert.equal(await runTimer(delay => delay === 15000), false, 'Edits keep the bounded automatic retry interval.');
assert.equal([...timers.values()].filter(task => task.delay === 60000).length,1);
assert.equal(localStorage.getItem(pendingKey),'true');
const oldKey='liare:liare_connected_v1:firestore-quota:quota-owner';
localStorage.setItem(oldKey, JSON.stringify({until:now+27*60*60*1000,scope:'all'}));
await act(async () => root.unmount()); root = createRoot(document.querySelector('#root')!); await mount();
scenario.quota = false;
assert(await runTimer(delay=>delay===15000),'Reopening does not honor an old app-imposed block.');
assert.equal(scenario.uploads,2);
assert.equal(localStorage.getItem(pendingKey),null);
assert.equal(scenario.cloud.settings.atelierName,'Pendente após quota');
assert.equal(scenario.profiles,0);
await act(async () => root.unmount()); root=createRoot(document.querySelector('#root')!);
scenario.quota=true;
await mount();
await editName('Teste de envio manual');
assert(await runTimer(delay=>delay===15000));
const uploadsBeforeManual=scenario.uploads;
assert.equal(localStorage.getItem(pendingKey),'true');
assert([...timers.values()].some(task=>task.delay===60000));
const clickLabel=async(label:string)=>{
  const button=[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')===label||b.textContent?.trim()===label);
  assert(button,label);await act(async()=>button.click());
};
scenario.quota=false;
await clickLabel('Configurações');
await clickLabel('Gerenciar conta e sincronização');
await clickLabel('Enviar agora');
assert.equal(scenario.uploads,uploadsBeforeManual+1,'Envio manual não espera a retentativa automática.');
assert.equal(scenario.cloud.settings.atelierName,'Teste de envio manual');
assert.equal(localStorage.getItem(pendingKey),null);
await act(async () => root.unmount());root=createRoot(document.querySelector('#root')!);
const uploadsBeforeReconnect=scenario.uploads;
scenario.readQuota=true; const before = scenario.reads, subscriptionsBefore=scenario.subscriptions;
await mount();
assert.equal(scenario.reads,before+1);
assert.equal(scenario.subscriptions,subscriptionsBefore,'A recusa inicial não monta listeners duplicados.');
assert.equal(localStorage.getItem(pendingKey),null);
scenario.readQuota=false;
assert(await runTimer(delay=>delay===60000),'Conexão é tentada novamente sem aguardar o dia seguinte.');
assert.equal(scenario.reads,before+2);
assert.equal(scenario.subscriptions,subscriptionsBefore+1);
assert.equal(scenario.uploads,uploadsBeforeReconnect,'Recuperação não sobrescreve dados nem envia um backup inteiro sem mudanças.');
await act(async () => root.unmount());
globalThis.setTimeout = nativeSetTimeout; globalThis.clearTimeout = nativeClearTimeout; Date.now = nativeNow;
console.log('PASS sync lifecycle: idle zero writes, grouped edits, retentativas graduais, sem bloqueio após reabrir e sem escrita ao recuperar conexão sem alterações.');
process.exit(0);
