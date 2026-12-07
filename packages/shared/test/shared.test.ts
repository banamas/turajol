import { describe, expect, it } from 'vitest';
import {
  bestPlateMatch,
  correctPlateOcr,
  formatPhone,
  formatPlate,
  isValidPlate,
  levenshtein,
  localDateKey,
  maskPhone,
  normalizePhone,
  normalizePlate,
  parseLocalDate,
  plateRegion,
  startOfLocalDay,
  formatHm,
  ScaleStateDTO,
  SNAPSHOT_ROLES,
  snapshotPath,
  snapshotReadId,
  snapshotSrc,
} from '../src';

const KZ = 300; // UTC+5

describe('госномера', () => {
  it('нормализует кириллицу, пробелы и регистр', () => {
    expect(normalizePlate('245 кза 02')).toBe('245KZA02');
    expect(normalizePlate('245-KZA-02')).toBe('245KZA02');
  });

  it('узнаёт форматы 2012 г., прицепы, старые и иностранные номера', () => {
    expect(formatPlate('245KZA02')).toBe('245 KZA 02');
    expect(formatPlate('123AB09')).toBe('123 AB 09');
    expect(formatPlate('23ADR02')).toBe('23 ADR 02');
    expect(formatPlate('A643KCG')).toBe('A 643 KCG');
    expect(isValidPlate('P005502')).toBe(true);
  });

  it('отклоняет несуществующий код региона', () => {
    expect(isValidPlate('245KZA21')).toBe(false);
    expect(isValidPlate('245KZA00')).toBe(false);
    expect(plateRegion('245KZA18')).toBe('18');
  });

  it('исправляет ошибки OCR по позициям цифр и букв', () => {
    expect(correctPlateOcr('245KZAO2').plate).toBe('245KZA02');
    expect(correctPlateOcr('Z45KZA02').plate).toBe('245KZA02');
    expect(correctPlateOcr('245K2A02').plate).toBe('245KZA02');
    expect(correctPlateOcr('245KZA02').fixes).toBe(0);
  });

  it('находит ближайший ожидаемый номер и отказывается при неоднозначности', () => {
    const expected = ['245KZA02', '512ABD05'];
    expect(bestPlateMatch('245KZA03', expected, (p) => p)?.plate).toBe('245KZA02');
    expect(bestPlateMatch('999XXX09', expected, (p) => p)).toBeNull();
    expect(bestPlateMatch('100AA01', ['100AB01', '100AC01'], (p) => p)).toBeNull();
    expect(levenshtein('kitten', 'sitting')).toBe(3);
  });
});

describe('телефоны', () => {
  it('нормализует казахстанские номера в любом виде', () => {
    expect(normalizePhone('8 (701) 123-45-67')).toBe('+77011234567');
    expect(normalizePhone('+7 701 123 45 67')).toBe('+77011234567');
    expect(normalizePhone('7011234567')).toBe('+77011234567');
  });

  it('принимает иностранные номера в формате E.164', () => {
    expect(normalizePhone('+996 555 123 456')).toBe('+996555123456');
    expect(normalizePhone('12345')).toBeNull();
  });

  it('форматирует и маскирует', () => {
    expect(formatPhone('+77011234567')).toBe('+7 701 123 45 67');
    expect(maskPhone('+77011234567')).toBe('+7 701 ••• •• 67');
  });
});

describe('время завода', () => {
  // 2026-11-29 03:30 UTC = 08:30 по Астане (UTC+5)
  const ms = Date.UTC(2026, 10, 29, 3, 30);

  it('считает местные сутки и время по смещению завода, а не по поясу устройства', () => {
    expect(formatHm(ms, KZ)).toBe('08:30');
    expect(localDateKey(ms, KZ)).toBe('2026-11-29');
    expect(startOfLocalDay(ms, KZ)).toBe(Date.UTC(2026, 10, 28, 19, 0));
    expect(parseLocalDate('2026-11-29', KZ)).toBe(startOfLocalDay(ms, KZ));
  });

  it('правильно переходит через полночь UTC', () => {
    const lateEvening = Date.UTC(2026, 10, 29, 20, 0); // 01:00 30 ноября по Астане
    expect(localDateKey(lateEvening, KZ)).toBe('2026-11-30');
  });
});

describe('контракт весовой и снимков камер', () => {
  const state = {
    id: 'wb1',
    name: { ru: 'Весы №1', kk: '№1 таразы', en: 'Weighbridge 1' },
    kg: 29_700,
    stable: true,
    online: true,
    visitId: 'v1',
    plate: '245KZA02',
    step: 'first',
    updatedAt: 0,
    sensors: null,
  };

  it('ScaleStateDTO.captureBlock — почему вес не записывается: offline | beam_blocked | not_stable | null', () => {
    for (const captureBlock of ['offline', 'beam_blocked', 'not_stable', null]) {
      expect(ScaleStateDTO.parse({ ...state, captureBlock }).captureBlock).toBe(captureBlock);
    }
    expect(() => ScaleStateDTO.parse({ ...state, captureBlock: 'unknown' })).toThrow();
    expect(() => ScaleStateDTO.parse(state)).toThrow(); // поле обязательно
  });

  it('снимок распознавания: путь, имя файла и ?token= для <img>; весовщик в числе ролей', () => {
    expect(snapshotPath('pr_1')).toBe('/api/snapshots/pr_1.jpg');
    expect(snapshotReadId('pr_1.jpg')).toBe('pr_1');
    expect(snapshotReadId('../pr_1.jpg')).toBeNull();
    expect(snapshotSrc('/api/snapshots/pr_1.jpg', 't')).toBe('/api/snapshots/pr_1.jpg?token=t');
    expect(SNAPSHOT_ROLES).toContain('scale');
    expect(SNAPSHOT_ROLES).not.toContain('driver');
  });
});
