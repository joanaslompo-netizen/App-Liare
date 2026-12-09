import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import React, { act, StrictMode } from 'react';
import { DEFAULT_SETTINGS } from '../src/utils/storage';

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
for (const key of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'Event', 'MouseEvent', 'localStorage']) {
  Object.defineProperty(globalThis, key, { value: (dom.window as any)[key], configurable: true });
}
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, alert: () => {}, confirm: () => true, requestAnimationFrame: (f: () => void) => setTimeout(f, 0), cancelAnimationFrame: clearTimeout });
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
dom.window.scrollTo = () => {};
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
const deferred = () => {
  let resolve!: (value: any) => void;
  const promise = new Promise<any>(done => { resolve = done; });
  return { promise, resolve };
};
const scenario = { profile: deferred(), cloud: deferred(), reads: 0, baseBuilds: 0, writes: [] as any[], user: null as any, subscriptions: new Set<any>(), auth: new Set<any>() };
(globalThis as any).__cloudStartup = scenario;
const mocks: Record<string, string> = {
  firebase: `
    export const auth={},googleProvider={}; export const signInWithEmailAndPassword=async()=>{}, sendPasswordResetEmail=async()=>{}, signOut=async()=>{};
    export const signInWithPopup=async()=>{},firebaseSignOut=async()=>{};
    export const onAuthStateChanged=(_auth,callback)=>{
      const s=globalThis.__cloudStartup;s.auth.add(callback);
      queueMicrotask(()=>{if(s.auth.has(callback))callback(s.user);});
      return ()=>s.auth.delete(callback);
    };`,
  cloud: `
    const s=globalThis.__cloudStartup;
    export const syncUserProfile=()=>s.profile.promise;
    export const fetchWorkspaceFromCloud=()=>{s.reads++;return s.cloud.promise;};
    export const optimizeWorkspaceRecords=async()=>{throw Error("Unexpected maintenance");};
    export const fetchPreviousWorkspaceFromCloud=async()=>null;
    export const subscribeToWorkspace=(_uid,onData)=>{s.subscriptions.add(onData);return ()=>s.subscriptions.delete(onData);};
    export const uploadWorkspaceToCloud=async(uid,data)=>{s.writes.push({uid,data:structuredClone(data)});return {...data,revision:1};};
    export const executeFinanceInCloud=async()=>{throw Error('Unexpected finance write');};
    export const createWorkspaceSyncBase=()=>{s.baseBuilds++;return {schema:1,entities:{},settings:'',paymentMethods:''};};
    export const compactWorkspaceForCloud=data=>data;
    export const mergeWorkspaceData=(_base,local)=>local;
    export class CloudSyncConflictError extends Error {} export class OrderSyncConflictError extends Error {}`,
};
const bundle = await build({
  stdin: {contents: 'export {default as App} from "./src/App"; export {CorporateLogin} from "./src/components/CorporateLogin"; export {initializeWorkspaceStorage} from "./src/utils/workspaceStorage"; export {WORKSPACE_ID} from "./src/config/workspace";', resolveDir: process.cwd()}, bundle: true, write: false, format: 'cjs', platform: 'node', packages: 'external',
  plugins: [{ name: 'slow-cloud', setup(build) {
    build.onResolve({ filter: /\/lib\/firebase$/ }, () => ({ path: 'firebase', namespace: 'mock' }));
    build.onResolve({ filter: /\/services\/cloudSync$/ }, () => ({ path: 'cloud', namespace: 'mock' }));
    build.onResolve({ filter: /^firebase\/auth$/ }, () => ({ path: 'firebase', namespace: 'mock' }));
    build.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js' }));
  } }],
});
const module = { exports: {} as any };
new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
const {App, CorporateLogin, initializeWorkspaceStorage, WORKSPACE_ID} = module.exports;
const fixture = { materials: [], products: [], productions: [], purchases: [], sales: [], customers: [], paymentMethods: [], suppliers: [], settings: DEFAULT_SETTINGS, todos: [], projects: [], finance: { version: 1, entries: [], bills: [] }, stockMovements: [] };
const checkpoint = 'atelie_workspace_finance_v1';
const pending = 'atelie_cloud_sync_pending_v1';
const companyUid = 'fake-company';
const personal = {...fixture, settings:{...DEFAULT_SETTINGS,atelierName:'Pessoal Não Publicar'}, materials:[{id:'do-not-copy'}]};
const key = (name: string) => 'liare:' + WORKSPACE_ID + ':' + name;
dom.window.localStorage.setItem(key(checkpoint), JSON.stringify(personal));
dom.window.localStorage.setItem(key(pending), 'true');
const user = (uid: string, providerId: string) => ({uid,displayName:'Teste',email:'example@example.invalid',providerData:[{providerId}]});
const { createRoot } = await import('react-dom/client');
let root = createRoot(document.querySelector('#root')!);

const wrapper = <StrictMode><CorporateLogin ownerUid={companyUid} prepare={initializeWorkspaceStorage}><App companyLogin companyOwnerUid={companyUid} /></CorporateLogin></StrictMode>;
await act(async () => root.render(wrapper));
assert(document.body.textContent?.includes('Entrar com e-mail e senha'));
assert.equal(scenario.reads, 0);
const publishAuth = async (value: any) => act(async () => {
  scenario.user = value;
  for (const cb of [...scenario.auth]) cb(value);
});
await publishAuth(user('another-user','password'));
await publishAuth(user(companyUid,'google.com'));
assert.equal(scenario.reads, 0);
await publishAuth(user(companyUid,'password'));
assert.equal(scenario.reads, 1);
await act(async () => scenario.cloud.resolve(null));
assert.equal(scenario.writes.length, 1);
assert.equal(scenario.writes[0].uid, companyUid);
const uploaded = scenario.writes[0].data;
for (const collection of ['materials','sales','purchases','products','customers','productions','stockMovements']) assert.deepEqual(uploaded[collection], []);
assert(!JSON.stringify(uploaded).includes('Pessoal Não Publicar'));
assert.equal(dom.window.localStorage.getItem(key(checkpoint)), JSON.stringify(personal));
assert.equal(dom.window.localStorage.getItem(key(pending)), 'true');
await publishAuth(null);
assert(document.body.textContent?.includes('Entrar com e-mail e senha'));
assert.equal(scenario.subscriptions.size, 0);
await act(async () => root.unmount());
console.log('PASS perfil novo: não monta sem autorização, não vaza dados locais no primeiro envio e mantém backup e fila do perfil Google.');
process.exit(0);
