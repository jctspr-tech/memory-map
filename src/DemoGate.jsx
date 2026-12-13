import { useEffect, useRef, useState } from 'react';
import { Orbit } from 'lucide-react';
import { Button } from './components/ui/button.jsx';
import { Input } from './components/ui/input.jsx';
import { Label } from './components/ui/label.jsx';
import { authState, subscribeAuth, initializeAuth, signIn, signOut, cloudError } from './cloud-auth.js';
export function useCloudProfile() {
  const [state, setState] = useState(authState);
  useEffect(() => { const off = subscribeAuth(setState); initializeAuth().then(() => setState(authState())); return off; }, []);
  const user = state.session?.user;
  return { profile: user ? { id: user.id, name: user.user_metadata?.alias ? `Тестовый аккаунт ${user.user_metadata.alias}` : 'Мой аккаунт' } : null,
    generation: state.generation, ready: state.ready, warning: state.warning, signIn, signOut };
}
export default function DemoGate({ onSignIn, warning }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef(null);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!email.trim() || !password) { setError('Введите email и пароль выданного аккаунта.'); field.current?.focus(); return; }
    setBusy(true); setError('');
    try { await onSignIn(email, password); setPassword(''); }
    catch (failure) { setError(cloudError(failure)); }
    finally { setBusy(false); }
  }
  return <main className="login-page"><section className="login-card" aria-labelledby="login-title">
    <span className="login-orbit" aria-hidden="true"><Orbit size={48} /></span>
    <p className="eyebrow">Карта воспоминаний</p><h1 id="login-title">Ваша маленькая вселенная</h1>
    <p className="muted">Места, люди и моменты, к которым хочется вернуться.</p>
    <form onSubmit={submit}><Label htmlFor="login-email">Email</Label><Input ref={field} id="login-email" name="email" type="email" value={email} autoComplete="username" required disabled={busy} onChange={event => { setEmail(event.target.value); setError(''); }} />
      <Label htmlFor="login-password">Пароль</Label><Input id="login-password" name="password" type="password" value={password} autoComplete="current-password" required disabled={busy} onChange={event => { setPassword(event.target.value); setError(''); }} />
      {error && <p className="field-error" role="alert">{error}</p>}
      {warning && <p className="field-hint" role="status">{warning}</p>}
      <Button type="submit" disabled={busy} className="primary full-width">{busy ? 'Входим…' : 'Войти'}</Button>
    </form>
    <p className="field-hint">Вход в выданный тестовый аккаунт. Записи и вложения хранятся в Supabase и доступны только владельцу. Старый локальный дневник сохранен отдельно и автоматически не переносится.</p>
  </section></main>;
}
