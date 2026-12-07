import { HOUR, MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { makeVisit, OFFSET_MIN, T0 } from './fixtures';
import { distanceM, shouldSendPing } from './geo';
import { formatForeignPhone, formatKzNational, phoneForSubmit, plateInputState } from './inputMasks';
import { bookingDateKey, bookingDayOf, isNightAt, isWithinGpsWindow } from './schedule';

describe('маска телефона', () => {
  it('группирует 10 цифр после +7 и понимает вставленный целиком номер', () => {
    expect(formatKzNational('7011234567')).toBe('701 123 45 67');
    expect(formatKzNational('+7 (701) 123-45-67')).toBe('701 123 45 67');
    expect(formatKzNational('87011234567')).toBe('701 123 45 67');
  });

  it('номер для сервера — только полный', () => {
    expect(phoneForSubmit('701 123 45 67', false)).toBe('+77011234567');
    expect(phoneForSubmit('701 123', false)).toBeNull();
  });

  it('иностранный номер принимаем (без казахстанской SIM)', () => {
    expect(formatForeignPhone('996 555 123 456')).toBe('+996555123456');
    expect(phoneForSubmit('+996555123456', true)).toBe('+996555123456');
  });
});

describe('ввод госномера', () => {
  it('русские буквы становятся латинскими, номер проверяется на лету', () => {
    expect(plateInputState('347 ктх 02')).toEqual({ value: '347KTX02', status: 'valid', region: '02' });
  });

  it('неполный номер — «пишите дальше», а не ошибка', () => {
    expect(plateInputState('347KT').status).toBe('typing');
  });

  it('ошибка — только когда номер уже не дописать до правильного', () => {
    // «34A…» может стать номером прицепа «34 ADR 02», поэтому это ещё не ошибка.
    expect(plateInputState('34A').status).toBe('typing');
    expect(plateInputState('3A').status).toBe('invalid');
  });

  it('пусто', () => {
    expect(plateInputState('  ').status).toBe('empty');
  });
});

describe('геолокация', () => {
  it('расстояние: 1° широты ≈ 111 км', () => {
    expect(distanceM({ lat: 50, lon: 72.95 }, { lat: 51, lon: 72.95 })).toBeGreaterThan(110_000);
    expect(distanceM({ lat: 50, lon: 72.95 }, { lat: 51, lon: 72.95 })).toBeLessThan(112_000);
  });

  it('точку шлём раз в минуту или раньше, если проехали 300 м (но не чаще 15 с)', () => {
    const start = { lat: 50, lon: 72.95, at: 0 };
    expect(shouldSendPing(null, start)).toBe(true);
    expect(shouldSendPing(start, { ...start, at: 30_000 })).toBe(false);
    expect(shouldSendPing(start, { ...start, at: 60_000 })).toBe(true);
    expect(shouldSendPing(start, { lat: 50.004, lon: 72.95, at: 20_000 })).toBe(true);
    expect(shouldSendPing(start, { lat: 50.004, lon: 72.95, at: 10_000 })).toBe(false);
  });

  it('окно сбора: за 3 ч до окна и до выезда с завода', () => {
    const booked = makeVisit({ slotStart: T0 + 4 * HOUR });
    expect(isWithinGpsWindow(booked, T0)).toBe(false);
    expect(isWithinGpsWindow(booked, T0 + HOUR + MINUTE)).toBe(true);
    expect(isWithinGpsWindow(makeVisit({ status: 'weigh_out' }), T0)).toBe(true);
    expect(isWithinGpsWindow(makeVisit({ status: 'completed' }), T0)).toBe(false);
  });
});

describe('время завода', () => {
  it('ночь — с 19:00 до 07:00 по заводу', () => {
    expect(isNightAt(T0, OFFSET_MIN)).toBe(false);
    expect(isNightAt(T0 - 1.5 * HOUR, OFFSET_MIN)).toBe(true);
    expect(isNightAt(T0 + 11 * HOUR, OFFSET_MIN)).toBe(true);
  });

  it('«сегодня / завтра» — по календарю завода', () => {
    expect(bookingDateKey('today', T0, OFFSET_MIN)).toBe('2026-11-29');
    expect(bookingDateKey('tomorrow', T0, OFFSET_MIN)).toBe('2026-11-30');
    expect(bookingDayOf(T0 + 20 * HOUR, T0, OFFSET_MIN)).toBe('tomorrow');
    expect(bookingDayOf(T0 + 3 * 24 * HOUR, T0, OFFSET_MIN)).toBeNull();
  });
});
