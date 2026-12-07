import { describe, expect, it } from 'vitest';
import {
  discrepancyCostKzt,
  discrepancyKind,
  grossAndTare,
  manualCaptureKg,
  nextWeighStep,
  weighsLoaded,
} from './weighing';

const weights = (firstKg: number | null) => ({
  weights: {
    firstKg,
    secondKg: null,
    netKg: null,
    diffKg: null,
    diffPct: null,
    toleranceKg: null,
    verdict: null,
  },
});

describe('weighing', () => {
  it('привоз: брутто на въезде, тара на выезде; вывоз — наоборот', () => {
    expect(grossAndTare('inbound', 38_420, 14_100)).toEqual({ grossKg: 38_420, tareKg: 14_100 });
    expect(grossAndTare('outbound', 14_100, 38_420)).toEqual({ grossKg: 38_420, tareKg: 14_100 });
  });

  it('определяет, какое взвешивание следующее', () => {
    expect(nextWeighStep(weights(null))).toBe('first');
    expect(nextWeighStep(weights(38_420))).toBe('second');
  });

  it('знает, гружёная ли машина на весах', () => {
    expect(weighsLoaded('inbound', 'first')).toBe(true);
    expect(weighsLoaded('inbound', 'second')).toBe(false);
    expect(weighsLoaded('outbound', 'first')).toBe(false);
    expect(weighsLoaded('outbound', 'second')).toBe(true);
  });

  it('знак расхождения: по накладной больше факта — «меньше»', () => {
    expect(discrepancyKind(150)).toBe('less');
    expect(discrepancyKind(-40)).toBe('more');
    expect(discrepancyKind(0)).toBe('exact');
  });

  it('стоимость расхождения по цене за тонну', () => {
    expect(discrepancyCostKzt(1_000, 4_500)).toBe(4_500);
    expect(discrepancyCostKzt(-250, 16_000)).toBe(4_000);
  });

  it('ручная фиксация: показание табло округляется, пустая платформа и опечатки отсекаются', () => {
    expect(manualCaptureKg(38_420.6)).toBe(38_421);
    expect(manualCaptureKg(null)).toBeNull();
    expect(manualCaptureKg(0)).toBeNull();
    expect(manualCaptureKg(-120)).toBeNull();
    expect(manualCaptureKg(384_200)).toBeNull();
    expect(manualCaptureKg(Number.NaN)).toBeNull();
  });
});
