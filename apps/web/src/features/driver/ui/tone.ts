/**
 * Тоны статусов водителя — одни и те же смыслы на всех экранах (docs/DATA_PRINCIPLES.md, п. 4):
 *   ok — всё в норме (зелёный), process — идёт процесс (синий), waiting — ожидание или план (серый),
 *   attention — внимание (янтарный), error — нужно действие (красный).
 * Цвет никогда не единственный носитель смысла: рядом всегда иконка и слово.
 */
export type StatusTone = 'ok' | 'process' | 'waiting' | 'attention' | 'error';

/** Цвет текста и иконки статуса на обычном фоне. */
export const STATUS_TEXT: Readonly<Record<StatusTone, string>> = {
  ok: 'text-success-ink',
  process: 'text-primary-ink',
  waiting: 'text-neutral-ink',
  attention: 'text-warning-ink',
  error: 'text-danger-ink',
};

/** Мягкий фон под иконкой статуса. */
export const STATUS_SOFT: Readonly<Record<StatusTone, string>> = {
  ok: 'bg-success-soft',
  process: 'bg-primary-soft',
  waiting: 'bg-neutral-soft',
  attention: 'bg-warning-soft',
  error: 'bg-danger-soft',
};
