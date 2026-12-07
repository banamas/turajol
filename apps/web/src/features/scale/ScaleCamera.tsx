/**
 * «Камера весовой»: пока платформа пустая — полоса весов с платформой (реальное фото); машина
 * заехала — кадр её передка с номером визита, тем же способом, что на КПП (фото + номер в перспективе).
 * Ночью — ИК-вид по времени завода. Весовщик видит, кто на весах, не выходя из будки.
 * Камера — отдельное устройство: при обрыве связи с весовым терминалом она по-прежнему видит машину
 * (стоит ли кто-то на платформе — по последнему показанию весов).
 */
import { cameraPhoto, frontPhotoFor, type ScaleStateDTO, type VisitDTO } from '@tz/shared';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { CameraFrame } from '../gate/camera/CameraFrame';
import { CctvOsd } from '../gate/camera/CctvOsd';
import { DetectionBox } from '../gate/camera/DetectionBox';
import { isCameraNight, photoSource } from '../gate/camera/frameSource';
import { frameViewport } from '../gate/camera/frameView';
import { mapQuad, type Bounds } from '../gate/camera/homography';
import { PhotoCredits } from '../gate/camera/PhotoCredits';
import { MIN_LOAD_KG } from './scalePhase';

const LANE_PHOTO_ID = 'weighbridge-lane';
/** Пустая полоса: нижняя часть фото — платформа, отбойники и очередь вдали, без неба. */
const LANE_VIEW: Bounds = { x: 0, y: 240, width: 1280, height: 720 };
/** Каналы видеорегистратора: 01–02 — КПП, дальше — весовые по порядку. */
const FIRST_SCALE_CHANNEL = 3;

export interface ScaleCameraProps {
  scaleId: string;
  state: ScaleStateDTO;
  visit: VisitDTO | undefined;
}

export function ScaleCamera({ scaleId, state, visit }: ScaleCameraProps) {
  const t = useT();
  const f = useFormat();
  const { scales, scaleName } = useBootstrap();
  const now = usePlantNow(60_000);
  const night = isCameraNight(now, f.utcOffsetMin);
  const plate = state.plate ?? visit?.plate ?? null;
  const onPlatform = plate !== null && state.kg >= MIN_LOAD_KG;
  const truckPhoto = onPlatform ? frontPhotoFor(visit?.vehicleType ?? 'dump_truck', plate) : null;
  const photo = truckPhoto ?? cameraPhoto(LANE_PHOTO_ID);
  if (!photo) return null;
  const source = photoSource(photo, onPlatform ? plate : null, night);
  const quad = source.quad;
  const view = truckPhoto ? frameViewport(photo, quad) : LANE_VIEW;
  const channel =
    FIRST_SCALE_CHANNEL +
    Math.max(
      0,
      scales.findIndex((scale) => scale.id === scaleId),
    );
  const platePretty = plate ? f.plate(plate) : '';
  return (
    <section
      aria-label={t('scale.camera.name', { scale: scaleName(scaleId) })}
      className="flex flex-col overflow-hidden rounded-2xl border border-line bg-navy-950 shadow-card"
    >
      <CameraFrame
        source={source}
        view={view}
        label={onPlatform ? t('scale.camera.label', { plate: platePretty }) : t('scale.camera.emptyLabel')}
        overlay={
          onPlatform && quad
            ? ({ toScreen, width }) => (
                <DetectionBox
                  quad={mapQuad(toScreen, quad)}
                  frameWidth={width}
                  tone="info"
                  label={platePretty}
                />
              )
            : undefined
        }
      >
        <CctvOsd
          name={t('scale.camera.name', { scale: scaleName(scaleId) })}
          channel={t('scale.camera.channel', { number: String(channel).padStart(2, '0') })}
          night={night}
        />
      </CameraFrame>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
        <p className="text-sm font-medium text-white/85">
          {onPlatform ? t('scale.camera.onPlatform', { plate: platePretty }) : t('scale.camera.empty')}
        </p>
        <PhotoCredits onDark />
      </div>
    </section>
  );
}
