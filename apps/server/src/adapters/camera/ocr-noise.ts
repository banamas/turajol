/**
 * Модель ошибок распознавания номеров для симулятора камеры.
 *
 * Ошибки похожи на настоящие ANPR: путаются визуально похожие символы (O/0, B/8, S/5,
 * Z/2, I/1, G/6) и иногда теряется символ (грязь, тень, блик). Уверенность падает
 * вместе с качеством кадра и с каждой ошибкой — как у реальной камеры, которая
 * «чувствует», что кадр плохой. Коррекция по формату номера — забота домена, не камеры.
 *
 * Освещение — отдельно от состояния номера: ночью (кадр в ИК-режиме, 20:00–06:00 по заводу) даже
 * чистый номер читается хуже — меньше контраст, блики от ИК-подсветки на световозвращающей плёнке,
 * а грязный — заметно хуже, чем днём. Поэтому ночью камера чаще не уверена («подтвердите»).
 */
import { uniform, type Rng } from '../util/random';

/** good — чистый номер; dirty — грязный/заснеженный; night — плохой кадр (блик фар, ночь без подсветки). */
export const CAPTURE_QUALITIES = ['good', 'dirty', 'night'] as const;
export type CaptureQuality = (typeof CAPTURE_QUALITIES)[number];

/** Освещение кадра: день или ночь (ИК-режим камеры). */
export type CaptureLighting = 'day' | 'night';

/** Пары символов, которые OCR путает чаще всего (в обе стороны). */
export const OCR_CONFUSIONS: Readonly<Record<string, string>> = {
  O: '0',
  '0': 'O',
  B: '8',
  '8': 'B',
  S: '5',
  '5': 'S',
  Z: '2',
  '2': 'Z',
  I: '1',
  '1': 'I',
  G: '6',
  '6': 'G',
};

interface QualityProfile {
  /** Вероятность перепутать символ, у которого есть «двойник». */
  confusionPerChar: number;
  /** Вероятность потерять один символ номера. */
  dropPerPlate: number;
  /** Базовая уверенность камеры для такого кадра. */
  confidence: readonly [min: number, max: number];
  /** Время распознавания: плохому кадру нужно больше кадров на голосование. */
  latencyMs: readonly [min: number, max: number];
}

const PROFILES: Readonly<Record<CaptureLighting, Readonly<Record<CaptureQuality, QualityProfile>>>> = {
  day: {
    good: { confusionPerChar: 0.004, dropPerPlate: 0.005, confidence: [0.9, 0.99], latencyMs: [300, 600] },
    night: { confusionPerChar: 0.03, dropPerPlate: 0.04, confidence: [0.72, 0.9], latencyMs: [450, 900] },
    dirty: { confusionPerChar: 0.08, dropPerPlate: 0.1, confidence: [0.55, 0.82], latencyMs: [500, 900] },
  },
  // Ночью: чистый номер ниже порога автооткрытия (0,85) примерно в каждом третьем кадре.
  night: {
    good: { confusionPerChar: 0.012, dropPerPlate: 0.015, confidence: [0.8, 0.97], latencyMs: [400, 800] },
    night: { confusionPerChar: 0.04, dropPerPlate: 0.05, confidence: [0.66, 0.86], latencyMs: [500, 1000] },
    dirty: { confusionPerChar: 0.12, dropPerPlate: 0.14, confidence: [0.45, 0.76], latencyMs: [600, 1100] },
  },
};

/** Насколько каждая ошибка снижает уверенность. */
const CONFIDENCE_PENALTY_PER_ERROR = 0.07;
const MIN_CONFIDENCE = 0.3;
const MAX_CONFIDENCE = 0.99;

export interface SimulatedOcr {
  raw: string;
  confidence: number;
  /** Сколько искажений внесено (для тестов и отладки). */
  errors: number;
}

export function simulateOcr(
  plate: string,
  quality: CaptureQuality,
  rng: Rng,
  lighting: CaptureLighting = 'day',
): SimulatedOcr {
  const profile = PROFILES[lighting][quality];
  let errors = 0;
  let chars = [...plate].map((ch) => {
    const twin = OCR_CONFUSIONS[ch];
    if (twin === undefined || rng() >= profile.confusionPerChar) return ch;
    errors++;
    return twin;
  });
  if (chars.length > 1 && rng() < profile.dropPerPlate) {
    const dropAt = Math.floor(rng() * chars.length);
    chars = chars.filter((_, i) => i !== dropAt);
    errors++;
  }
  const base = uniform(rng, profile.confidence[0], profile.confidence[1]);
  const confidence = clamp(base - CONFIDENCE_PENALTY_PER_ERROR * errors, MIN_CONFIDENCE, MAX_CONFIDENCE);
  return { raw: chars.join(''), confidence: Math.round(confidence * 100) / 100, errors };
}

export function recognitionLatencyMs(quality: CaptureQuality, rng: Rng, lighting: CaptureLighting = 'day'): number {
  const [min, max] = PROFILES[lighting][quality].latencyMs;
  return Math.round(uniform(rng, min, max));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
