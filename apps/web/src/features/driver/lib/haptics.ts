/**
 * Тактильный отклик на важных действиях (запись, вход, ошибка ввода) — как в нативных приложениях.
 * На iPhone вибрации из браузера нет — тогда просто ничего не происходит.
 */
const PATTERN = {
  /** Касание: выбор окна, переключатель. */
  tap: [8],
  /** Готово: записались, код принят. */
  success: [12, 60, 18],
  /** Ошибка: неверный код, окно заняли. */
  error: [30, 50, 30, 50, 30],
} as const;

export type HapticKind = keyof typeof PATTERN;

export function haptic(kind: HapticKind): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate([...PATTERN[kind]]);
  } catch {
    // Вибрация запрещена политикой страницы — не важно.
  }
}
