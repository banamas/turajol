/**
 * Движения склада истории помимо рейсов: почасовой расход сырья печью и выпуск цемента,
 * плюс суточный «балансирующий» приход/отгрузка вне КПП (ж/д, собственный карьер).
 * Остаток каждый день держится около табличного — ретроспектива склада правдоподобна,
 * а расход по часам доступен прогнозу запаса как история.
 */
import { HOUR, MINUTE } from '@tz/shared';
import type { NewStockMovementRow } from '../../types';
import type { Rng } from '../random';
import { MATERIALS } from '../world';
import type { DayParams } from './plan';

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export function dailyStockMovements(
  rng: Rng,
  days: readonly DayParams[],
  truckMovements: readonly NewStockMovementRow[],
  nextId: () => string,
): NewStockMovementRow[] {
  const rows: NewStockMovementRow[] = [];
  for (const day of days) {
    const dayEnd = day.dayStart + 24 * HOUR;
    for (const m of MATERIALS) {
      const inbound = m.direction === 'inbound';
      let total = 0;
      for (let h = 0; h < 24; h++) {
        // Печь работает круглосуточно: сырьё расходуется, цемент выпускается равномерно.
        const deltaT = round3(((inbound ? -1 : 1) * m.ratePerDayT * rng.between(0.95, 1.05)) / 24);
        total += deltaT;
        rows.push({
          id: nextId(),
          materialId: m.id,
          at: day.dayStart + h * HOUR + 30 * MINUTE,
          deltaT,
          reason: inbound ? 'consumption' : 'production',
          visitId: null,
        });
      }
      total += truckMovements
        .filter((t) => t.materialId === m.id && t.at >= day.dayStart && t.at < dayEnd)
        .reduce((s, t) => s + t.deltaT, 0);

      const balance = round3(m.stockT * rng.between(-0.01, 0.01) - total);
      const reason = inbound ? (balance >= 0 ? 'delivery' : 'adjust') : balance <= 0 ? 'shipment' : 'adjust';
      rows.push({
        id: nextId(),
        materialId: m.id,
        at: dayEnd - 10 * MINUTE,
        deltaT: balance,
        reason,
        visitId: null,
      });
    }
  }
  return rows;
}
