/**
 * «Опаздываю»: одно нажатие — на сколько, и сразу итог с причиной и выбором «ОК / Выбрать другое».
 * Запись никогда не отменяется за опоздание (урок Курмангазы), а возможность поправить решение ИИ
 * снимает неприятие алгоритма (Dietvorst, 2018). Перенос, который ждёт диспетчера, новым окном
 * не называем: пока он не утверждён, за водителем прежнее окно.
 */
import { MINUTE, type VisitDTO } from '@tz/shared';
import { CalendarClock, Check } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { getPlantNow } from '@/lib/store';
import { useVisitAction, type ActionOutcome } from '../hooks/useVisitAction';
import { useWindowLabel } from '../hooks/useVisitView';
import { actionEcho } from '../lib/actionEcho';
import { delayOutcome, type DelayOutcome } from '../model/delayOutcome';
import { tidy } from '../lib/typography';
import { driverPaths } from '../routes';
import { DButton, DriverSheet, FactList, FactRow } from '../ui';

/** Варианты опоздания, мин; null — «Не знаю». */
const DELAY_OPTIONS: readonly (number | null)[] = [15, 30, 60, null];

type Phase =
  | { name: 'choose' }
  /** slotBefore — окно на момент нажатия: с ним сравниваем ответ сервера. */
  | { name: 'result'; outcome: ActionOutcome; slotBefore: number | null };

export interface DelaySheetProps {
  visit: VisitDTO;
  open: boolean;
  onClose: () => void;
}

function RescheduleButton({ onClose }: { onClose: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <DButton
      size="regular"
      block
      variant="secondary"
      icon={<CalendarClock />}
      onClick={() => {
        onClose();
        navigate(driverPaths.reschedule());
      }}
    >
      {t('driver.delay.other')}
    </DButton>
  );
}

function OutcomeBody({ result, windowOf }: { result: DelayOutcome; windowOf: (start: number) => string }) {
  const t = useT();
  switch (result.kind) {
    case 'moved':
      return (
        <>
          <FactList className="rounded-xl border border-line px-4 py-3">
            <FactRow label={t('driver.delay.newWindow')} strong>
              {windowOf(result.slotStart)}
            </FactRow>
          </FactList>
          {/* «Вы предупредили об опоздании» водитель только что сделал сам — повторять незачем. */}
          {result.reason !== null && result.reason !== 'delay_reported' && (
            <p>{tidy(t(`driver.reasons.${result.reason}`))}</p>
          )}
          <p className="text-ink-muted">{tidy(t('driver.delay.keepPlace'))}</p>
        </>
      );
    case 'awaiting':
      return <p>{tidy(t('driver.delay.awaiting', { window: windowOf(result.slotStart) }))}</p>;
    case 'kept':
      return <p>{tidy(t('driver.delay.pending', { window: windowOf(result.slotStart) }))}</p>;
    case 'standby':
      return <p>{t('driver.delay.standby')}</p>;
  }
}

function DelayResult({
  outcome,
  slotBefore,
  onClose,
}: {
  outcome: ActionOutcome;
  slotBefore: number | null;
  onClose: () => void;
}) {
  const t = useT();
  const { settings } = useBootstrap();
  const windowLabel = useWindowLabel();

  let body: ReactNode;
  let result: DelayOutcome | null = null;
  let earlyBonus = false;
  if (outcome.sent) {
    const { visit: updated, decision } = outcome.result;
    result = delayOutcome(slotBefore, updated, decision);
    // Причина «предупредили заранее» уже названа строкой решения — второй раз ту же фразу не повторяем.
    earlyBonus = updated.earlyReport && !(result.kind === 'moved' && result.reason === 'early_report');
    body = (
      <OutcomeBody
        result={result}
        windowOf={(start) => windowLabel(start, start + settings.slotMinutes * MINUTE, getPlantNow())}
      />
    );
  } else {
    body = <p>{t('driver.outbox.queuedBody')}</p>;
  }

  // Своё окно можно выбрать, когда окно сменилось или перенос ждёт диспетчера.
  const canPickOther = result?.kind === 'moved' || result?.kind === 'awaiting';
  return (
    <div className="flex flex-col gap-3 pb-2">
      {body}
      {earlyBonus && <p className="font-medium text-success-ink">{tidy(t('driver.delay.earlyBonus'))}</p>}
      <div className="mt-2 flex flex-col gap-2">
        <DButton block icon={<Check />} onClick={onClose}>
          {t('driver.delay.ok')}
        </DButton>
        {canPickOther && <RescheduleButton onClose={onClose} />}
      </div>
    </div>
  );
}

export function DelaySheet({ visit, open, onClose }: DelaySheetProps) {
  const t = useT();
  const action = useVisitAction();
  const [phase, setPhase] = useState<Phase>({ name: 'choose' });

  const close = () => {
    setPhase({ name: 'choose' });
    onClose();
  };

  // Лист могли закрыть снаружи (пришёл вызов, сменился этап) — в следующий раз он снова начинается с выбора.
  useEffect(() => {
    if (!open) setPhase({ name: 'choose' });
  }, [open]);

  const report = (minutes: number | null) => {
    const slotBefore = visit.slotStart;
    actionEcho.expect(visit.id);
    action.mutate(
      { kind: 'delay', visitId: visit.id, minutes },
      {
        onSuccess: (outcome) => {
          // Без связи ответ придёт позже — тогда его покажет тост, а не этот лист.
          if (!outcome.sent) actionEcho.cancel(visit.id);
          setPhase({ name: 'result', outcome, slotBefore });
        },
        onError: () => actionEcho.cancel(visit.id),
      },
    );
  };

  const choosing = phase.name === 'choose';
  return (
    <DriverSheet
      open={open}
      onClose={close}
      title={choosing ? t('driver.delay.title') : t('driver.actions.delay')}
      description={choosing ? t('driver.delay.lead') : undefined}
    >
      {phase.name === 'choose' ? (
        <div className="grid grid-cols-2 gap-2 pb-2">
          {DELAY_OPTIONS.map((minutes) => (
            <DButton
              key={minutes ?? 'unknown'}
              variant="secondary"
              className="d-num"
              loading={
                action.isPending && action.variables?.kind === 'delay' && action.variables.minutes === minutes
              }
              disabled={action.isPending}
              onClick={() => report(minutes)}
            >
              {minutes === null
                ? t('driver.delay.unknown')
                : t('driver.delay.minutes', { minutes: String(minutes) })}
            </DButton>
          ))}
        </div>
      ) : (
        <DelayResult outcome={phase.outcome} slotBefore={phase.slotBefore} onClose={close} />
      )}
    </DriverSheet>
  );
}
