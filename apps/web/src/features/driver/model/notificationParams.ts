/**
 * Параметры уведомлений водителю → готовые для подстановки в текст строки.
 *
 * Сервер шлёт в DriverNotificationDTO.params только примитивы (время — мс, вес — кг, коды — строками).
 * Клиент сам форматирует их на языке водителя и по часам завода. Соглашение об именах ключей:
 *   …At / …Start / …End / …Until  (число)  → время «09:45» (если не сегодня — «завтра, 09:45»);
 *   kg, …Kg                        (число)  → «24 850 кг» (kg — показание весов в «weighed»);
 *   …Min, minutes…                 (число)  → «1 ч 10 мин» (stoppedMin, minutesOnSite);
 *   gateId / scaleId|weighbridgeId / materialId / pointId → gate / scale / material / point (название);
 *   previousId (весы, которые перестали работать)           → previousScale (название);
 *   plate                                   → «245 KZA 02»;
 *   reason (код REASON_CODES)               → reasonText (причина простыми словами);
 *   slotStart (+ slotEnd)                   → window «10:30–11:00»; toSlotStart → toWindow; fromSlotStart → fromWindow.
 * null («нет данных») не подставляется: текст с таким параметром не показывается (остаётся заголовок).
 * Остальные значения подставляются как есть. Сами параметры по видам — apps/server/src/services/notification-params.ts.
 */
import { MINUTE, REASON_CODES, type NotificationKind, type Params, type ReasonCode } from '@tz/shared';
import type { TKey, TParams } from '@/lib/i18n';

export interface NotificationFormatDeps {
  /** Время по заводу; для другого дня — с днём («завтра, 09:45»). */
  moment(ms: number): string;
  /** «10:30–11:00» */
  window(startMs: number, endMs: number): string;
  kg(kg: number): string;
  minutes(minutes: number): string;
  plate(plate: string): string;
  gateName(id: string): string;
  scaleName(id: string): string;
  materialName(id: string): string;
  pointName(id: string): string;
  reasonText(code: ReasonCode): string;
  /** Длина окна — если сервер прислал только начало окна. */
  slotMinutes: number;
}

const TIME_KEY = /(At|Start|End|Until)$/;
const KG_KEY = /(^kg|Kg)$/;
const MINUTES_KEY = /(Min$|^minutes)/;

const NAME_KEYS = {
  gateId: { as: 'gate', name: 'gateName' },
  scaleId: { as: 'scale', name: 'scaleName' },
  weighbridgeId: { as: 'scale', name: 'scaleName' },
  materialId: { as: 'material', name: 'materialName' },
  pointId: { as: 'point', name: 'pointName' },
  // Пока previousId приходит только в «scale_changed» — это весы, которые перестали работать.
  previousId: { as: 'previousScale', name: 'scaleName' },
} as const satisfies Record<string, { as: string; name: keyof NotificationFormatDeps }>;

function isNameKey(key: string): key is keyof typeof NAME_KEYS {
  return key in NAME_KEYS;
}

function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === 'string' && (REASON_CODES as readonly string[]).includes(value);
}

function formatNumber(key: string, value: number, deps: NotificationFormatDeps): string | number {
  if (TIME_KEY.test(key)) return deps.moment(value);
  if (KG_KEY.test(key)) return deps.kg(value);
  if (MINUTES_KEY.test(key)) return deps.minutes(value);
  return value;
}

function windowParam(start: unknown, end: unknown, deps: NotificationFormatDeps): string | undefined {
  if (typeof start !== 'number') return undefined;
  const finish = typeof end === 'number' ? end : start + deps.slotMinutes * MINUTE;
  return deps.window(start, finish);
}

type Entry = readonly [key: string, value: string | number | null];

function formatEntry(key: string, value: Params[string], deps: NotificationFormatDeps): Entry | null {
  // null — у сервера нет данных: оставляем «{…}» в шаблоне, и такой текст не покажется.
  if (value === null) return null;
  // Флаги (earlyReport, standby…) нужны логике экрана, а не тексту.
  if (typeof value === 'boolean') return null;
  if (typeof value === 'number') return [key, formatNumber(key, value, deps)];
  if (isNameKey(key)) return [NAME_KEYS[key].as, deps[NAME_KEYS[key].name](value)];
  if (key === 'plate') return ['plate', deps.plate(value)];
  if (key === 'reason') return isReasonCode(value) ? ['reasonText', deps.reasonText(value)] : null;
  return [key, value];
}

export function formatNotificationParams(params: Params, deps: NotificationFormatDeps): TParams {
  const out: Record<string, string | number | null> = {};
  for (const [key, value] of Object.entries(params)) {
    const entry = formatEntry(key, value, deps);
    if (entry) out[entry[0]] = entry[1];
  }
  const windows: ReadonlyArray<readonly [string, string | undefined]> = [
    ['window', windowParam(params.slotStart, params.slotEnd, deps)],
    ['toWindow', windowParam(params.toSlotStart, undefined, deps)],
    ['fromWindow', windowParam(params.fromSlotStart, undefined, deps)],
  ];
  for (const [key, value] of windows) if (value !== undefined) out[key] = value;
  return out;
}

const PLACEHOLDER = /\{\w+\}/;

/** В тексте остались неподставленные «{…}» — сервер не прислал нужный параметр, такой текст показывать нельзя. */
export function hasMissingParams(text: string): boolean {
  return PLACEHOLDER.test(text);
}

/**
 * Ключ текста уведомления. Если смысл меняет флаг, а не подставляемое значение, — свой вариант:
 * «окно сохранено» вместо «новое окно», «режим ожидания» вместо переноса, «вызов истёк»,
 * «груз нетто» после второго взвешивания вместо показания весов.
 */
export function notificationBodyKey(kind: NotificationKind, params: Params): TKey {
  if (kind === 'delay_ack' && params.slotKept === true) return 'notifications.delay_ack.bodyKept';
  if (kind === 'moved_later' && params.toSlotStart === null) return 'notifications.moved_later.bodyStandby';
  if (kind === 'call_reminder' && params.expired === true) return 'notifications.call_reminder.bodyExpired';
  // Второе взвешивание — главное для водителя нетто, а не показание весов с пустой машиной.
  if (kind === 'weighed' && params.step === 'second' && typeof params.netKg === 'number') {
    return 'notifications.weighed.bodyNet';
  }
  if (kind === 'weighed' && params.step === 'control') return 'notifications.weighed.bodyControl';
  // Колесо за краем со стороны выезда — сдать назад; со стороны въезда (по умолчанию) — проехать вперёд.
  if (kind === 'platform_beam' && params.move === 'back') return 'notifications.platform_beam.bodyBack';
  return `notifications.${kind}.body`;
}
