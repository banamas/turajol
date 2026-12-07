/**
 * Проверки по второму взвешиванию: нетто и вердикт по накладной, перегруз, аномалия тары,
 * CUSUM систематических приписок поставщика. Результат — поля визита и список тревог;
 * запись делает сервис весовой.
 */
import type { Params, WeightVerdict } from '@tz/shared';
import { supplierStatsRepo, visitsRepo } from '../db/repos';
import type { Db } from '../db/client';
import type { MaterialRow, SupplierStatsRow, VisitRow } from '../db/types';
import type { DomainParams } from '../domain/params';
import { checkTare, checkWeighing, cusumStep, initialCusumState, type WeighingCheck } from '../domain/weight';
import type { RaiseAlertInput } from './alerts';
import { alertKey } from './alerts';

/**
 * Опорные значения CUSUM: μ₀ = 0, σ = 0,5 %. Робастная σ по истории даёт 0,2 % (шум накладных
 * в демо-мире ±0,2 %), и тревога срабатывала бы на первой же поставке с приписками —
 * диспетчеру нужна устойчивая статистика, а не реакция на одну машину.
 */
export const CUSUM_REFERENCE = { mu0: 0, sigma: 0.005 } as const;

export interface WeightOutcome {
  readonly check: WeighingCheck;
  readonly alerts: readonly RaiseAlertInput[];
  /** Новое состояние CUSUM для записи (null — поставщик неизвестен или нет накладной). */
  readonly cusum: SupplierStatsRow | null;
}

export interface WeightCheckInput {
  readonly visit: VisitRow;
  readonly firstKg: number;
  readonly secondKg: number;
  readonly declaredKg: number | null;
  readonly material: MaterialRow;
  readonly maxGrossKg: number | null;
  readonly now: number;
}

export function evaluateWeights(db: Db, input: WeightCheckInput, params: DomainParams): WeightOutcome {
  const { visit, material } = input;
  const check = checkWeighing(
    {
      direction: visit.direction,
      firstKg: input.firstKg,
      secondKg: input.secondKg,
      declaredNetKg: input.declaredKg,
      material,
      maxGrossKg: input.maxGrossKg,
    },
    params.weight,
  );
  const alerts: RaiseAlertInput[] = [];
  const subject = { visitId: visit.id, plate: visit.plate, materialId: visit.materialId, supplierId: visit.supplierId };

  if (check.verdict === 'warning' || check.verdict === 'critical') {
    alerts.push({
      ...subject,
      type: 'weight_discrepancy',
      severity: check.verdict,
      params: discrepancyParams(check, input.declaredKg, material, check.verdict),
    });
  }
  if (check.inconsistent) {
    alerts.push({
      ...subject,
      type: 'weight_discrepancy',
      severity: 'critical',
      params: { inconsistent: true, firstKg: input.firstKg, secondKg: input.secondKg, netKg: check.netKg },
    });
  }
  if (check.overloadKg > 0) {
    alerts.push({
      ...subject,
      type: 'overload',
      severity: 'warning',
      params: { grossKg: check.grossKg, maxGrossKg: input.maxGrossKg, overloadKg: check.overloadKg },
    });
  }
  const tare = tareAlert(db, visit, check.tareKg, params, subject);
  if (tare) alerts.push(tare);

  const cusum = visit.direction === 'inbound' ? cusumUpdate(db, input, check, params) : null;
  if (cusum?.alarm) alerts.push(cusum.alarm);
  return { check, alerts, cusum: cusum?.state ?? null };
}

function discrepancyParams(
  check: WeighingCheck,
  declaredKg: number | null,
  material: MaterialRow,
  verdict: WeightVerdict,
): Params {
  const diffKg = check.diffKg ?? 0;
  return {
    verdict,
    declaredKg,
    netKg: check.netKg,
    diffKg: Math.round(diffKg),
    diffPct: check.diffPct === null ? null : Math.round(check.diffPct * 100) / 100,
    toleranceKg: check.toleranceKg === null ? null : Math.round(check.toleranceKg),
    /** Сколько завод переплатил бы по накладной, ₸ (только недовоз). */
    kzt: Math.round((Math.max(0, diffKg) / 1000) * material.priceKztPerT),
  };
}

/** Тара на выезде (привоз) или на въезде (вывоз) против истории этой машины. */
function tareAlert(
  db: Db,
  visit: VisitRow,
  tareKg: number,
  params: DomainParams,
  subject: Pick<RaiseAlertInput, 'visitId' | 'plate' | 'materialId' | 'supplierId'>,
): RaiseAlertInput | null {
  const history = visitsRepo.listRecentTares(db, visit.plate, params.weight.tareHistorySize).reverse();
  const tare = checkTare(visit.direction, tareKg, history, params.weight);
  if (!tare.anomalous || !tare.againstPlant) return null;
  return {
    ...subject,
    type: 'tare_anomaly',
    severity: 'warning',
    params: {
      code: tare.code,
      tareKg,
      medianKg: tare.medianKg,
      deltaKg: tare.deltaKg === null ? null : Math.round(tare.deltaKg),
      samples: tare.samples,
    },
  };
}

function cusumUpdate(
  db: Db,
  input: WeightCheckInput,
  check: WeighingCheck,
  params: DomainParams,
): { state: SupplierStatsRow; alarm: RaiseAlertInput | null } | null {
  const { visit, material } = input;
  if (visit.supplierId === null || input.declaredKg === null || check.netKg <= 0) return null;
  const previous = supplierStatsRepo.get(db, visit.supplierId, visit.materialId) ?? {
    supplierId: visit.supplierId,
    materialId: visit.materialId,
    ...initialCusumState(),
  };
  const step = cusumStep(
    previous,
    { at: input.now, declaredKg: input.declaredKg, netKg: check.netKg, priceKztPerT: material.priceKztPerT },
    CUSUM_REFERENCE,
    params.cusum,
  );
  const state: SupplierStatsRow = { supplierId: visit.supplierId, materialId: visit.materialId, ...step.state };
  const alarm: RaiseAlertInput | null = step.alarm
    ? {
        type: 'supplier_bias',
        severity: 'critical',
        supplierId: visit.supplierId,
        materialId: visit.materialId,
        visitId: visit.id,
        dedupeKey: alertKey('supplier_bias', `${visit.supplierId}:${visit.materialId}`),
        params: {
          shiftPct: Math.round(step.alarm.shiftPct * 100) / 100,
          trips: step.alarm.trips,
          kgLost: Math.round(step.alarm.kgLost),
          tonnesLost: Math.round(step.alarm.kgLost / 100) / 10,
          kzt: Math.round(step.alarm.kzt),
        },
      }
    : null;
  return { state, alarm };
}
