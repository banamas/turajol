/**
 * «Обзорная камера · подъезд»: подъездная дорога в степи. Когда к КПП едет вызванная машина того же
 * типа, что на фото (самосвал), — в кадре грузовик с её номером. Иначе — как у камеры номеров:
 * стоп-кадр, затемнённый и подписанный, а не выдуманная «живая» картинка. Номер цементовоза на
 * самосвале — подделка, которую видно сразу, поэтому чужому типу номер не подставляем.
 */
import { cameraPhoto, type VisitDTO } from '@tz/shared';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { CameraFrame } from './CameraFrame';
import { CctvOsd } from './CctvOsd';
import { overviewPlate, photoSource } from './frameSource';
import { frameViewport } from './frameView';

const OVERVIEW_PHOTO_ID = 'steppe-approach';

export interface OverviewTileProps {
  /** Машина, вызванная на КПП (едет по подъездной дороге); null — на подъезде никого. */
  approaching: VisitDTO | null;
  /** Номер машины, проехавшей к КПП последней (для затемнённого последнего кадра). */
  lastPlate: string | null;
  night: boolean;
}

export function OverviewTile({ approaching, lastPlate, night }: OverviewTileProps) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(10_000);
  const photo = cameraPhoto(OVERVIEW_PHOTO_ID);
  if (!photo) return null;
  // Тип последней проехавшей машины неизвестен — её номер на фото не накладываем, только в подписи.
  const livePlate = overviewPlate(photo, approaching);
  const source = photoSource(photo, livePlate, night);
  const view = frameViewport(photo, source.quad, { minPlateShare: 0, target: { x: 0.5, y: 0.6 } });
  const calledAt = approaching?.times.calledAt ?? null;
  let caption = lastPlate
    ? t('gate.camera.roadClearLast', { plate: f.plate(lastPlate) })
    : t('gate.camera.roadClear');
  if (approaching) {
    const plate = f.plate(approaching.plate);
    caption =
      calledAt !== null
        ? t('gate.camera.approaching', { plate, ago: f.relative(calledAt, now) })
        : t('gate.camera.approachingNow', { plate });
  }
  return (
    <section aria-label={t('gate.camera.overview')} className="overflow-hidden rounded-xl bg-navy-950">
      <CameraFrame
        source={source}
        view={view}
        label={t('gate.camera.overviewLabel')}
        dimmed={livePlate === null}
      >
        <CctvOsd
          name={t('gate.camera.overview')}
          channel={t('gate.camera.channel', { number: '02' })}
          night={night}
          size="sm"
          // Стоп-кадр: когда он снят, обзорная камера не знает — часы скрыты, а не идут.
          frozenAt={livePlate === null ? null : undefined}
        />
      </CameraFrame>
      <p className="truncate px-3 py-1.5 text-xs font-medium text-white/80">{caption}</p>
    </section>
  );
}
