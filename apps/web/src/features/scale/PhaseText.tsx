/**
 * Пояснение под главным состоянием весовой — одна-три строки простыми словами: что случилось,
 * что делать и что система уже сделала сама (DATA_PRINCIPLES §1, §5).
 *  - «Колесо на краю»: куда сдвинуться водителю и отправлена ли ему подсказка;
 *  - «Нет связи с весами»: что проверить, что будет с машиной на платформе, куда ушла очередь;
 *  - итоги взвешивания: цифры, сравнение с накладной и что делать дальше.
 */
import type { AlertDTO, ScaleStateDTO, VisitDTO } from '@tz/shared';
import { MessageSquareText, Route } from 'lucide-react';
import type { ReactNode } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { offlineTruckShown, type ScalePhase } from './scalePhase';
import type { ScaleAlerts } from './useScaleAlerts';
import type { EdgeMove, PlatformEdge } from './usePlatformEdge';
import { useResultText } from './useResultText';

/** Подсказка к «процессным» состояниям; у итогов, края платформы и обрыва связи — свой текст. */
const PHASE_HINT: Readonly<Partial<Record<ScalePhase, TKey>>> = {
  free: 'scale.phase.freeHint',
  unassigned: 'scale.phase.unassignedHint',
  driveOn: 'scale.phase.driveOnHint',
  weighing: 'scale.phase.weighingHint',
  stalled: 'scale.phase.stalledHint',
};

const DONE_SECOND: ReadonlySet<ScalePhase> = new Set(['doneOk', 'doneWarning', 'doneHold', 'doneNoWaybill']);

function paramString(alert: AlertDTO | null, key: string): string | null {
  const value = alert?.params[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Что система уже сделала сама — строка с иконкой, тише основного текста. */
function SystemNote({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-base text-ink-muted [&_svg]:mt-1 [&_svg]:size-4 [&_svg]:shrink-0">
      {icon}
      <span>{children}</span>
    </p>
  );
}

/** Колесо на краю: что сделать водителю, почему вес не пишется, ушла ли ему подсказка. */
function EdgeText({ edge, beamAlert }: { edge: PlatformEdge; beamAlert: AlertDTO | null }) {
  const t = useT();
  const f = useFormat();
  const beam = paramString(beamAlert, 'beam');
  const move: EdgeMove | null = edge.move ?? (beam === 'entry' ? 'forward' : beam === 'exit' ? 'back' : null);
  const notified = beamAlert !== null && beamAlert.params.driverNotified === true;
  return (
    <>
      <p className="font-bold">{t(`scale.phase.edgeMove.${move ?? 'any'}`)}</p>
      <p>{t('scale.phase.edgeHint')}</p>
      {notified && beamAlert && (
        <SystemNote icon={<MessageSquareText aria-hidden="true" />}>
          {t('scale.phase.edgeNotified', {
            time: f.time(beamAlert.at),
            hint: t(move === 'back' ? 'alerts.platform_beam.back' : 'alerts.platform_beam.forward'),
          })}
        </SystemNote>
      )}
    </>
  );
}

/** Нет связи: что проверить, что с машиной на платформе и куда ушла очередь. */
function OfflineText({
  state,
  visit,
  offlineAlert,
}: {
  state: ScaleStateDTO;
  visit: VisitDTO | undefined;
  offlineAlert: AlertDTO | null;
}) {
  const t = useT();
  const f = useFormat();
  const { scaleName } = useBootstrap();
  // Тот же ответ, что у карточки машины (ScaleHero): тревога сервера, а до неё — показание и записанный вес.
  const plate = offlineTruckShown(state, visit, offlineAlert ? offlineAlert.visitId : undefined)
    ? (paramString(offlineAlert, 'onPlatformPlate') ?? state.plate)
    : null;
  const target = paramString(offlineAlert, 'toScaleId');
  return (
    <>
      <p className="font-bold">{t('scale.phase.offlineHint')}</p>
      {plate && <p>{t('scale.phase.offlineOnPlatform', { plate: f.plate(plate) })}</p>}
      {offlineAlert && (
        <SystemNote icon={<Route aria-hidden="true" />}>
          {target
            ? t('scale.phase.offlineRerouted', { scale: scaleName(target) })
            : t('scale.phase.offlineNoReroute')}
        </SystemNote>
      )}
    </>
  );
}

export interface PhaseTextProps {
  phase: ScalePhase;
  state: ScaleStateDTO;
  visit: VisitDTO | undefined;
  edge: PlatformEdge;
  alerts: ScaleAlerts;
}

export function PhaseText({ phase, state, visit, edge, alerts }: PhaseTextProps) {
  const t = useT();
  const f = useFormat();
  const { material, pointName } = useBootstrap();
  const resultText = useResultText();

  if (phase === 'edge') return <EdgeText edge={edge} beamAlert={alerts.beam} />;
  if (phase === 'offline') return <OfflineText state={state} visit={visit} offlineAlert={alerts.offline} />;
  if (phase === 'doneFirst' && visit && visit.weights.firstKg !== null) {
    const pointId = material(visit.materialId)?.pointId;
    return (
      <p>
        {t(visit.direction === 'inbound' ? 'scale.phase.doneFirstInbound' : 'scale.phase.doneFirstOutbound', {
          kg: f.kg(visit.weights.firstKg),
          point: pointId ? pointName(pointId) : '—',
        })}
      </p>
    );
  }
  if (DONE_SECOND.has(phase) && visit) {
    const text = resultText(visit);
    const tail =
      phase === 'doneHold'
        ? t('scale.phase.holdHint')
        : phase === 'doneWarning'
          ? t('scale.phase.warningHint')
          : phase === 'doneNoWaybill'
            ? t('scale.phase.noWaybillHint')
            : null;
    return (
      <>
        <p className="font-semibold">{text?.numbers}</p>
        {text?.comparison && <p>{text.comparison}</p>}
        {(text?.cost || tail) && (
          <p className="font-semibold">{[text?.cost, tail].filter(Boolean).join(' ')}</p>
        )}
      </>
    );
  }
  const hint = phase === 'weighing' && state.stable ? 'scale.phase.stableHint' : PHASE_HINT[phase];
  return hint ? <p>{t(hint)}</p> : null;
}
