/**
 * События реального времени (Server-Sent Events, GET /api/events?token=…).
 * Формат кадра: `event: <type>\ndata: <JSON data>\n\n`.
 *
 * Клиентам персонала уходят все события, кроме `notification`.
 * Водителю — только `clock`, `visit` по его визитам, `notification` для него и `reset`.
 */
import type {
  AiDecisionDTO,
  AlertDTO,
  ClockDTO,
  DriverNotificationDTO,
  GateStateDTO,
  PlateReadDTO,
  ScaleStateDTO,
  SmsDTO,
  VisitDTO,
} from './dto';

export interface ServerEventMap {
  /** Раз в секунду реального времени. */
  clock: ClockDTO;
  /** Визит создан или изменён (полный DTO). */
  visit: VisitDTO;
  alert: AlertDTO;
  ai_decision: AiDecisionDTO;
  plate_read: PlateReadDTO;
  gate: GateStateDTO;
  /** Живой вес, не чаще 4 раз в секунду на весы. */
  scale: ScaleStateDTO;
  stock: { materialId: string; stockT: number };
  sms: SmsDTO;
  notification: DriverNotificationDTO;
  /** Настройки изменились — перезапросить bootstrap. */
  settings: { changedAt: number };
  /** Демо сброшено — клиентам перезагрузить все данные. */
  reset: { at: number };
}

export type ServerEventType = keyof ServerEventMap;
export type ServerEvent = { [K in ServerEventType]: { type: K; data: ServerEventMap[K] } }[ServerEventType];

export const SERVER_EVENT_TYPES = [
  'clock',
  'visit',
  'alert',
  'ai_decision',
  'plate_read',
  'gate',
  'scale',
  'stock',
  'sms',
  'notification',
  'settings',
  'reset',
] as const satisfies readonly ServerEventType[];
