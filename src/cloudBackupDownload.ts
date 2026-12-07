import { initializeApp } from 'firebase/app';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, type User } from 'firebase/auth';
import { initializeFirestore, memoryLocalCache, doc, getDocFromServer } from 'firebase/firestore';
import config from '../firebase-applet-config.json';
import { cloudQuotaGuard } from './services/cloudQuotaGuard';
import { readOnlyCloudBackup } from './services/readOnlyCloudBackup';

// Deliberately do not import the normal app or its persistent Firestore cache.
// Existing browser Auth works, but no pending Firestore write queue can resume.
const app = initializeApp(config);
const auth = getAuth(app);
const db = initializeFirestore(app, { localCache: memoryLocalCache(), experimentalAutoDetectLongPolling: true },
  config.firestoreDatabaseId !== '(default)' ? config.firestoreDatabaseId : undefined);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const status = document.getElementById('status')!;
const login = document.getElementById('login') as HTMLButtonElement;
const check = document.getElementById('check') as HTMLButtonElement;
const download = document.getElementById('download') as HTMLButtonElement;
const summary = document.getElementById('summary')!;
let attempted = false;
let active: User | null = null;
let ready: { uid: string; json: string; revision: number } | undefined;

onAuthStateChanged(auth, user => {
  active = user;
  ready = undefined;
  download.hidden = summary.hidden = true;
  const google = !!user?.providerData.some(p => p.providerId === 'google.com');
  login.hidden = !!google;
  check.hidden = !google || attempted;
  if (google && user) status.textContent = 'Conta ativa: ' + (user.email || 'Google') + '. Confira se é a conta antiga antes de buscar.';
  else status.textContent = 'Use a conta Google antiga do app. Nenhuma consulta ao banco foi feita.';
});

login.onclick = async () => {
  login.disabled = true;
  try { await signInWithPopup(auth, provider); }
  catch { status.textContent = 'O login Google não foi concluído. Nenhuma consulta ao banco foi feita.'; }
  finally { login.disabled = false; }
};

check.onclick = async () => {
  if (!active || attempted || !active.providerData.some(p => p.providerId === 'google.com')) return;
  attempted = true;
  const uid = active.uid;
  check.disabled = true;
  status.textContent = 'Buscando o backup atual no Firebase. Não feche esta página.';
  const still = () => auth.currentUser?.uid === uid;
  const task = () => readOnlyCloudBackup(uid, async id => {
    cloudQuotaGuard.reserveRead(uid, 1);
    try {
      const snap = await getDocFromServer(doc(db, 'users', uid, 'workspaces', id));
      return snap.exists() ? { data: snap.data() } : null;
    } catch (error) { cloudQuotaGuard.record(uid, error, 'read'); throw error; }
  }, still);
  try {
    const backup = navigator.locks
      ? await navigator.locks.request('liare-exportar-backup-'+uid, { ifAvailable: true }, lock => {
          if (!lock) throw new Error('Já existe uma consulta de backup em andamento em outra aba.');
          return task();
        })
      : await task();
    if (!still()) return;
    const date = backup?.updatedAt ? new Date(backup.updatedAt) : null;
    if (!backup) { status.textContent = 'O Firebase não retornou um backup atual para esta conta. Nada foi alterado.'; return; }
    const revision = Number(backup.revision) || 0;
    const purchases = Array.isArray(backup.purchases) ? backup.purchases.length : 0;
    ready = { uid, json: JSON.stringify(backup, null, 2), revision };
    status.textContent = 'Backup atual encontrado no Firebase.';
    summary.textContent = (date && !Number.isNaN(date.getTime()) ? 'Atualizado em ' + date.toLocaleString('pt-BR') + '. ' : '') +
      'Revisão ' + revision + ' · ' + backup.sales.filter((x: any) => x && !x.consignmentLocationId).length +
      ' pedido(s), ' + backup.materials.length + ' material(is), ' + backup.products.length + ' produto(s) e ' + purchases +
      ' compra(s). Guarde o arquivo em local privado.';
    summary.hidden = download.hidden = false;
  } catch (error) {
    if (!still()) return;
    const code = (error as {code?: string})?.code || '';
    status.textContent = /resource-exhausted|quota|read-budget/.test(code)
      ? 'O Firebase bloqueou a leitura por cota. A busca parou e não será repetida automaticamente.'
      : error instanceof Error ? error.message : 'Não foi possível validar o backup atual. Nenhum dado foi alterado.';
  }
};
download.onclick = () => {
  if (!ready || auth.currentUser?.uid !== ready.uid) return;
  const url = URL.createObjectURL(new Blob([ready.json], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'backup-liare-nuvem-r' + ready.revision + '-' + new Date().toISOString().slice(0,10) + '.json';
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
