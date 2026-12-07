/**
 * Весовая (/scale). Наверху — одно крупное состояние платформы и табло веса (ScaleHero):
 * кто на весах, что делать, совпал ли вес с накладной; если вес не записывается (колесо на краю,
 * нет связи) — почему и что делать. Под ним — камера весовой и датчики платформы
 * (стоит ли машина целиком, стабилен ли вес), ниже — журнал взвешиваний (строка открывает итог
 * и талон), справа — очередь на весы.
 */
import type { AlertDTO, ScaleStateDTO, VisitDTO } from '@tz/shared';
import { Scale } from 'lucide-react';
import { useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useErrorMessage } from '@/lib/errors';
import { useT } from '@/lib/i18n';
import { Button, EmptyState, Segmented, Spinner } from '@/ui';
import { RecentWeighings } from './RecentWeighings';
import { usePreloadCameraPhotos } from '../gate/camera/framePreload';
import { ScaleCamera } from './ScaleCamera';
import { ScaleHero } from './ScaleHero';
import { ScaleQueue } from './ScaleQueue';
import { ScaleSensorsPanel } from './sensors/ScaleSensorsPanel';
import { PrintPortal } from './ticket/PrintPortal';
import { WeighTicket } from './ticket/WeighTicket';
import { usePlatformEdge } from './usePlatformEdge';
import { useLiveScale, useScaleActions, useScaleData, useScaleVisits, type ScaleActions } from './useScale';
import { useScaleAlerts } from './useScaleAlerts';
import { WeighingResult } from './WeighingResult';

/** Состояние платформы, камера и датчики — с общим ответом «стоит ли машина целиком». */
function PlatformBlock({
  scaleId,
  state,
  visit,
  openAlerts,
  actions,
  onPrint,
}: {
  scaleId: string;
  state: ScaleStateDTO;
  visit: VisitDTO | undefined;
  /** Нерешённые тревоги этих весов из ответа сервера. */
  openAlerts: readonly AlertDTO[] | undefined;
  actions: ScaleActions;
  onPrint: (visit: VisitDTO) => void;
}) {
  const alerts = useScaleAlerts(scaleId, openAlerts);
  const edge = usePlatformEdge(state, alerts.beam);
  return (
    <>
      <ScaleHero
        state={state}
        visit={visit}
        actions={actions}
        edge={edge}
        alerts={alerts}
        onPrint={onPrint}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ScaleCamera scaleId={scaleId} state={state} visit={visit} />
        <ScaleSensorsPanel state={state} edge={edge} />
      </div>
    </>
  );
}

export interface ScaleScreenProps {
  scaleId: string;
  onSelectScale: (scaleId: string) => void;
}

export function ScaleScreen({ scaleId, onSelectScale }: ScaleScreenProps) {
  const t = useT();
  const describeError = useErrorMessage();
  // Фото для камеры весовой — заранее: кадр следующей машины не мигает чёрным.
  usePreloadCameraPhotos();
  const { scales, scaleName } = useBootstrap();
  const query = useScaleData(scaleId);
  const live = useLiveScale(scaleId, query.data?.state);
  const visits = useScaleVisits(scaleId, query.data);
  const actions = useScaleActions(scaleId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [ticket, setTicket] = useState<VisitDTO | null>(null);

  if (query.isPending) {
    return (
      <div className="grid flex-1 place-items-center py-24 text-primary">
        <Spinner size="lg" label={t('common.state.loading')} />
      </div>
    );
  }
  if (query.isError) {
    return (
      <EmptyState
        size="lg"
        icon={Scale}
        title={t('scale.loadError')}
        description={describeError(query.error)}
        action={<Button onClick={() => void query.refetch()}>{t('common.actions.retry')}</Button>}
      />
    );
  }

  const state = live ?? query.data.state;
  const selected = selectedId ? visits.recent.find((visit) => visit.id === selectedId) : undefined;
  const current = state.visitId ? visits.byId.get(state.visitId) : undefined;

  return (
    <div className="mx-auto grid w-full max-w-[1920px] flex-1 gap-4 p-4 xl:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold">{scaleName(scaleId)}</h1>
          {scales.length > 1 && (
            <Segmented
              label={t('scale.select')}
              value={scaleId}
              onChange={onSelectScale}
              options={scales.map((scale) => ({ value: scale.id, label: scaleName(scale.id) }))}
            />
          )}
        </div>
        <PlatformBlock
          scaleId={scaleId}
          state={state}
          visit={current}
          openAlerts={query.data.alerts}
          actions={actions}
          onPrint={setTicket}
        />
        {selected && (
          <WeighingResult visit={selected} onPrint={setTicket} onClose={() => setSelectedId(null)} />
        )}
        <RecentWeighings
          visits={visits.recent}
          selectedId={selected?.id ?? null}
          onSelect={(id) => setSelectedId((currentId) => (currentId === id ? null : id))}
          onPrint={setTicket}
        />
      </div>
      <aside className="flex min-w-0 flex-col gap-4">
        <ScaleQueue queue={query.data.queue} state={state} actions={actions} />
      </aside>
      {ticket && (
        <PrintPortal onDone={() => setTicket(null)}>
          <WeighTicket visit={ticket} scaleId={scaleId} />
        </PrintPortal>
      )}
    </div>
  );
}
