import { correctPlateOcr, MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import {
  decidePlate,
  expectedAtGate,
  weightedPlateDistance,
  type ExpectedVisit,
  type PlateDecisionInput,
} from '../../src/domain/plate-decision';
import { at } from './fixtures';

function expected(visitId: string, plate: string, overrides: Partial<ExpectedVisit> = {}): ExpectedVisit {
  const slotStart = overrides.slotStart === undefined ? at('09:00') : overrides.slotStart;
  return {
    visitId,
    plate,
    status: 'booked',
    slotStart,
    slotEnd: slotStart === null ? null : slotStart + 30 * MINUTE,
    standby: false,
    ...overrides,
  };
}

const EXPECTED: ExpectedVisit[] = [
  expected('v1', '245KZA02'),
  expected('v2', '777ABC01', { slotStart: at('09:30') }),
  expected('v3', '123AB05', { status: 'called', slotStart: at('08:00') }),
  expected('v4', '555XYZ03', { status: 'arrived', slotStart: null, standby: true }),
];

function decide(raw: string, overrides: Partial<PlateDecisionInput> = {}) {
  return decidePlate({
    raw,
    confidence: 0.92,
    now: at('09:05'),
    expected: EXPECTED,
    onSitePlates: [],
    earlyToleranceMin: 20,
    graceMin: 15,
    ...overrides,
  });
}

describe('исправление OCR по формату', () => {
  it('буква вместо цифры и цифра вместо буквы', () => {
    expect(correctPlateOcr('245KZAO2').plate).toBe('245KZA02');
    expect(correctPlateOcr('Z45KZA02').plate).toBe('245KZA02');
    expect(correctPlateOcr('245 kza 02').plate).toBe('245KZA02');
  });
});

describe('взвешенное расстояние', () => {
  it('похожие символы дешевле остальных правок', () => {
    expect(weightedPlateDistance('245KZAO2', '245KZA02')).toBeCloseTo(0.3, 9);
    expect(weightedPlateDistance('245KZB02', '245KZA02')).toBe(1);
    expect(weightedPlateDistance('245KZA2', '245KZA02')).toBe(1);
    expect(weightedPlateDistance('245 kza 02', '245KZA02')).toBe(0);
  });
});

describe('решение на КПП', () => {
  it('точное совпадение, уверенно, в окне — шлагбаум открывается сам', () => {
    expect(decide('245KZA02')).toMatchObject({
      decision: 'auto_open',
      reason: 'match',
      visitId: 'v1',
      distance: 0,
      editDistance: 0,
    });
  });

  it('ошибки OCR исправляются до сравнения', () => {
    expect(decide('245KZAO2')).toMatchObject({ plate: '245KZA02', decision: 'auto_open', visitId: 'v1' });
    expect(decide('Z45KZA02')).toMatchObject({ plate: '245KZA02', decision: 'auto_open', visitId: 'v1' });
  });

  it('уверенность 0.70–0.85 или мало кадров — подтверждение одним касанием', () => {
    expect(decide('245KZA02', { confidence: 0.75 })).toMatchObject({
      decision: 'confirm',
      reason: 'low_confidence',
    });
    expect(decide('245KZA02', { votes: 2 })).toMatchObject({ decision: 'confirm', reason: 'low_confidence' });
    expect(decide('245KZA02', { votes: 3 }).decision).toBe('auto_open');
  });

  it('очень низкая уверенность — вручную', () => {
    expect(decide('245KZA02', { confidence: 0.5 })).toMatchObject({
      decision: 'manual',
      reason: 'low_confidence',
    });
    expect(decide('999ZZZ09', { confidence: 0.5 })).toMatchObject({
      decision: 'manual',
      reason: 'low_confidence',
    });
  });

  it('слишком рано — подтверждение оператором (обычно — на стоянку)', () => {
    expect(decide('245KZA02', { now: at('08:20') })).toMatchObject({
      decision: 'confirm',
      reason: 'too_early',
      visitId: 'v1',
    });
  });

  it('вызванная машина пропускается в любое время; машина в ожидании без вызова — через оператора', () => {
    expect(decide('123AB05')).toMatchObject({ decision: 'auto_open', visitId: 'v3' });
    expect(decide('555XYZ03')).toMatchObject({ decision: 'confirm', reason: 'too_late', visitId: 'v4' });
  });

  it('один символ не совпал, кандидат единственный — подтверждение с подстановкой', () => {
    const r = decide('245KZB02');
    expect(r).toMatchObject({
      decision: 'confirm',
      reason: 'fuzzy_match',
      visitId: 'v1',
      matchedPlate: '245KZA02',
      editDistance: 1,
    });
  });

  it('два одинаково близких кандидата — вручную', () => {
    const r = decide('245KZC02', { expected: [...EXPECTED, expected('v5', '245KZB02')] });
    expect(r).toMatchObject({ decision: 'manual', reason: 'ambiguous', visitId: null });
  });

  it('нет записи — вручную (без записи или режим ожидания)', () => {
    expect(decide('999ZZZ09')).toMatchObject({ decision: 'manual', reason: 'no_booking', visitId: null });
  });

  it('машина с этим номером уже на территории — вручную', () => {
    expect(decide('245KZA02', { onSitePlates: ['245 KZA 02'] })).toMatchObject({
      decision: 'manual',
      reason: 'already_on_site',
    });
  });

  it('ожидаемые — окно в [−2 ч, +3 ч], вызванные и в режиме ожидания', () => {
    const list = [
      ...EXPECTED,
      expected('far', '111AAA01', { slotStart: at('13:00') }),
      expected('done', '222BBB01', { status: 'completed' }),
    ];
    const ids = expectedAtGate(list, at('09:05')).map((v) => v.visitId);
    expect(ids).toEqual(['v1', 'v2', 'v3', 'v4']);
  });
});
