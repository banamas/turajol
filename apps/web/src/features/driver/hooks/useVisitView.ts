/**
 * Всё, что нужно экрану «Мой рейс» поверх самого визита: указание «что делать», время выезда,
 * окно с днём, КПП, место разгрузки — уже в словах водителя.
 */
import { localDateKey, MINUTE, type DriverNotificationDTO, type PointKind, type ScaleStateDTO, type VisitDTO } from '@tz/shared';
import { useCallback, useEffect } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow, useScaleReading } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { estimateLeaveAt, instructionKind, type InstructionKind } from '../model/instruction';
import { departuresActions, useRememberedDeparture } from '../storage/departures';
import { useSlots } from './useBooking';

export interface VisitView {
  kind: InstructionKind;
  /** Время завода на момент отрисовки. */
  now: number;
  leaveAt: number | null;
  slotEnd: number | null;
}

/** Типичное время в пути от поставщика до завода, мин (по маршруту из справочника). */
function useRouteMinutes(supplierId: string | null): number | null {
  const { supplier, routes } = useBootstrap();
  const routeId = supplierId === null ? null : (supplier(supplierId)?.routeId ?? null);
  return routes.find((route) => route.id === routeId)?.typicalMinutes ?? null;
}

/**
 * Когда выезжать — одно время на карточке окна, в билете, на карте рейса и в календаре:
 *  1. запомненное для этого окна рейса (storage/departures) — то, что водитель видел при записи;
 *  2. иначе — что сервер называет для окна сейчас (P80 времени в пути с учётом водителя), и его запоминаем:
 *     сервер считает от обстановки на дороге в момент запроса, и через минуту время могло бы сдвинуться;
 *  3. без связи и без памяти — грубая оценка по типичному времени маршрута с тем же округлением.
 */
export function useLeaveAt(visit: VisitDTO): number | null {
  const { settings } = useBootstrap();
  const routeMinutes = useRouteMinutes(visit.supplierId);
  const remembered = useRememberedDeparture(visit.id, visit.slotStart);
  const date = visit.slotStart === null ? '' : localDateKey(visit.slotStart, settings.utcOffsetMin);
  const slots = useSlots(
    { date, materialId: visit.materialId, supplierId: visit.supplierId, position: null },
    { enabled: remembered === null && visit.status === 'booked' && visit.slotStart !== null, live: false },
  );
  const fromServer = slots.data?.slots.find((slot) => slot.start === visit.slotStart)?.leaveAt ?? null;
  useEffect(() => {
    if (remembered === null && fromServer !== null && visit.slotStart !== null) {
      departuresActions.remember(visit.id, visit.slotStart, fromServer);
    }
  }, [remembered, fromServer, visit.id, visit.slotStart]);
  return remembered ?? fromServer ?? estimateLeaveAt(visit.slotStart, routeMinutes);
}

/** Обновление раз в 15 с реального времени: при ускорении ×10 этого хватает, чтобы «через N мин» не отставало. */
const VIEW_TICK_MS = 15_000;

/** Меньше этого на платформе — пусто (пустые весы «гуляют» на десятки кг). */
export const ON_PLATFORM_KG = 500;

/**
 * Показания весов, на которых сейчас стоит своя машина, пока вес этого заезда не записан; иначе null.
 * Сервер шлёт водителю только те весы, где стоит его машина (api/sse.ts).
 */
export function useOwnScaleReading(visit: VisitDTO): ScaleStateDTO | null {
  const reading = useScaleReading(visit.weighbridgeId ?? '');
  if (!reading || reading.visitId !== visit.id || reading.kg < ON_PLATFORM_KG) return null;
  const recorded = reading.step === 'second' ? visit.times.weigh2At !== null : visit.times.weigh1At !== null;
  return recorded ? null : reading;
}

export function useVisitView(visit: VisitDTO): VisitView {
  const now = usePlantNow(VIEW_TICK_MS);
  const { settings } = useBootstrap();
  const leaveAt = useLeaveAt(visit);
  const onScale = useOwnScaleReading(visit) !== null;
  const slotEnd =
    visit.slotEnd ?? (visit.slotStart === null ? null : visit.slotStart + settings.slotMinutes * MINUTE);
  const kind = instructionKind(visit, now, leaveAt);
  // Сервер меняет статус, только когда вес записан; машина уже на платформе — «Стойте на весах», а не «Проезжайте».
  const onPlatform = onScale && (kind === 'to_scale' || kind === 'to_scale_out');
  return { kind: onPlatform ? 'weigh' : kind, now, leaveAt, slotEnd };
}

/** «08:00–08:30» сегодня или «завтра, 08:00–08:30». */
export function useWindowLabel(): (start: number, end: number, now: number) => string {
  const t = useT();
  const f = useFormat();
  return useCallback(
    (start, end, now) => {
      const window = f.window(start, end);
      const day = f.dayLabel(start, now);
      return day === f.dayLabel(now, now) ? window : t('driver.common.windowOn', { day, window });
    },
    [t, f],
  );
}

/** КПП, куда вызвали: из уведомления о вызове, иначе — первый КПП завода. */
export function useCalledGateId(
  visit: VisitDTO,
  notifications: readonly DriverNotificationDTO[],
): string | null {
  const { gates } = useBootstrap();
  const called = notifications
    .filter((n) => n.visitId === visit.id && (n.kind === 'called' || n.kind === 'call_reminder'))
    .sort((a, b) => b.at - a.at)[0];
  const gateId = called?.params.gateId;
  return typeof gateId === 'string' ? gateId : (gates[0]?.id ?? null);
}

/**
 * Когда истекает вызов на КПП — как его держит сервер: срок из уведомления «called» (живому водителю
 * на ускоренных часах демо сервер даёт больше настройки). Нет уведомления — по настройке.
 */
export function useCallDeadline(visit: VisitDTO, notifications: readonly DriverNotificationDTO[]): number | null {
  const { settings } = useBootstrap();
  const calledAt = visit.times.calledAt;
  if (calledAt === null) return null;
  let expiresAt: number | null = null;
  let latestAt = -Infinity;
  for (const n of notifications) {
    // Уведомление этого же вызова (повторный вызов — новое уведомление и новый calledAt).
    if (n.visitId !== visit.id || n.kind !== 'called' || n.at < calledAt - MINUTE || n.at <= latestAt) continue;
    const value = n.params.expiresAt;
    if (typeof value === 'number' && value > calledAt) {
      expiresAt = value;
      latestAt = n.at;
    }
  }
  return expiresAt ?? calledAt + settings.callExpiryMin * MINUTE;
}

export function useGateName(visit: VisitDTO, notifications: readonly DriverNotificationDTO[]): string {
  const { gateName } = useBootstrap();
  const gateId = useCalledGateId(visit, notifications);
  return gateId === null ? '' : gateName(gateId);
}

/** Места разгрузки и погрузки; остальные точки (весы, выезд) сервер ставит в визит по ходу рейса. */
const PROCESSING_POINT_KINDS: ReadonlySet<PointKind> = new Set(['unload', 'load']);

/**
 * Где разгружаться/грузиться: точка визита, если это место разгрузки/погрузки, иначе — точка материала
 * по справочнику. Сервер меняет pointId по ходу рейса (весы, выезд), и заголовок «Разгрузка: Весовая №2»
 * на мгновение перехода сбивал бы водителя.
 */
export function usePointName(visit: VisitDTO): string {
  const { material, point, pointName } = useBootstrap();
  const own = visit.pointId === null ? undefined : point(visit.pointId);
  const pointId =
    own && PROCESSING_POINT_KINDS.has(own.kind)
      ? own.id
      : (material(visit.materialId)?.pointId ?? visit.pointId);
  return pointId === null ? '' : pointName(pointId);
}
