/**
 * Оболочка и потоки водителя: «пластина» госномера, дни записи чипами, файл календаря и тема
 * (светлая всегда; старое «Авто» читается как светлая).
 */
import type { DriverNotificationDTO, Lang, NotificationKind, VisitStatus } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { translate, type TFunction } from '@/lib/i18n';
import { makeNotification, T0 } from '../model/fixtures';
import { DriverPrefsSchema } from '../storage/prefs';
import { ACTION_TTL_MS, countNeedingAction, needsAction, type LiveVisits } from './attention';
import { bookingDayOptions, dayChipDate, dayChipTitle, dayOptionAt, resolveBookingDay } from './bookingDays';
import { buildCalendarFile } from './calendarFile';
import { splitPlateInput } from './plateInput';
import { readPresenterFlag } from './presenter';
import { tabMove } from './tabHistory';

const tFor =
  (lang: Lang): TFunction =>
  (key, params) =>
    translate(lang, key, params);

const OFFSET_MIN = 5 * 60;
/** Среда, 25 ноября 2026, 12:00 по заводу (UTC+5). */
const NOON = Date.UTC(2026, 10, 25, 7, 0);

describe('splitPlateInput — номер на «пластине»', () => {
  it('основная часть и код региона в своём окошке, по мере набора', () => {
    expect(splitPlateInput('')).toMatchObject({ main: '', region: '', regionStarted: false, hasRegion: true });
    expect(splitPlateInput('245')).toMatchObject({ main: '245', region: '' });
    expect(splitPlateInput('245KZ')).toMatchObject({ main: '245 KZ', region: '', regionStarted: false });
    expect(splitPlateInput('245KZA0')).toMatchObject({ main: '245 KZA', region: '0', regionStarted: true });
    expect(splitPlateInput('245KZA02')).toMatchObject({ main: '245 KZA', region: '02' });
    expect(splitPlateInput('23ADR02')).toMatchObject({ main: '23 ADR', region: '02' });
  });

  it('иностранные номера — с регионом, старые 1993 г. — без окошка региона', () => {
    expect(splitPlateInput('P005502')).toMatchObject({ main: 'P 0055', region: '02', hasRegion: true });
    expect(splitPlateInput('A643KCG')).toMatchObject({ main: 'A 643 KCG', region: '', hasRegion: false });
  });
});

describe('дни записи', () => {
  it('три дня чипами: сегодня, завтра, послезавтра — по часам завода', () => {
    const days = bookingDayOptions(NOON, OFFSET_MIN);
    expect(days.map((day) => day.key)).toEqual(['2026-11-25', '2026-11-26', '2026-11-27']);
    expect(days.map((day) => dayChipTitle(day, tFor('ru'), OFFSET_MIN))).toEqual(['Сегодня', 'Завтра', 'Пт']);
    expect(dayChipDate(days[2]!.at, tFor('ru'), OFFSET_MIN)).toBe('27 ноября');
    expect(dayChipDate(days[2]!.at, tFor('kk'), OFFSET_MIN)).toBe('27 қараша');
    expect(dayChipDate(days[2]!.at, tFor('en'), OFFSET_MIN)).toBe('November 27');
  });

  it('день из адреса: today / tomorrow / дата из ближайших трёх, иначе сегодня', () => {
    expect(resolveBookingDay(null, NOON, OFFSET_MIN).key).toBe('2026-11-25');
    expect(resolveBookingDay('tomorrow', NOON, OFFSET_MIN).key).toBe('2026-11-26');
    expect(resolveBookingDay('2026-11-27', NOON, OFFSET_MIN).offset).toBe(2);
    expect(resolveBookingDay('2026-12-31', NOON, OFFSET_MIN).key).toBe('2026-11-25');
  });

  it('вчерашний рейс — отрицательный сдвиг (группа «Вчера» в «Записях»)', () => {
    expect(dayOptionAt(NOON - 20 * 3_600_000, NOON, OFFSET_MIN).offset).toBe(-1);
    expect(dayOptionAt(NOON + 9 * 3_600_000, NOON, OFFSET_MIN).offset).toBe(0);
  });
});

describe('файл календаря', () => {
  it('событие окна с напоминанием о выезде и экранированием текста', () => {
    const ics = buildCalendarFile({
      uid: 'vis_1@tura-zhol',
      start: Date.UTC(2026, 10, 26, 4, 0),
      end: Date.UTC(2026, 10, 26, 4, 30),
      title: 'Рейс ТЖ-0142 — Цементный завод',
      location: 'Завод, КПП №1',
      description: 'Строка; вторая',
      alarmMinutesBefore: 45,
      now: Date.UTC(2026, 10, 25, 7, 0),
    });
    expect(ics).toContain('DTSTART:20261126T040000Z');
    expect(ics).toContain('DTEND:20261126T043000Z');
    expect(ics).toContain('LOCATION:Завод\\, КПП №1');
    expect(ics).toContain('DESCRIPTION:Строка\\; вторая');
    expect(ics).toContain('TRIGGER:-PT45M');
    expect(ics.split('\r\n')[0]).toBe('BEGIN:VCALENDAR');
  });
});

describe('тема водителя', () => {
  it('по умолчанию светлая; старое «Авто» (ночью тёмная) читается как светлая; тёмная — только выбором', () => {
    expect(DriverPrefsSchema.parse({}).theme).toBe('light');
    expect(DriverPrefsSchema.parse({ theme: 'auto' }).theme).toBe('light');
    expect(DriverPrefsSchema.parse({ theme: 'dark' }).theme).toBe('dark');
  });
});

describe('число на вкладке — только то, что ждёт действия', () => {
  const live: LiveVisits = new Map([['v1', 'en_route']]);
  const at = (status: VisitStatus): LiveVisits => new Map([['v1', status]]);
  const note = (kind: NotificationKind, extra: Partial<DriverNotificationDTO> = {}) =>
    makeNotification({ kind, visitId: 'v1', at: T0, read: false, ...extra });

  it('ход рейса (взвешен, проехал КПП, записан, завершён) в число не входит', () => {
    const steps = (['weighed', 'gate_passed', 'booked', 'completed', 'leave_now', 'offer_expired'] as const).map((kind) =>
      note(kind),
    );
    expect(countNeedingAction(steps, T0, live)).toBe(0);
  });

  it('вызов, перенос, задержка, «подтвердите» — пока не прочитаны, рейс идёт и срок не вышел', () => {
    expect(needsAction(note('called'), T0, live)).toBe(true);
    expect(needsAction(note('called', { read: true }), T0, live)).toBe(false);
    expect(needsAction(note('called', { visitId: 'v-old' }), T0, live)).toBe(false);
    expect(needsAction(note('hold'), T0 + ACTION_TTL_MS + 1, live)).toBe(false);
    // Рейсы ещё не загрузились — не прячем.
    expect(needsAction(note('confirm_request', { visitId: 'v-old' }), T0, null)).toBe(true);
  });

  it('«заехать раньше» — до своего срока', () => {
    const offer = note('offer_earlier', { params: { expiresAt: T0 + 60_000 } });
    expect(needsAction(offer, T0, live)).toBe(true);
    expect(needsAction(offer, T0 + 60_000, live)).toBe(false);
  });

  it('«заехать раньше» — только пока машина до КПП и её не вызвали: потом ответить уже нельзя', () => {
    const offer = note('offer_earlier', { params: { expiresAt: T0 + 30 * 60_000 } });
    for (const status of ['booked', 'en_route', 'arrived'] as const) expect(needsAction(offer, T0, at(status))).toBe(true);
    for (const status of ['called', 'at_gate', 'weigh_in', 'processing', 'weigh_out'] as const) {
      expect(needsAction(offer, T0, at(status))).toBe(false);
    }
    // Рейсы ещё не загружены — судим по сроку.
    expect(needsAction(offer, T0, null)).toBe(true);
  });

  it('«машина стоит — всё в порядке?» — только в пути', () => {
    const check = note('stop_check');
    expect(needsAction(check, T0, at('en_route'))).toBe(true);
    expect(needsAction(check, T0, at('arrived'))).toBe(false);
  });
});

describe('режим ведущего показа', () => {
  it('?demo=1 включает, ?demo=0 выключает, иначе — как запомнено во вкладке', () => {
    expect(readPresenterFlag('?demo=1', null)).toBe(true);
    expect(readPresenterFlag('?demo=0', '1')).toBe(false);
    expect(readPresenterFlag('', '1')).toBe(true);
    expect(readPresenterFlag('?source=pwa', null)).toBe(false);
  });
});

describe('история нижнего меню', () => {
  it('с «Рейса» — новый шаг; между разделами — замена; на «Рейс» — назад, если он под разделом', () => {
    expect(tabMove('/driver', '/driver/records', false)).toBe('push');
    expect(tabMove('/driver/', '/driver/profile', false)).toBe('push');
    expect(tabMove('/driver/records', '/driver/profile', true)).toBe('replace');
    expect(tabMove('/driver/profile', '/driver', true)).toBe('back');
    expect(tabMove('/driver/profile', '/driver', false)).toBe('replace');
    expect(tabMove('/driver/records', '/driver/records', true)).toBe('none');
  });
});
