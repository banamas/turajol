/**
 * «Почему так?» — строка причины под главным указанием. Ожидание без объяснения тянется дольше
 * (Майстер), поэтому любое изменение показываем двумя частями простыми словами:
 *   что случилось («Окно перенесли — было 09:00–09:30») + что это значит для водителя («Место за вами»).
 *
 * Здесь только выбор: какое объяснение уместно сейчас и с какими данными. Слова — в i18n (driver.why.*).
 * Источники по убыванию точности: последнее уведомление-объяснение по этому рейсу (там сервер указал
 * причину и время), затем признаки самого визита (поломка, ожидание свободного окна, приоритет, перенос).
 * Устаревшее объяснение не показываем: если окно с тех пор сменилось, оно уже ничего не объясняет.
 */
import {
  REASON_CODES,
  type DriverNotificationDTO,
  type NotificationKind,
  type ReasonCode,
  type VisitDTO,
  type VisitStatus,
} from '@tz/shared';

export type ReasonLine =
  /** Окно перенесли позже (ИИ или диспетчер); toSlotStart = null — свободных окон нет, примут в просвет. */
  | {
      kind: 'moved_later';
      fromSlotStart: number | null;
      toSlotStart: number | null;
      reason: ReasonCode | null;
    }
  /** Окно стало раньше (водитель согласился на освободившееся). */
  | { kind: 'moved_earlier'; fromSlotStart: number }
  /** Окно изменилось, а кем и почему — неизвестно (нет уведомления). */
  | { kind: 'changed'; fromSlotStart: number }
  /** «Опаздываю»: окно пока за водителем; pending — перенос ждёт диспетчера. */
  | { kind: 'delay_kept'; minutes: number | null; pending: boolean }
  /** «Опаздываю»: подобрали новое окно. */
  | { kind: 'delay_moved'; minutes: number | null }
  | { kind: 'breakdown'; priorityUntil: number | null }
  | { kind: 'breakdown_resolved' }
  | { kind: 'offer_expired' }
  | { kind: 'call_expired' }
  | { kind: 'standby' }
  | { kind: 'priority'; reason: 'material_urgent' | 'silo_full' }
  | { kind: 'hold'; reason: HoldReason | null; text: string | null };

/** Коды причин проверки, которые ставит сервер; остальное — текст сотрудника как есть. */
export const HOLD_REASONS = ['weight_discrepancy', 'weight_inconsistent', 'reweigh_request'] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];

const BEFORE_ARRIVAL: ReadonlySet<VisitStatus> = new Set(['booked', 'en_route']);
const AT_PARKING: ReadonlySet<VisitStatus> = new Set(['arrived', 'called']);

function isHoldReason(value: string): value is HoldReason {
  return (HOLD_REASONS as readonly string[]).includes(value);
}

function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === 'string' && (REASON_CODES as readonly string[]).includes(value);
}

const num = (value: unknown): number | null => (typeof value === 'number' ? value : null);

function latest(
  visit: VisitDTO,
  notifications: readonly DriverNotificationDTO[],
  kinds: readonly NotificationKind[],
): DriverNotificationDTO | null {
  let found: DriverNotificationDTO | null = null;
  for (const n of notifications) {
    if (n.visitId !== visit.id || !kinds.includes(n.kind)) continue;
    if (found === null || n.at > found.at) found = n;
  }
  return found;
}

/**
 * Предложение истекло, но окно с тех пор сменилось (согласился на следующее предложение, перенесли):
 * строка «Предложение истекло» уже ничего не объясняет. Окно «до предложения» — из самого предложения
 * (тот же decisionId), без него — исходное окно записи.
 */
function offerExpiredStale(
  visit: VisitDTO,
  n: DriverNotificationDTO,
  notifications: readonly DriverNotificationDTO[],
): boolean {
  if (visit.slotStart === num(n.params.toSlotStart)) return true;
  const offer = notifications.find(
    (o) => o.visitId === visit.id && o.kind === 'offer_earlier' && o.params.decisionId === n.params.decisionId,
  );
  const before = offer ? num(offer.params.fromSlotStart) : visit.originalSlotStart;
  return before !== null && before !== visit.slotStart;
}

/** Объяснение из уведомления — пока окно визита то же, о котором оно говорит. */
function fromWindowNotification(
  visit: VisitDTO,
  n: DriverNotificationDTO,
  notifications: readonly DriverNotificationDTO[],
): ReasonLine | null {
  const p = n.params;
  switch (n.kind) {
    case 'moved_later': {
      const to = num(p.toSlotStart);
      if (to !== visit.slotStart) return null;
      return {
        kind: 'moved_later',
        fromSlotStart: num(p.fromSlotStart),
        toSlotStart: to,
        reason: isReasonCode(p.reason) ? p.reason : null,
      };
    }
    case 'delay_ack': {
      if (num(p.slotStart) !== visit.slotStart) return null;
      const minutes = num(p.minutes);
      return p.slotKept === true
        ? { kind: 'delay_kept', minutes, pending: p.pending === true }
        : { kind: 'delay_moved', minutes };
    }
    case 'offer_expired':
      return offerExpiredStale(visit, n, notifications) ? null : { kind: 'offer_expired' };
    default:
      return null;
  }
}

function fromVisitWindow(visit: VisitDTO): ReasonLine | null {
  if (visit.priorityReasons.includes('breakdown')) return { kind: 'breakdown_resolved' };
  const { originalSlotStart: from, slotStart: to } = visit;
  if (from === null || to === null || from === to) return null;
  return to < from
    ? { kind: 'moved_earlier', fromSlotStart: from }
    : { kind: 'changed', fromSlotStart: from };
}

function priorityLine(visit: VisitDTO): ReasonLine | null {
  if (visit.priorityReasons.includes('material_urgent'))
    return { kind: 'priority', reason: 'material_urgent' };
  if (visit.priorityReasons.includes('silo_full')) return { kind: 'priority', reason: 'silo_full' };
  return null;
}

export function pickReasonLine(
  visit: VisitDTO,
  notifications: readonly DriverNotificationDTO[],
): ReasonLine | null {
  if (visit.status === 'hold') {
    const raw = visit.holdReason;
    if (raw === null) return { kind: 'hold', reason: null, text: null };
    return isHoldReason(raw)
      ? { kind: 'hold', reason: raw, text: null }
      : { kind: 'hold', reason: null, text: raw };
  }

  if (visit.breakdownAt !== null && BEFORE_ARRIVAL.has(visit.status)) {
    const ack = latest(visit, notifications, ['breakdown_ack']);
    return { kind: 'breakdown', priorityUntil: ack === null ? null : num(ack.params.priorityUntil) };
  }

  if (BEFORE_ARRIVAL.has(visit.status)) {
    // Новое предложение «раньше» перекрывает истёкшее: своё объяснение у него — окно стало раньше.
    const n = latest(visit, notifications, ['moved_later', 'delay_ack', 'offer_expired', 'offer_earlier']);
    const explained = n === null ? null : fromWindowNotification(visit, n, notifications);
    if (explained !== null) return explained;
    if (visit.standby) return { kind: 'standby' };
    return priorityLine(visit) ?? fromVisitWindow(visit);
  }

  if (AT_PARKING.has(visit.status)) {
    // Вызов истёк — машина снова на стоянке: объясняем, почему вызов пропал.
    const reminder = latest(visit, notifications, ['call_reminder']);
    if (visit.status === 'arrived' && reminder !== null && reminder.params.expired === true) {
      return { kind: 'call_expired' };
    }
    if (visit.standby) return { kind: 'standby' };
    return priorityLine(visit);
  }
  return null;
}
