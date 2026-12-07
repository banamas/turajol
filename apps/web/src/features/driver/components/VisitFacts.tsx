/**
 * Ключевые факты рейса одной карточкой «как в квитанции» — только то, что нужно на этом этапе:
 *   до выезда — окно («10:30–11:00», начнётся через …);
 *   в пути — когда приедете (диапазоном, до 5 мин) и успеваете ли к окну;
 *   на стоянке — место в очереди («вы 2-й») и когда примерно вызовем;
 *   на разгрузке и втором взвешивании — первый записанный вес.
 * Последняя строка всегда — рейс и госномер: их называют диспетчеру по телефону.
 */
import { MINUTE, type VisitDTO } from '@tz/shared';
import type { ReactNode } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { PlateBadge } from '@/ui';
import { arrivalVerdict } from '../model/arrival';
import type { InstructionKind } from '../model/instruction';
import { useArrivalLabel } from '../hooks/useArrivalLabel';
import { estimateParkingWaitMin, RELATIVE_CALL_MAX_MIN } from '../model/waiting';
import { useMoment } from '../hooks/useMoment';
import { useWindowLabel, type VisitView } from '../hooks/useVisitView';
import { FactList, FactRow, Panel } from '../ui';

function WindowFact({ visit, view }: { visit: VisitDTO; view: VisitView }) {
  const t = useT();
  const f = useFormat();
  const windowLabel = useWindowLabel();
  if (visit.slotStart === null || view.slotEnd === null) return null;
  // «Начнётся через …» — только когда пора ехать: раньше срок уже назван в заголовке («через 35 мин»).
  const starts =
    view.kind === 'leave_now' && visit.slotStart > view.now
      ? t('driver.facts.windowStarts', { relative: f.relative(visit.slotStart, view.now) })
      : undefined;
  return (
    <FactRow label={t('driver.facts.window')} hint={starts}>
      {windowLabel(visit.slotStart, view.slotEnd, view.now)}
    </FactRow>
  );
}

function ArrivalFact({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const { settings } = useBootstrap();
  const arrivalLabel = useArrivalLabel();
  const value = arrivalLabel(visit.eta);
  if (value === null) return null;
  const verdict = arrivalVerdict(visit.eta, settings.pLateThreshold);
  return (
    <FactRow
      label={t('driver.facts.arrival')}
      hintTone={verdict === 'late_risk' ? 'attention' : 'default'}
      hint={
        verdict === null
          ? undefined
          : t(verdict === 'late_risk' ? 'driver.facts.lateRisk' : 'driver.facts.onTime')
      }
    >
      {value}
    </FactRow>
  );
}

function QueueFacts({ visit, view }: { visit: VisitDTO; view: VisitView }) {
  const t = useT();
  const f = useFormat();
  const { settings } = useBootstrap();
  const windowLabel = useWindowLabel();
  const { moment } = useMoment();
  const position = visit.queuePosition;
  // Оценку «когда вызовем» даём только тем, кто в своём окне: в режиме ожидания срок честно неизвестен.
  const waitMin = view.kind === 'wait' ? estimateParkingWaitMin(visit, settings, view.now) : null;
  const callAt = waitMin === null ? null : view.now + waitMin * MINUTE;
  let callValue: string | null = null;
  if (waitMin !== null && callAt !== null) {
    if (waitMin < 1) callValue = t('driver.facts.callSoon');
    else if (waitMin <= RELATIVE_CALL_MAX_MIN)
      callValue = t('driver.facts.callIn', { relative: f.relative(callAt, view.now) });
    else callValue = t('driver.facts.callAt', { time: moment(callAt) });
  }
  return (
    <>
      {position !== null && (
        <FactRow label={t('driver.facts.queue')} numeric={false}>
          {position <= 1
            ? t('driver.facts.queueNext')
            : t('driver.facts.queuePosition', { position: String(position) })}
        </FactRow>
      )}
      {callValue !== null && (
        <FactRow
          label={t('driver.facts.call')}
          // Первый в очереди, а вызов через 40 мин? — потому что окно позже: говорим, к какому окну.
          hint={
            visit.slotStart !== null && view.slotEnd !== null && visit.slotStart > view.now
              ? t('driver.facts.callForWindow', {
                  window: windowLabel(visit.slotStart, view.slotEnd, view.now),
                })
              : undefined
          }
        >
          {callValue}
        </FactRow>
      )}
    </>
  );
}

/** После первого взвешивания — записанный вес: водитель видит, что вес принят, и может сверить его с табло. */
function FirstWeightFact({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  if (visit.weights.firstKg === null) return null;
  return <FactRow label={t('driver.trip.step.weigh1At')}>{f.kg(visit.weights.firstKg)}</FactRow>;
}

/** Рейс и госномер — одной строкой: номер рейса нужен, чтобы назвать его диспетчеру. */
function TripFact({ visit }: { visit: VisitDTO }) {
  const t = useT();
  return (
    <FactRow label={t('driver.facts.trip', { number: visit.number })}>
      <PlateBadge plate={visit.plate} size="sm" className="align-middle" />
    </FactRow>
  );
}

/** Этапы между двумя взвешиваниями: показываем первый записанный вес. */
const AFTER_FIRST_WEIGHT: ReadonlySet<InstructionKind> = new Set(['unload', 'load', 'to_scale_out']);

export interface VisitFactsProps {
  visit: VisitDTO;
  view: VisitView;
  /** Без карточки — строки прямо на шторке (она сама — белый лист). */
  bare?: boolean;
}

export function VisitFacts({ visit, view, bare = false }: VisitFactsProps) {
  const { kind } = view;
  let stage: ReactNode = null;
  if (kind === 'leave_later' || kind === 'leave_now') {
    stage = <WindowFact visit={visit} view={view} />;
  } else if (kind === 'drive') {
    stage = (
      <>
        <ArrivalFact visit={visit} />
        <WindowFact visit={visit} view={view} />
      </>
    );
  } else if (kind === 'wait' || kind === 'standby') {
    stage = <QueueFacts visit={visit} view={view} />;
  } else if (AFTER_FIRST_WEIGHT.has(kind) || (kind === 'weigh' && visit.status === 'weigh_out')) {
    stage = <FirstWeightFact visit={visit} />;
  }
  const list = (
    <FactList>
      {stage}
      <TripFact visit={visit} />
    </FactList>
  );
  return bare ? list : <Panel>{list}</Panel>;
}
