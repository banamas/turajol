import { HOUR, MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { makeVisit, T0 } from './fixtures';
import {
  canChooseOtherWindow,
  canReportBreakdown,
  canReportDelay,
  canRouteToGate,
  estimateLeaveAt,
  instructionKind,
  UNKNOWN_ROUTE_LEAD_MS,
} from './instruction';

describe('instructionKind', () => {
  const leaveAt = T0 + HOUR;

  it('записан: до времени выезда — «выезжайте в …», после — «пора выезжать»', () => {
    const visit = makeVisit();
    expect(instructionKind(visit, T0, leaveAt)).toBe('leave_later');
    expect(instructionKind(visit, leaveAt, leaveAt)).toBe('leave_now');
  });

  it('маршрут неизвестен — «выезжайте заранее», а «пора выезжать» только перед самым окном', () => {
    const visit = makeVisit({ slotStart: T0 + 20 * HOUR, slotEnd: T0 + 20.5 * HOUR });
    expect(instructionKind(visit, T0, null)).toBe('leave_later');
    const soon = (visit.slotStart ?? 0) - UNKNOWN_ROUTE_LEAD_MS;
    expect(instructionKind(visit, soon - MINUTE, null)).toBe('leave_later');
    expect(instructionKind(visit, soon, null)).toBe('leave_now');
  });

  it('поломка важнее статуса, окно без времени — «подбираем окно»', () => {
    expect(instructionKind(makeVisit({ status: 'en_route', breakdownAt: T0 }), T0, leaveAt)).toBe(
      'breakdown',
    );
    expect(instructionKind(makeVisit({ slotStart: null, slotEnd: null }), T0, null)).toBe('reslot');
  });

  it('на стоянке: обычное ожидание и режим ожидания после опоздания (F3)', () => {
    expect(instructionKind(makeVisit({ status: 'arrived' }), T0, null)).toBe('wait');
    expect(instructionKind(makeVisit({ status: 'arrived', standby: true }), T0, null)).toBe('standby');
  });

  it('на заводе: КПП → весы → разгрузка или погрузка по направлению', () => {
    expect(instructionKind(makeVisit({ status: 'called' }), T0, null)).toBe('go_gate');
    expect(instructionKind(makeVisit({ status: 'at_gate' }), T0, null)).toBe('to_scale');
    expect(instructionKind(makeVisit({ status: 'weigh_in' }), T0, null)).toBe('weigh');
    // Первый вес записан, машина ещё на платформе — уже «езжайте на разгрузку».
    const firstWeighed = makeVisit({ status: 'weigh_in', times: { ...makeVisit().times, weigh1At: T0 } });
    expect(instructionKind(firstWeighed, T0, null)).toBe('unload');
    expect(instructionKind(makeVisit({ status: 'weigh_out' }), T0, null)).toBe('weigh');
    const weighed = makeVisit({ status: 'weigh_out', times: { ...makeVisit().times, weigh2At: T0 } });
    expect(instructionKind(weighed, T0, null)).toBe('exit');
    expect(instructionKind(makeVisit({ status: 'processing' }), T0, null)).toBe('unload');
    // Разгрузка окончена — весовая назначена: на второе взвешивание.
    expect(instructionKind(makeVisit({ status: 'processing', weighbridgeId: 'wb1' }), T0, null)).toBe('to_scale_out');
    expect(instructionKind(makeVisit({ status: 'processing', direction: 'outbound' }), T0, null)).toBe(
      'load',
    );
  });

  it('закрытые рейсы', () => {
    expect(instructionKind(makeVisit({ status: 'completed' }), T0, null)).toBe('done');
    expect(instructionKind(makeVisit({ status: 'no_show' }), T0, null)).toBe('cancelled');
  });
});

describe('что можно сообщить', () => {
  it('выбрать другое окно — пока окно за водителем и он не доехал', () => {
    expect(canChooseOtherWindow('leave_later')).toBe(true);
    expect(canChooseOtherWindow('drive')).toBe(true);
    expect(canChooseOtherWindow('reslot')).toBe(false);
    expect(canChooseOtherWindow('wait')).toBe(false);
  });

  it('об опоздании — только пока окно за водителем и он не доехал', () => {
    expect(canReportDelay('drive')).toBe(true);
    expect(canReportDelay('reslot')).toBe(false);
    expect(canReportDelay('wait')).toBe(false);
  });

  it('о поломке — в пути, даже если окно подбирается', () => {
    expect(canReportBreakdown('reslot')).toBe(true);
    expect(canReportBreakdown('go_gate')).toBe(false);
  });

  it('маршрут до КПП — пока машина не у завода и не сломалась', () => {
    for (const kind of ['leave_later', 'leave_now', 'drive', 'reslot'] as const) expect(canRouteToGate(kind)).toBe(true);
    // На стоянке и дальше дорогу показывает план въезда, при поломке ехать некуда.
    for (const kind of ['breakdown', 'wait', 'standby', 'go_gate', 'done', 'cancelled'] as const) {
      expect(canRouteToGate(kind)).toBe(false);
    }
  });
});

describe('estimateLeaveAt', () => {
  it('начало окна минус типичное время в пути', () => {
    expect(estimateLeaveAt(T0, 45)).toBe(T0 - 45 * MINUTE);
  });

  it('округляет вниз до 5 мин — как «выезд в …» на карточке окна (SlotDTO.leaveAt)', () => {
    // 09:00 − 13 мин = 08:47 → «08:45».
    expect(estimateLeaveAt(T0, 13)).toBe(T0 - 15 * MINUTE);
  });

  it('нет окна или маршрута — нет и времени выезда', () => {
    expect(estimateLeaveAt(null, 45)).toBeNull();
    expect(estimateLeaveAt(T0, null)).toBeNull();
  });
});
