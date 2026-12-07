/**
 * Объяснение решения ИИ одной фразой:
 *   «Перенёс 245 KZA 02 с 10:30 на 11:30: по пробкам приезд ≈11:12 (риск опоздания высокий).
 *    Место сохранено, других не сдвигали.»
 * Какие куски словаря взять — решает model/decisionTemplate.ts, здесь — только значения и сборка.
 */
import { HOUR, type AiDecisionDTO, type StockForecastDTO, type VisitDTO } from '@tz/shared';
import { useCallback } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { lateRisk } from '@/features/map/trucks/style';
import { useT, type TFunction } from '@/lib/i18n';
import type { Formatter } from '@/lib/format';
import { useFormat } from '@/lib/useFormat';
import { useDispatcherData } from '../data/snapshot';
import { pickDecisionTemplate, type DecisionParamName } from '../model/decisionTemplate';
import { firstKnown, numParam, strParam } from './params';

type DecisionValues = Readonly<Record<DecisionParamName, string | null>>;

interface ValueSources {
  readonly f: Formatter;
  readonly t: TFunction;
  readonly lateThreshold: number;
  readonly materialName: (id: string) => string;
  readonly visit: VisitDTO | undefined;
  readonly forecastOf: (materialId: string) => StockForecastDTO | undefined;
}

function map(value: number | null, format: (value: number) => string): string | null {
  return value === null ? null : format(value);
}

/** «Ждёт 0 мин» и «опоздание на 0 мин» не объясняют ничего — такие значения не показываем. */
function meaningful(minutes: number | null): number | null {
  return minutes !== null && minutes >= 1 ? minutes : null;
}

function decisionValues(d: AiDecisionDTO, { f, t, lateThreshold, materialName, visit, forecastOf }: ValueSources): DecisionValues {
  const p = d.params;
  const materialId = firstKnown(strParam(p, 'materialId'), visit?.materialId);
  const hoursToMin = firstKnown(numParam(p, 'hoursToMin'), materialId ? forecastOf(materialId)?.hoursToMin : null);
  return {
    plate: f.plate(d.plate),
    from: map(d.fromSlotStart, f.time),
    to: map(d.toSlotStart, f.time),
    eta: map(numParam(p, 'etaAt'), f.time),
    risk: map(numParam(p, 'pLate'), (x) => t(`dispatcher.risk.${lateRisk(x, lateThreshold)}`)),
    delay: map(meaningful(numParam(p, 'delayMin')), f.minutes),
    waiting: map(meaningful(numParam(p, 'waitingMin')), f.minutes),
    arrival: map(numParam(p, 'arrivalAt'), f.time),
    late: map(meaningful(numParam(p, 'lateMin')), f.minutes),
    material: materialId ? materialName(materialId) : null,
    hours: hoursToMin !== null && hoursToMin > 0 ? f.duration(hoursToMin * HOUR) : null,
  };
}

/** (decision) → объяснимая фраза на текущем языке. */
export function useDecisionText(): (decision: AiDecisionDTO) => string {
  const t = useT();
  const f = useFormat();
  const { materialName, settings } = useBootstrap();
  const { visitById, forecastOf } = useDispatcherData();

  return useCallback(
    (decision: AiDecisionDTO) => {
      const values = decisionValues(decision, {
        f,
        t,
        lateThreshold: settings.pLateThreshold,
        materialName,
        visit: visitById(decision.visitId),
        forecastOf,
      });
      const template = pickDecisionTemplate(decision, (name) => values[name] !== null);
      const action = t(`reasons.${template.form}.${template.action}`, values);
      const because = t(`reasons.because.${template.because}`, values);
      if (!template.guarantee) return t('reasons.sentence', { action, because });
      return t('reasons.sentenceWithGuarantee', { action, because, guarantee: t(`reasons.guarantee.${template.guarantee}`) });
    },
    [t, f, materialName, settings.pLateThreshold, visitById, forecastOf],
  );
}
