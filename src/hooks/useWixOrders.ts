import { useCallback, useEffect, useRef, useState } from 'react';
import { auth, onAuthStateChanged } from '../lib/firebase';
import { clearWixOrderSnapshot, parseWixOrderSnapshot, readWixOrderSnapshot, writeWixOrderSnapshot, type WixOrderSnapshot } from '../utils/wixOrderSnapshot';

const messages: Record<string, string> = {
  sign_in_required: 'Entre na conta da empresa para consultar os pedidos.',
  not_allowed: 'Esta conta não pode consultar os pedidos.',
  not_configured: 'A conexão com a Wix ainda não foi habilitada.',
  wix_permission: 'A credencial não tem acesso de leitura aos pedidos na Wix.',
  offline: 'Sem internet. Sincronize quando a conexão voltar.',
};

function deviceStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function useWixOrders(enabled: boolean, ownerUid?: string) {
  const [snapshot, setSnapshot] = useState<WixOrderSnapshot | null>(null);
  const [cached, setCached] = useState(false);
  const [busy, setBusy] = useState(enabled);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const owner = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled || active.current) return;
    const user = auth.currentUser;
    if (!user || owner.current !== user.uid) {
      setError(messages.sign_in_required); setBusy(false); return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError('');
    try {
      if (!navigator.onLine) throw Error('offline');
      const token = await user.getIdToken();
      if (controller.signal.aborted) return;
      const response = await fetch('/api/wix-orders', {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) throw Error(data?.error || 'temporary');
      const result = parseWixOrderSnapshot(data);
      if (!result) throw Error('temporary');
      if (controller.signal.aborted || owner.current !== user.uid) return;
      const storage = deviceStorage();
      if (storage) writeWixOrderSnapshot(storage, user.uid, result);
      setSnapshot(result); setCached(false);
    } catch (e) {
      if (controller.signal.aborted || owner.current !== user.uid) return;
      const code = e instanceof Error ? e.message : '';
      if (code === 'not_allowed') {
        const storage = deviceStorage();
        if (storage) clearWixOrderSnapshot(storage, user.uid);
        setSnapshot(null); setCached(false);
      }
      setError(messages[code] || 'Não consegui consultar a Wix agora. Tente novamente.');
    } finally {
      if (active.current === controller) {
        active.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let initial = true;
    const unsubscribe = onAuthStateChanged(auth, user => {
      const uid = user?.uid && ownerUid && user.uid === ownerUid ? user.uid : null;
      const previous = owner.current;
      if (!initial && previous === uid) return;
      initial = false;
      active.current?.abort();
      active.current = null;
      const storage = deviceStorage();
      if (storage && previous && previous !== uid) clearWixOrderSnapshot(storage, previous);
      owner.current = uid;
      const saved = storage && uid ? readWixOrderSnapshot(storage, uid) : null;
      setSnapshot(saved); setCached(!!saved);
      if (uid) void refresh();
      else { setBusy(false); setError(user ? messages.not_allowed : messages.sign_in_required); }
    });
    return () => { unsubscribe(); active.current?.abort(); active.current = null; owner.current = null; };
  }, [enabled, ownerUid, refresh]);

  return { orders: snapshot?.orders ?? EMPTY, checked: snapshot?.checkedAt ?? '', busy, error, cached, refresh };
}

const EMPTY: WixOrderSnapshot['orders'] = [];
export type WixOrdersSource = ReturnType<typeof useWixOrders>;
