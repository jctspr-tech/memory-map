import { useRef, useState } from 'react';
import { Orbit } from 'lucide-react';
import { Button } from './components/ui/button.jsx';
import { Input } from './components/ui/input.jsx';
import { Label } from './components/ui/label.jsx';
const KEY = 'memory-map-demo-profile';
export function useDemoProfile() {
  const [profile, setProfile] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem(KEY)); return typeof saved?.name === 'string' && saved.name.trim().length >= 2 ? { name: saved.name.slice(0, 40) } : null; } catch { return null; }
  });
  const [warning, setWarning] = useState('');
  function signIn(name) {
    const next = { name: name.trim() };
    try { localStorage.setItem(KEY, JSON.stringify(next)); setWarning(''); }
    catch { setWarning('Браузер не сохранил демо-вход. После обновления страницы потребуется войти снова.'); }
    setProfile(next);
  }
  function signOut() {
    try { localStorage.removeItem(KEY); } catch { /* Current UI still signs out; no security guarantee is made. */ }
    setProfile(null);
  }
  return { profile, warning, signIn, signOut };
}
export default function DemoGate({ onSignIn }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const field = useRef(null);
  function submit(event) {
    event.preventDefault();
    if (name.trim().length < 2) { setError('Введите имя от 2 до 40 символов.'); field.current?.focus(); return; }
    onSignIn(name);
  }
  return <main className="login-page"><section className="login-card" aria-labelledby="login-title">
    <span className="login-orbit" aria-hidden="true"><Orbit size={48} /></span>
    <p className="eyebrow">Карта воспоминаний</p><h1 id="login-title">Ваша маленькая вселенная</h1>
    <p className="muted">Места, люди и моменты, к которым хочется вернуться.</p>
    <form onSubmit={submit} noValidate><Label htmlFor="demo-name">Имя профиля</Label><Input ref={field} id="demo-name" name="demoName" value={name} maxLength={40} autoComplete="nickname" placeholder="Как вас называть?" onChange={(event) => { setName(event.target.value); setError(''); }} aria-invalid={!!error} aria-describedby={`demo-explanation${error ? ' demo-name-error' : ''}`} />
      {error && <p className="field-error" id="demo-name-error" role="alert">{error}</p>}
      <Button type="submit" className="primary full-width">Войти в демо</Button>
    </form>
    <p className="field-hint" id="demo-explanation">Это демонстрационный вход без проверки личности. Один локальный дневник хранится в этом браузере. Имя не создает отдельный аккаунт, пароль не нужен.</p>
  </section></main>;
}
