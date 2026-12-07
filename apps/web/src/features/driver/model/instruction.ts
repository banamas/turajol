/**
 * «Что делать сейчас» — главный вопрос водителя. Статус визита (язык системы) переводится
 * в одно понятное указание (язык водителя): «Выезжайте в 06:40», «Ждите на стоянке», «Въезжайте».
 *
 * Здесь нет бизнес-правил: всё решает сервер, а мы только выбираем, как показать его решение.
 */
import { MINUTE, type VisitDTO } from '@tz/shared';

export const INSTRUCTION_KINDS = [
  'leave_later', // записан, выезжать ещё рано
  'leave_now', // записан, пора выезжать
  'reslot', // окна сейчас нет (после поломки или «не знаю») — система подбирает новое
  'breakdown', // водитель сообщил о поломке
  'drive', // в пути
  'wait', // на стоянке, ждёт вызова
  'standby', // приехал позже окна — обслуживается в просветы (правило F3)
  'go_gate', // вызван на КПП
  'to_scale', // проехал КПП — на весы
  'weigh', // стоит на весах
  'to_scale_out', // разгрузка (погрузка) окончена — на второе взвешивание
  'exit', // взвешен второй раз — можно выезжать
  'unload', // разгрузка
  'load', // погрузка
  'hold', // проверка
  'done', // рейс завершён
  'cancelled', // отменён или неявка
] as const;
export type InstructionKind = (typeof INSTRUCTION_KINDS)[number];

/** Машина ещё не доехала, и окно за ней — можно предупредить об опоздании или выбрать другое окно. */
const WINDOW_HELD: ReadonlySet<InstructionKind> = new Set(['leave_later', 'leave_now', 'drive']);
/** Машина ещё не доехала — можно сообщить о поломке (даже если окно сейчас подбирается). */
const BREAKDOWN_ALLOWED: ReadonlySet<InstructionKind> = new Set([
  'leave_later',
  'leave_now',
  'drive',
  'reslot',
]);
/**
 * Машина ещё не у завода и едет (или скоро поедет) — нужен маршрут до КПП в навигаторе.
 * При поломке не предлагаем: сначала «Починился — еду», а там маршрут снова под рукой.
 */
const ROUTE_TO_GATE: ReadonlySet<InstructionKind> = new Set(['leave_later', 'leave_now', 'drive', 'reslot']);

/**
 * Время в пути неизвестно (поставщик «Не знаю / другое», маршрута нет) — «Пора выезжать» говорим
 * только в последние полтора часа перед окном, а раньше — «Выезжайте заранее». Иначе водитель,
 * записанный на завтра, сразу видит «Пора ехать» и нажимает «Я выехал» за много часов до окна.
 */
export const UNKNOWN_ROUTE_LEAD_MS = 90 * MINUTE;

export function instructionKind(visit: VisitDTO, now: number, leaveAt: number | null): InstructionKind {
  switch (visit.status) {
    case 'booked':
    case 'en_route':
      if (visit.breakdownAt !== null) return 'breakdown';
      if (visit.slotStart === null) return 'reslot';
      if (visit.status === 'en_route') return 'drive';
      return now < (leaveAt ?? visit.slotStart - UNKNOWN_ROUTE_LEAD_MS) ? 'leave_later' : 'leave_now';
    case 'arrived':
      return visit.standby ? 'standby' : 'wait';
    case 'called':
      return 'go_gate';
    case 'at_gate':
      return 'to_scale';
    case 'weigh_in':
      // Первый вес записан, а машина ещё на платформе (сервер переведёт в «разгрузку», когда она
      // съедет): водителю уже пора ехать к месту разгрузки, а не «стоять на весах».
      if (visit.times.weigh1At === null) return 'weigh';
      return visit.direction === 'inbound' ? 'unload' : 'load';
    case 'weigh_out':
      // Второй вес уже записан — машина ждёт только выезда (рейс закроет камера или таймер сервера).
      return visit.times.weigh2At === null ? 'weigh' : 'exit';
    case 'processing':
      // Место разгрузки отметило «готово» и назначило весовую — водителю пора на второе взвешивание.
      if (visit.weighbridgeId !== null) return 'to_scale_out';
      return visit.direction === 'inbound' ? 'unload' : 'load';
    case 'hold':
      return 'hold';
    case 'completed':
      return 'done';
    case 'cancelled':
    case 'no_show':
      return 'cancelled';
  }
}

export function canReportDelay(kind: InstructionKind): boolean {
  return WINDOW_HELD.has(kind);
}

export function canChooseOtherWindow(kind: InstructionKind): boolean {
  return WINDOW_HELD.has(kind);
}

export function canReportBreakdown(kind: InstructionKind): boolean {
  return BREAKDOWN_ALLOWED.has(kind);
}

export function canRouteToGate(kind: InstructionKind): boolean {
  return ROUTE_TO_GATE.has(kind);
}

/** Шаг, до которого округляется «выезд в …», — как у сервера (domain/params.ts: leaveAtRoundMin). */
export const LEAVE_AT_ROUND_MS = 5 * MINUTE;

/** «Выезд в 08:35», а не «в 08:37»: время выезда — вниз до шага округления, как у сервера. */
export function roundLeaveAt(ms: number): number {
  return Math.floor(ms / LEAVE_AT_ROUND_MS) * LEAVE_AT_ROUND_MS;
}

/**
 * Запасная оценка, когда выезжать (нет ни ответа сервера, ни запомненного времени): начало окна минус
 * типичное время в пути по маршруту, округлённое вниз так же, как SlotDTO.leaveAt. null — маршрут неизвестен.
 */
export function estimateLeaveAt(slotStart: number | null, typicalMinutes: number | null): number | null {
  if (slotStart === null || typicalMinutes === null) return null;
  return roundLeaveAt(slotStart - typicalMinutes * MINUTE);
}
