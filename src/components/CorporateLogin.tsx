import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from '../lib/firebase';

export function CorporateLogin({ ownerUid, children, prepare }: { ownerUid: string; children: ReactNode; prepare: (uid: string) => Promise<void> }) {
  const [ready, setReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let version = 0;
    const unsubscribe = onAuthStateChanged(auth, async user => {
      const request = ++version;
      setReady(false);
      if (user && user.uid === ownerUid && user.providerData.some(provider => provider.providerId === 'password')) {
        try {
          await prepare(user.uid);
          if (request === version) setReady(true);
        } catch {
          if (request === version) setMessage('Não foi possível preparar o espaço da empresa neste aparelho.');
        }
      } else if (user) {
        setMessage('Entre com a conta corporativa autorizada.');
        await signOut(auth).catch(() => {});
      }
      if (request === version) setChecking(false);
    }, () => {
      setChecking(false);
      setMessage('Não foi possível verificar o acesso agora.');
    });
    return () => { version++; unsubscribe(); };
  }, [ownerUid, prepare]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch {
      setMessage('Não foi possível entrar. Confira o e-mail e a senha ou redefina a senha.');
    } finally {
      setPassword('');
      setBusy(false);
    }
  }

  async function reset() {
    if (!email.trim()) return setMessage('Informe seu e-mail para redefinir a senha.');
    setBusy(true);
    setMessage('');
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setMessage('Se a conta estiver cadastrada, você vai receber um e-mail para definir a senha.');
    } catch {
      setMessage('Não foi possível enviar a solicitação. Confira o endereço e tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  if (ready) return <>{children}</>;
  if (checking) return <main className="min-h-screen grid place-items-center" aria-busy="true">Verificando acesso à LIARE…</main>;

  return (
    <main className="min-h-screen grid place-items-center bg-stone-50 p-5">
      <form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-2xl border border-stone-200 bg-white p-6">
        <h1 className="text-2xl font-bold text-stone-900">LIARE · Acesso da empresa</h1>
        <label className="block text-sm font-medium">E-mail
          <input type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} className="mt-1 block w-full rounded-lg border border-stone-300 p-3 text-base" />
        </label>
        <label className="block text-sm font-medium">Senha
          <input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="mt-1 block w-full rounded-lg border border-stone-300 p-3 text-base" />
        </label>
        <button type="submit" disabled={busy} className="min-h-11 w-full rounded-lg bg-stone-900 px-4 font-semibold text-white disabled:opacity-50">Entrar com e-mail e senha</button>
        <button type="button" disabled={busy} onClick={reset} className="min-h-11 px-2 text-sm font-semibold underline disabled:opacity-50">Esqueci minha senha</button>
        {message && <p role="status" className="text-sm text-stone-700">{message}</p>}
      </form>
    </main>
  );
}
