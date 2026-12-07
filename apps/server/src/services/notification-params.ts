/**
 * Параметры уведомлений водителю по видам. Это контракт с клиентом: приложение водителя
 * строит текст по DriverNotificationDTO.kind и этим параметрам (i18n), SMS строит сервер
 * (notification-texts.ts). Время — мс Unix, вес — кг; null — «нет данных».
 */
import type { NotificationKind, Params, PlatformBeam, ReasonCode, WeightVerdict } from '@tz/shared';

/** extends Record<…, Params>: компилятор проверяет, что описан каждый вид и параметры — только примитивы. */
export interface NotificationParamsMap extends Record<NotificationKind, Params> {
  booked: { number: string; slotStart: number; slotEnd: number; passCode: string };
  /** Напоминание за 12 ч и за 30 мин до окна. */
  reminder: { slotStart: number; slotEnd: number; minutesLeft: number };
  /** За 2 ч: подтвердите «Еду», чтобы сохранить место. */
  confirm_request: { slotStart: number; slotEnd: number };
  leave_now: { slotStart: number; leaveAt: number };
  /** toSlotStart = null — свободных окон нет, водитель в режиме ожидания. */
  moved_later: {
    decisionId: string;
    fromSlotStart: number | null;
    toSlotStart: number | null;
    reason: ReasonCode;
    etaAt: number | null;
    pLate: number | null;
    earlyReport: boolean;
  };
  offer_earlier: { decisionId: string; fromSlotStart: number | null; toSlotStart: number; expiresAt: number };
  offer_expired: { decisionId: string; toSlotStart: number | null };
  called: { gateId: string; expiresAt: number; reason: ReasonCode };
  call_reminder: { calledAt: number | null; expired: boolean };
  /** Диспетчер отозвал вызов: машина снова ждёт на стоянке на своём месте в очереди. */
  call_cancelled: Record<string, never>;
  gate_passed: { plate: string; gateId: string; weighbridgeId: string | null };
  weighed: {
    step: 'first' | 'second' | 'control';
    kg: number;
    scaleId: string;
    at: number;
    grossKg: number | null;
    tareKg: number | null;
    netKg: number | null;
    declaredKg: number | null;
    diffKg: number | null;
    diffPct: number | null;
    verdict: WeightVerdict | null;
    overloadKg: number;
    manual: boolean;
  };
  completed: { minutesOnSite: number; baselineMin: number; netKg: number | null };
  cancelled: { early: boolean; byDriver: boolean };
  no_show: { slotStart: number | null };
  breakdown_ack: { priorityUntil: number };
  /** slotKept — окно осталось за водителем; pending — перенос ждёт утверждения диспетчера. */
  delay_ack: { minutes: number; slotStart: number | null; slotKept: boolean; pending: boolean };
  hold: { reason: string };
  stop_check: { stoppedMin: number };
  reweigh_scheduled: { weighbridgeId: string | null };
  /**
   * Машина стоит на весах не целиком: перекрыт луч beam. move — что сделать водителю: луч въезда
   * (задние колёса на краю) — проехать вперёд, луч выезда (передние за краем) — сдать назад.
   */
  platform_beam: { scaleId: string; beam: PlatformBeam; move: 'forward' | 'back' };
  /** Весы previousId не работают (reason) — езжайте на weighbridgeId. */
  scale_changed: { weighbridgeId: string; previousId: string; reason: 'offline' };
}

export type NotificationParams<K extends NotificationKind> = NotificationParamsMap[K];
