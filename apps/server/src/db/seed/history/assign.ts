/**
 * Назначение водителей на визиты истории: каждый возит только «своему» контрагенту,
 * и следующий рейс берёт тот, кто раньше освободился (разгрузился и вернулся за грузом).
 */
import { MINUTE } from '@tz/shared';
import type { FleetMember } from '../fleet';
import type { Rng } from '../random';
import type { VisitPlan } from './plan';

/** Момент, по которому визиты упорядочены: прибытие, а для не приехавших — окно записи. */
export function planAnchor(plan: VisitPlan): number {
  return plan.served?.arrivedAt ?? plan.slotStart ?? plan.bookedAt;
}

/** Пулы симулируемых водителей по контрагенту, в случайном (но детерминированном) порядке. */
function buildPools(rng: Rng, fleet: readonly FleetMember[]): Map<string, FleetMember[]> {
  const pools = new Map<string, FleetMember[]>();
  for (const member of rng.shuffle(fleet)) {
    if (!member.driver.simulated) continue;
    const pool = pools.get(member.supplierId) ?? [];
    pool.push(member);
    pools.set(member.supplierId, pool);
  }
  return pools;
}

export function assignDrivers(rng: Rng, plans: readonly VisitPlan[], fleet: readonly FleetMember[]): void {
  const pools = buildPools(rng, fleet);
  const freeAt = new Map<string, number>();
  const ordered = [...plans].sort((a, b) => planAnchor(a) - planAnchor(b));

  for (const plan of ordered) {
    if (plan.member) continue;
    const pool = pools.get(plan.supplier.id);
    if (!pool || pool.length === 0) throw new Error(`No drivers for ${plan.supplier.id}`);
    if (!plan.served) {
      plan.member = rng.pick(pool);
      continue;
    }
    let chosen = pool[0]!;
    for (const m of pool) {
      if ((freeAt.get(m.driver.id) ?? 0) < (freeAt.get(chosen.driver.id) ?? 0)) chosen = m;
    }
    plan.member = chosen;
    // Обратная дорога и новая погрузка — примерно два перегона.
    const back = plan.served.gateOutAt + 2 * plan.supplier.typicalMinutes * MINUTE;
    freeAt.set(chosen.driver.id, back);
  }
}
