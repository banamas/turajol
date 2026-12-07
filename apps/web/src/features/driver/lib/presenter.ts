/**
 * Режим ведущего показа: приложение водителя открыто с ?demo=1 (запоминается до закрытия вкладки)
 * или внутри экрана жюри /split (iframe). Только тогда видны кнопки для показа — «Виртуальный GPS»
 * и «Показать режим вождения». Водитель (и член жюри, открывший приложение по QR) их не видит:
 * виртуальный GPS в демо включён и без них.
 */
const SESSION_KEY = 'tz.driver.presenter';

function insideFrame(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    // Доступ к родительскому окну запрещён — значит, мы точно во фрейме.
    return true;
  }
}

/** ?demo=1 включает режим ведущего, ?demo=0 — выключает. */
export function readPresenterFlag(search: string, stored: string | null): boolean {
  const flag = new URLSearchParams(search).get('demo');
  if (flag === '1') return true;
  if (flag === '0') return false;
  return stored === '1';
}

let cached: boolean | null = null;

/** Режим ведущего. Флаг из адреса читается при первом вызове (index.tsx зовёт его при загрузке). */
export function isPresenterMode(): boolean {
  if (cached !== null) return cached;
  if (typeof window === 'undefined') return false;
  if (insideFrame()) return (cached = true);
  try {
    const on = readPresenterFlag(window.location.search, window.sessionStorage.getItem(SESSION_KEY));
    if (on) window.sessionStorage.setItem(SESSION_KEY, '1');
    else window.sessionStorage.removeItem(SESSION_KEY);
    cached = on;
  } catch {
    cached = false;
  }
  return cached;
}
