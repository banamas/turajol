/**
 * Режим «Камеры КПП» — как ANPR-просмотрщик: слева большое окно камеры номеров с кадром события,
 * справа — вырезанный номер с результатом и окно обзорной камеры подъезда.
 * В демо кадры — реальные фото (номер визита наложен), на заводе — снимки ANPR-камер (snapshot.kind 'url').
 */
import type { PlateReadDTO, VisitDTO } from '@tz/shared';
import { useMemo } from 'react';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { isCameraNight, snapshotSource } from './frameSource';
import { GateFeed } from './GateFeed';
import { OverviewTile } from './OverviewTile';
import { RecognitionPanel } from './RecognitionPanel';
import { useAuthorizedSource } from './useAuthorizedSource';

export interface CctvViewProps {
  /** Чтение, о котором ответ поста (для «Ждать» — последний проезд). */
  read: PlateReadDTO | null;
  /** Машина у ворот (ответ поста — не «Ждать»). */
  present: boolean;
  /** Машина чтения уже проехала (датчики полосы): кадр — стоп-кадр. */
  passed: boolean;
  approaching: VisitDTO | null;
  localSnapshot: string | null;
}

export function CctvView({ read, present, passed, approaching, localSnapshot }: CctvViewProps) {
  const f = useFormat();
  const now = usePlantNow(60_000);
  const snapshot = useMemo(() => (read ? snapshotSource(read.snapshot, read.plate) : null), [read]);
  const { source, pending, failure } = useAuthorizedSource(snapshot);
  // Обзорная камера — в том же режиме, что и камера номеров; без демо-снимка — по времени завода.
  const night = read?.snapshot?.kind === 'demo' ? read.snapshot.night : isCameraNight(now, f.utcOffsetMin);
  return (
    <div className="@container">
      <div className="grid gap-3 @3xl:grid-cols-[minmax(0,1fr)_minmax(250px,33%)]">
        <GateFeed
          read={read}
          source={source}
          pending={pending}
          failure={failure}
          present={present}
          passed={passed}
        />
        <div className="grid content-start gap-3 @xl:@max-3xl:grid-cols-2">
          <RecognitionPanel
            read={read}
            source={source}
            failure={failure}
            present={present}
            localSnapshot={localSnapshot}
          />
          <OverviewTile approaching={approaching} lastPlate={read?.plate ?? null} night={night} />
        </div>
      </div>
    </div>
  );
}
