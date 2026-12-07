/**
 * Главный ответ охраннику (docs/DATA_PRINCIPLES.md §1, КПП): «Пропустить / Проверить / Не пускать / Ждать»,
 * кто у ворот и почему, время реакции «камера → шлагбаум» против нормы 3 с и кого ждём следующим.
 * «Проверить» сразу несёт кнопки решения (§5: действие — рядом с текстом).
 */
import type { BarrierState, PlateReadDTO, VisitDTO } from '@tz/shared';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Badge, PlateBadge, StatusPill } from '@/ui';
import { AnswerFrame } from './AnswerFrame';
import { BARRIER_META } from './BarrierWidget';
import { CheckDecision, type CheckDecisionProps } from './CheckDecision';
import { visitLine, type GateAnswerResult } from './gateAnswer';
import { ANSWER_META, LATENCY_TARGET_MS, readReasonText, readOutcome } from './readMeta';

function BarrierPill({ state }: { state: BarrierState }) {
  const t = useT();
  const meta = BARRIER_META[state];
  return (
    <StatusPill
      tone={meta.tone}
      icon={meta.icon}
      label={t('gate.barrier.label', { state: t(`gate.barrier.state.${state}`) })}
      live={state === 'opening' || state === 'closing'}
    />
  );
}

/** Кто у ворот: номер крупно, водитель и груз, откуда, окно, накладная, куда ехать дальше. */
function WhoAtGate({ read, visit }: { read: PlateReadDTO; visit: VisitDTO | null }) {
  const t = useT();
  const f = useFormat();
  const { materialName, scaleName } = useBootstrap();
  const details = visit
    ? [
        visit.supplierName,
        visit.slotStart !== null && visit.slotEnd !== null
          ? t('gate.answer.window', { window: f.window(visit.slotStart, visit.slotEnd) })
          : t('gate.answer.noWindow'),
        visit.waybillNumber ? t('gate.answer.waybill', { number: visit.waybillNumber }) : null,
      ].filter((part): part is string => Boolean(part))
    : [];
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <PlateBadge plate={read.plate} size="xl" />
      {visit ? (
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-lg font-bold text-ink">
            {visit.driverName} · {materialName(visit.materialId)}
          </p>
          <p className="text-ink-muted">{details.join(' · ')}</p>
          {visit.weighbridgeId && (
            <p className="font-semibold text-primary-ink">
              {t('gate.answer.nextScale', { scale: scaleName(visit.weighbridgeId) })}
            </p>
          )}
        </div>
      ) : (
        <p className="text-lg font-semibold text-ink-muted">
          {t(visitLine(read, visit) === 'matched' ? 'gate.answer.visitMatched' : 'gate.answer.noVisit')}
        </p>
      )}
    </div>
  );
}

/** «Камера → шлагбаум: 0,8 с (норма ≤ 3 с)» — только для автоматического открытия, где это и есть обещание. */
function Reaction({ latencyMs }: { latencyMs: number }) {
  const t = useT();
  const f = useFormat();
  const ok = latencyMs <= LATENCY_TARGET_MS;
  return (
    <p className="flex flex-wrap items-center gap-2 text-ink">
      <span className="font-mono text-lg font-bold">
        {t('gate.answer.reaction', { value: f.number(latencyMs / 1000, 1) })}
      </span>
      <Badge
        tone={ok ? 'success' : 'warning'}
        icon={ok ? <CircleCheck aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
      >
        {t(ok ? 'gate.answer.reactionOk' : 'gate.answer.reactionSlow')}
      </Badge>
    </p>
  );
}

/** «Следующим ждём: 972 FL 09 — вызван на КПП 3 мин назад · Цемент навалом». */
function NextExpected({ visit }: { visit: VisitDTO | null }) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(10_000);
  const { materialName } = useBootstrap();
  if (!visit) return <p className="text-ink-muted">{t('gate.answer.nobodyExpected')}</p>;
  const when =
    visit.status === 'called' && visit.times.calledAt !== null
      ? t('gate.answer.nextCalled', { ago: f.relative(visit.times.calledAt, now) })
      : visit.status === 'arrived' && visit.queuePosition !== null
        ? t('gate.answer.nextParked', { position: visit.queuePosition })
        : visit.slotStart !== null && visit.slotEnd !== null
          ? t('gate.answer.nextSoon', { window: f.window(visit.slotStart, visit.slotEnd) })
          : null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-sm font-semibold uppercase tracking-wide text-ink-subtle">
        {t('gate.answer.next')}
      </span>
      <PlateBadge plate={visit.plate} size="md" />
      <span className="text-ink">{[when, materialName(visit.materialId)].filter(Boolean).join(' · ')}</span>
    </div>
  );
}

function LastPass({ read }: { read: PlateReadDTO }) {
  const t = useT();
  const f = useFormat();
  return (
    <p className="text-sm text-ink-muted">
      <span className="font-semibold">{t('gate.answer.last')}:</span>{' '}
      {t('gate.answer.lastLine', {
        plate: f.plate(read.plate),
        time: f.time(read.at),
        outcome: t(`gate.outcome.${readOutcome(read)}`),
      })}
    </p>
  );
}

export interface GateAnswerCardProps extends Omit<CheckDecisionProps, 'read'> {
  result: GateAnswerResult;
  barrier: BarrierState;
  /** Визит по чтению (для «кто у ворот»). */
  visit: VisitDTO | null;
  /** Кого ждём следующим (первый из «Кого ждём»). */
  next: VisitDTO | null;
  /** Полная задержка для чтений с веб-камеры этого компьютера, мс. */
  localLatencyMs: number | null;
}

export function GateAnswerCard({
  result,
  barrier,
  visit,
  next,
  localLatencyMs,
  ...check
}: GateAnswerCardProps) {
  const t = useT();
  const f = useFormat();
  const { answer, read } = result;
  const meta = ANSWER_META[answer];

  let body;
  if (answer === 'check' && read) {
    body = <CheckDecision key={read.id} read={read} {...check} />;
  } else if ((answer === 'pass' || answer === 'stop') && read) {
    body = (
      <AnswerFrame
        animationKey={read.id}
        tone={meta.tone}
        icon={meta.icon}
        word={t(`gate.answer.${answer}`)}
        reason={readReasonText(t, read)}
        aside={
          <>
            <BarrierPill state={barrier} />
            <span className="text-sm text-ink-subtle">
              {t('gate.answer.readAt', { time: f.time(read.at) })}
            </span>
          </>
        }
      >
        <WhoAtGate read={read} visit={visit} />
        {read.decision === 'auto_open' && <Reaction latencyMs={localLatencyMs ?? read.latencyMs} />}
      </AnswerFrame>
    );
  } else {
    body = (
      <AnswerFrame
        tone={meta.tone}
        icon={meta.icon}
        word={t('gate.answer.wait')}
        reason={t('gate.answer.nobody')}
        aside={<BarrierPill state={barrier} />}
      >
        <NextExpected visit={next} />
        {read && <LastPass read={read} />}
      </AnswerFrame>
    );
  }

  return (
    <section aria-label={t('gate.answer.title')} aria-live="polite">
      {body}
    </section>
  );
}
