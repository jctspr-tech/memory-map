// Native Supabase Auth REST. Only the public project configuration belongs here.
const config = import.meta.env || {};
export const CLOUD_URL = config.VITE_SUPABASE_URL || '';
export const PUBLIC_KEY = config.VITE_SUPABASE_ANON_KEY || '';
const KEY = `memory-map-cloud-session-v1:${CLOUD_URL}`;
const listeners = new Set();
let session = null;
let generation = 0;
let refreshing;
let initialized;
let ready = false;
let warning = '';
let persisted = false;
export const authState = () => ({ session, generation, ready, warning });
export const subscribeAuth = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const notify = () => listeners.forEach(fn => fn(authState()));
const failure = (code) => Object.assign(new Error(code), { code });
function stored() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }
function apply(next, persist = true) {
  if (next?.user?.id !== session?.user?.id || !next) generation++;
  session = next;
  if (!persist) persisted = !!next;
  if (persist) {
    try { if (next) localStorage.setItem(KEY, JSON.stringify(next)); else localStorage.removeItem(KEY); persisted = !!next; warning = ''; }
    catch { warning = 'Браузер не сохранил сессию. После обновления потребуется войти снова.'; }
  }
  notify();
}
export function validConfig() {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(CLOUD_URL) || !PUBLIC_KEY || PUBLIC_KEY.startsWith('sb_secret_')) throw failure('CONFIG');
  if (PUBLIC_KEY.split('.').length === 3) {
    try { if (JSON.parse(atob(PUBLIC_KEY.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role !== 'anon') throw 0; }
    catch { throw failure('CONFIG'); }
  }
}
async function authRequest(path, body, token) {
  validConfig();
  let response;
  try { response = await fetch(CLOUD_URL + '/auth/v1/' + path, { method: body === undefined ? 'GET' : 'POST',
    headers: { apikey: PUBLIC_KEY, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(20000), cache: 'no-store' }); }
  catch { throw failure('NETWORK'); }
  const value = await response.json().catch(() => ({}));
  if (!response.ok) throw failure(response.status === 400 || response.status === 401 || response.status === 403 ? 'AUTH' : 'NETWORK');
  return value;
}
const lock = (fn) => globalThis.navigator?.locks ? navigator.locks.request(KEY, fn) : fn();
export function rejectAccessToken(owner, epoch) {
  assertOwner(owner, epoch);
  session = { ...session, expires_at: 0 };
}
export async function accessToken(owner, epoch) {
  assertOwner(owner, epoch);
  if (session.expires_at * 1000 <= Date.now() + 60000) {
    if (!refreshing) refreshing = lock(async () => {
      assertOwner(owner, epoch);
      const saved = stored();
      if (saved && saved.user.id === owner && saved.refresh_token !== session.refresh_token) apply(saved, false);
      if (session.expires_at * 1000 > Date.now() + 60000) return;
      try {
        const next = await authRequest('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
        assertOwner(owner, epoch);
        if (next.user?.id !== owner) throw failure('AUTH');
        apply({ ...next, expires_at: Math.floor(Date.now() / 1000) + next.expires_in });
      } catch (error) { if (error.code === 'AUTH' && generation === epoch) apply(null); throw error; }
    }).finally(() => { refreshing = null; });
    await refreshing;
  }
  assertOwner(owner, epoch);
  return session.access_token;
}
export function assertOwner(owner, epoch) {
  // Check shared persisted ownership as well as storage events, which may arrive
  // after a fast async response in another tab. Never resurrect a logged-out user.
  const saved = stored();
  if (persisted && (!saved || saved.user?.id !== owner)) apply(saved?.user?.id ? saved : null, false);
  if (!session || session.user.id !== owner || generation !== epoch) throw failure('SESSION_CHANGED');
}
export function initializeAuth() {
  if (!initialized) initialized = (async () => {
    const saved = stored();
    if (saved?.access_token && saved?.refresh_token && saved?.user?.id) apply(saved, false);
    // Admission and token validity are also checked by every diary RPC.
    if (session) { try { await accessToken(session.user.id, generation); } catch { /* Offline UI offers retry; no local diary fallback. */ } }
    ready = true; notify();
  })();
  return initialized;
}
export async function signIn(email, password) {
  return lock(async () => {
    const started = generation;
    const next = await authRequest('token?grant_type=password', { email: email.trim(), password });
    if (!next.user?.email_confirmed_at || next.user.is_anonymous) throw failure('AUTH');
    // An Auth user without application admission never opens a diary.
    const r = await fetch(CLOUD_URL + '/rest/v1/rpc/mmp_recover', { method: 'POST', headers: {
      apikey: PUBLIC_KEY, Authorization: `Bearer ${next.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_operation_id: null }), signal: AbortSignal.timeout(20000), redirect: 'error' });
    if (!r.ok) throw failure(r.status === 401 || r.status === 403 || r.status === 400 ? 'NOT_ALLOWED' : 'NETWORK');
    if (generation !== started) throw failure('SESSION_CHANGED');
    apply({ ...next, expires_at: Math.floor(Date.now() / 1000) + next.expires_in });
  });
}
export async function signOut() {
  const previous = session;
  // Immediately detach UI and invalidate every outstanding operation.
  apply(null);
  if (previous) {
    try { await authRequest('logout?scope=local', {}, previous.access_token); }
    catch { warning = 'Вы вышли на этом устройстве. Серверный отзыв сессии не подтвержден сетью.'; notify(); }
  }
}
if (globalThis.window) {
  window.addEventListener('storage', event => { if (event.key === KEY || event.key === null) apply(stored(), false); });
  const refresh = () => { if (session) accessToken(session.user.id, generation).catch(() => {}); };
  window.addEventListener('focus', refresh);
  setInterval(refresh, 30000);
}
export function cloudError(error) {
  const code = error?.code || error?.message;
  const messages = {
    CONFIG: 'Не настроено подключение Supabase. Нужны URL и публичный ключ в .env.local.',
    AUTH: 'Email или пароль неверны либо сессия истекла. Войдите снова.',
    NOT_ALLOWED: 'Этот аккаунт не допущен к тестовому дневнику.',
    SESSION_CHANGED: 'Сессия изменилась. Действие остановлено; войдите в нужный аккаунт.',
    NETWORK: 'Нет ответа сервера. Проверьте соединение и повторите. Результат сохранения сначала будет проверен.',
    MMP_QUOTA: 'Недостаточно квоты для полного резерва новых файлов. Незавершенная очистка тоже занимает место. Черновик сохранен в форме.',
    MMP_REVISION_CONFLICT: 'Посещение уже изменено в другой вкладке. Черновик остался в форме. Отмените ввод и откройте актуальную запись для сравнения.',
    MMP_FUTURE_MINUTE: 'Дата и время не могут быть позже текущей минуты по Москве. Исправьте значение в форме.',
    MMP_ACCOUNT_NOT_ALLOWED: 'Этот аккаунт не допущен к тестовому дневнику.',
    MMP_OPERATION_PENDING: 'Есть незавершенное сохранение. Проверьте его результат или отмените ввод.',
    MMP_UPLOAD_OUTCOME_UNKNOWN: 'Результат загрузки неизвестен. Файл повторно не отправляется. Повторите проверку или отмените ввод; резерв может остаться занятым.',
    CANCELLED_RETRY: 'Незавершенная попытка отменена. Черновик остался. Повторите сохранение для новой операции; прежний неизвестный резерв может остаться занятым.',
    MMP_FILE_BYTES: 'Файл превышает допустимый размер. Уберите его из формы.',
    MMP_FILE_COUNT: 'Допускается до 10 фото и 2 видео.',
    MMP_PERSON_EXISTS: 'Такое имя уже есть. Выберите человека из списка.',
  };
  return messages[code] || 'Сервер отклонил действие. Данные в форме сохранены. Проверьте поля и повторите проверку; неизвестная загрузка не повторяется.';
}
