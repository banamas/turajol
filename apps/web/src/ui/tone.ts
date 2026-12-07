/**
 * Тоны статусов. Статус всегда показываем тремя способами сразу: цвет + иконка + слово
 * (дальтонизм, солнце на экране, старые глаза).
 *
 *  neutral — обычное состояние; info — идёт процесс; success — всё хорошо;
 *  warning — внимание; danger — проблема; brand — фирменный янтарный (вызов, акцент).
 */
export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'brand';

/** Мягкая плашка: светлый фон + тёмный текст того же тона (контраст ≥ 7:1). */
export const TONE_SOFT: Readonly<Record<Tone, string>> = {
  neutral: 'bg-neutral-soft text-neutral-ink',
  info: 'bg-primary-soft text-primary-ink',
  success: 'bg-success-soft text-success-ink',
  warning: 'bg-warning-soft text-warning-ink',
  danger: 'bg-danger-soft text-danger-ink',
  brand: 'bg-amber-soft text-amber-ink',
};

/** Сплошная заливка: насыщенный фон + контрастный текст. */
export const TONE_SOLID: Readonly<Record<Tone, string>> = {
  neutral: 'bg-navy-700 text-white',
  info: 'bg-primary text-white',
  success: 'bg-success-strong text-white',
  warning: 'bg-warning text-navy',
  danger: 'bg-danger text-white',
  brand: 'bg-amber text-navy',
};

/** Цвет «точки»/полосы/иконки на нейтральном фоне. */
export const TONE_FILL: Readonly<Record<Tone, string>> = {
  neutral: 'bg-ink-subtle',
  info: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  brand: 'bg-amber',
};

/** Цвет текста тона на обычной поверхности. */
export const TONE_TEXT: Readonly<Record<Tone, string>> = {
  neutral: 'text-ink-muted',
  info: 'text-primary-ink',
  success: 'text-success-ink',
  warning: 'text-warning-ink',
  danger: 'text-danger-ink',
  brand: 'text-amber-ink',
};

export const TONE_BORDER: Readonly<Record<Tone, string>> = {
  neutral: 'border-line-strong',
  info: 'border-primary',
  success: 'border-success',
  warning: 'border-warning',
  danger: 'border-danger',
  brand: 'border-amber',
};
