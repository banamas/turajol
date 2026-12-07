/**
 * Пост охраны КПП (/gate). Главный вопрос охранника — «кто передо мной и пускать ли его?» —
 * отвечает одна крупная карточка наверху: «Пропустить / Проверить / Не пускать / Ждать», кто и почему.
 * Над ней — неисправность полосы, если есть (препятствие под стрелой, нет связи со шлагбаумом).
 * Ниже — камеры (кадр события, вырезка номера, обзор подъезда), шлагбаум с датчиками полосы и ручной
 * ввод; справа — кого ждём; внизу — журнал проездов. Рассчитан на ноутбук охраны 1280–1920 px
 * и на окно внутри экрана жюри.
 */
import { formatPlate, type PlateReadDTO, type VisitDTO } from '@tz/shared';
import { Printer, ScanLine, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { useClock, usePlantNow } from '@/lib/store';
import { toast } from '@/lib/toast';
import { Button, ButtonLink, EmptyState, Spinner } from '@/ui';
import { CameraPanel } from './camera/CameraPanel';
import { usePreloadCameraPhotos } from './camera/framePreload';
import { ExpectedList } from './ExpectedList';
import { GateAnswerCard } from './GateAnswerCard';
import { gateAnswer, groupExpected } from './gateAnswer';
import { LaneAlert } from './lane/LaneAlert';
import { laneClearOfTruck } from './lane/gateSensors';
import { LanePanel } from './lane/LanePanel';
import { useReadPassed } from './lane/passTracking';
import { useLaneFault } from './lane/useLaneFault';
import { ManualEntryCard } from './ManualEntryCard';
import { ReadsLog } from './ReadsLog';
import { useGateActions, useGateState, type GateReadResult } from './useGate';
import { useKnownVisits, useReadTracking } from './useReadTracking';
import type { AcceptedPlate } from './webcam/useWebcamReader';
import { WalkInDialog } from './WalkInDialog';

interface WalkInRequest {
  plate: string;
  readId: string | null;
}

/**
 * Кто едет по подъездной дороге: первый вызванный, кроме машины, которая уже стоит у шлагбаума
 * (пока охранник её проверяет, визит ещё «вызван», но на подъезде её уже нет).
 */
function approachingVisit(called: readonly VisitDTO[], read: PlateReadDTO | null): VisitDTO | null {
  return called.find((visit) => visit.id !== read?.matchedVisitId && visit.plate !== read?.plate) ?? null;
}

function GateLoading() {
  const t = useT();
  return (
    <div className="grid flex-1 place-items-center py-24 text-primary">
      <Spinner size="lg" label={t('common.state.loading')} />
    </div>
  );
}

export function GateScreen({ gateId }: { gateId: string }) {
  const t = useT();
  const describeError = useErrorMessage();
  // Фото машин для камер — заранее: кадр новой машины не мигает чёрным, пока фото грузится.
  usePreloadCameraPhotos();
  const query = useGateState(gateId);
  const data = query.data;
  const tracking = useReadTracking(gateId, data?.state.lastRead ?? null);
  const visits = useKnownVisits(data?.expected);
  const [walkIn, setWalkIn] = useState<WalkInRequest | null>(null);
  // Раз в секунду: ответ «Пропустить» должен смениться на «Ждать», когда машина проехала.
  const now = usePlantNow(1_000);
  const speed = useClock()?.dto.speed ?? 1;

  const onResult = ({ read, visit }: GateReadResult) => {
    tracking.track(read);
    if (visit) visits.remember(visit);
  };
  const actions = useGateActions(gateId, onResult);
  // Старый сервер может не прислать датчики — тогда «нет данных», а не падение экрана.
  const sensors = query.data?.state.sensors ?? null;
  const lane = useLaneFault(sensors);
  // Машина последнего чтения уже проехала (по петле и лучу) — на камере стоп-кадр, а не REC, даже если
  // стрелу держит препятствие и ответ поста ещё «Пропустить». Экран открыли сразу после проезда — тоже
  // стоп-кадр (см. useReadPassed): undefined — данные поста ещё грузятся.
  const passed = useReadPassed(
    query.data ? query.data.state.lastRead : undefined,
    sensors,
    query.data?.state.barrier ?? 'closed',
    lane.obstacle,
  );

  const announcePass = (read: PlateReadDTO) => {
    const plate = formatPlate(read.plate);
    if (read.decision === 'auto_open') toast.success(t('gate.webcam.passAccepted', { plate }));
    else toast.warning(t('gate.webcam.passNeedsCheck', { plate }));
  };

  const handleWebcamPlate = (accepted: AcceptedPlate) => {
    actions.sendPlate.mutate(
      { raw: accepted.plate, confidence: accepted.confidence, source: 'webcam' },
      {
        onSuccess: ({ read }) =>
          tracking.rememberWebcam(read.id, {
            snapshot: accepted.snapshot,
            latencyMs: performance.now() - accepted.firstSeenAt,
          }),
      },
    );
  };
  const handleWebcamPass = (passCode: string) => {
    actions.sendPass.mutate(passCode, { onSuccess: ({ read }) => announcePass(read) });
  };

  if (query.isPending) return <GateLoading />;
  if (query.isError) {
    return (
      <EmptyState
        size="lg"
        icon={ScanLine}
        title={t('gate.loadError')}
        description={describeError(query.error)}
        action={<Button onClick={() => void query.refetch()}>{t('common.actions.retry')}</Button>}
      />
    );
  }

  const { state, expected, recentReads } = query.data;
  const pending = tracking.pending;
  const result = gateAnswer({
    pending,
    lastRead: state.lastRead,
    barrier: state.barrier,
    plantNow: now,
    speed,
    laneClear: laneClearOfTruck(sensors, lane.obstacle),
  });
  const read = result.read;
  const readVisit = read?.matchedVisitId ? (visits.byId.get(read.matchedVisitId) ?? null) : null;
  const expectedView = groupExpected(expected, now);
  const next = expectedView.called[0] ?? expectedView.arrived[0] ?? expectedView.soon[0] ?? null;

  return (
    <div className="mx-auto grid w-full max-w-[1920px] flex-1 gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]">
      <h1 className="sr-only">{t('gate.title')}</h1>
      <div className="flex min-w-0 flex-col gap-4">
        {lane.fault && <LaneAlert fault={lane.fault} />}
        <GateAnswerCard
          result={result}
          barrier={state.barrier}
          visit={readVisit}
          next={next}
          localLatencyMs={read ? (tracking.extras.get(read.id)?.latencyMs ?? null) : null}
          snapshot={pending ? (tracking.extras.get(pending.id)?.snapshot ?? null) : null}
          expected={expected}
          visitsById={visits.byId}
          actions={actions}
          onResolved={tracking.resolve}
          onWalkIn={(pendingRead) => setWalkIn({ plate: pendingRead.plate, readId: pendingRead.id })}
        />
        <CameraPanel
          read={read}
          // Машина проехала — кадр затемнён и подписан, иначе камера противоречила бы ответу «Ждать».
          present={result.answer !== 'wait'}
          // Машина уже за стрелой: кадр события остаётся (охранник и жюри видят номер), но это стоп-кадр.
          passed={passed && read !== null && read.id === state.lastRead?.id}
          approaching={approachingVisit(expectedView.called, read)}
          localSnapshot={read ? (tracking.extras.get(read.id)?.snapshot ?? null) : null}
          onWebcamPlate={handleWebcamPlate}
          onWebcamPass={handleWebcamPass}
        />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(300px,2fr)]">
          <LanePanel
            barrier={state.barrier}
            sensors={sensors}
            obstacle={lane.obstacle}
            pending={actions.barrier.isPending}
            onCommand={(action) => actions.barrier.mutate(action)}
          />
          <div className="flex min-w-0 flex-col gap-4">
            <ManualEntryCard actions={actions} />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                icon={<UserPlus aria-hidden="true" />}
                onClick={() => setWalkIn({ plate: '', readId: null })}
              >
                {t('gate.operator.walkIn')}
              </Button>
              <ButtonLink to="plates" variant="ghost" icon={<Printer aria-hidden="true" />}>
                {t('gate.plates.link')}
              </ButtonLink>
            </div>
          </div>
        </div>
        <ReadsLog reads={recentReads} />
      </div>

      <aside className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-4 xl:max-h-[calc(100dvh-6rem)]">
        <ExpectedList
          view={expectedView}
          now={now}
          admitting={actions.sendPlate.isPending}
          onAdmit={(plate) => actions.sendPlate.mutate({ raw: plate, confidence: 1, source: 'manual' })}
        />
      </aside>

      <WalkInDialog
        open={walkIn !== null}
        plate={walkIn?.plate ?? ''}
        readId={walkIn?.readId ?? null}
        actions={actions}
        onClose={() => setWalkIn(null)}
        onDone={(readId) => {
          if (readId) tracking.resolve(readId);
          setWalkIn(null);
        }}
      />
    </div>
  );
}
