/**
 * Сырой текст OCR → кандидат в госномер (docs/research/algorithms.md §5.1, «format-aware correction»).
 *
 * Исправление по шаблону делает общий correctPlateOcr (O→0 в позиции цифры, 8→B в позиции буквы и т.д.).
 * Здесь добавлено то, что нужно именно веб-камере: по краям строки OCR часто цепляет лишний символ
 * от рамки таблички или тени, поэтому пробуем отбросить до двух символов с краёв. Каждая правка
 * и каждый отброшенный символ стоят 1; побеждает вариант с наименьшей ценой.
 */
import { correctPlateOcr, normalizePlate } from '@tz/shared';

export interface PlateCandidate {
  /** Номер в виде хранения: «347KTX02». */
  plate: string;
  /** Цена исправлений: сколько символов заменено и отброшено. */
  cost: number;
}

/** Больше двух лишних символов — это уже не номер, а шум. */
const MAX_EDGE_TRIM = 2;
/** Самый короткий формат номера (LDDDLL) — 6 символов. */
const MIN_PLATE_LENGTH = 6;

export function plateCandidateFromOcr(text: string): PlateCandidate | null {
  const normalized = normalizePlate(text);
  let best: PlateCandidate | null = null;
  for (let left = 0; left <= MAX_EDGE_TRIM; left++) {
    for (let right = 0; left + right <= MAX_EDGE_TRIM; right++) {
      const part = normalized.slice(left, normalized.length - right);
      if (part.length < MIN_PLATE_LENGTH) continue;
      const corrected = correctPlateOcr(part);
      if (!corrected.format) continue;
      const cost = corrected.fixes + left + right;
      if (!best || cost < best.cost) best = { plate: corrected.plate, cost };
    }
  }
  return best;
}
