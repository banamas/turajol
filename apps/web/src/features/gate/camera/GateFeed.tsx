/**
 * Главное окно камеры КПП «Камера ГРЗ · въезд»: кадр события распознавания с рамкой номера и
 * подписью «245 KZA 02 · 93 %». Машина уже за стрелой (по датчикам полосы) — кадр тот же, но с меткой
 * «Стоп-кадр» и временем кадра. Ответ поста сменился на «Ждать» — кадр затемнён и подписан «Машин на
 * въезде нет» (иначе камера противоречила бы ответу). Нет кадра (ввод вручную, QR) — так и пишем.
 * Снимок настоящей камеры удалён по сроку хранения или не загрузился — тёмное окно с объяснением,
 * а не «битая» картинка.
 */
import type { PlateReadDTO } from '@tz/shared';
import { useT, type TKey } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { CameraFrame } from './CameraFrame';
import { CctvOsd } from './CctvOsd';
import { detectionLabel, detectionTone } from './detection';
import { DetectionBox } from './DetectionBox';
import type { FrameSource } from './frameSource';
import { FrameMessage } from './FrameMessage';
import { frameViewport } from './frameView';
import { mapQuad, type Bounds } from './homography';
import type { FrameFailure } from './useAuthorizedSource';

/** Пока кадра нет — чёрное окно в формате камеры. */
const EMPTY_VIEW: Bounds = { x: 0, y: 0, width: 1920, height: 1080 };

/** Откуда чтение без кадра (cameraId чтения → подпись). */
const NO_FRAME: Readonly<Record<string, TKey>> = {
  manual: 'gate.camera.noFrame.manual',
  pass: 'gate.camera.noFrame.pass',
  webcam: 'gate.camera.noFrame.webcam',
};

export interface GateFeedProps {
  read: PlateReadDTO | null;
  source: FrameSource | null;
  /** Кадр ещё грузится с сервера. */
  pending: boolean;
  /** Снимок не получить: удалён по сроку хранения или не загрузился. */
  failure: FrameFailure | null;
  /** Машина у ворот (ответ поста — не «Ждать»). */
  present: boolean;
  /**
   * Машина уже проехала (петля и луч свободны, или стрелу держит препятствие): кадр события ещё виден,
   * но помечен «Стоп-кадр» с временем кадра — не REC с идущими часами, будто она всё ещё под стрелой.
   */
  passed?: boolean;
}

export function GateFeed({ read, source, pending, failure, present, passed = false }: GateFeedProps) {
  const t = useT();
  const f = useFormat();
  const view = source ? frameViewport(source, source.quad) : EMPTY_VIEW;
  const quad = source?.quad ?? null;

  let message: { title: string; hint?: string } | null = null;
  if (!read) message = { title: t('gate.camera.noEvents'), hint: t('gate.camera.noEventsHint') };
  else if (!present)
    message = {
      title: t('gate.camera.gone'),
      hint: t('gate.camera.goneHint', { plate: f.plate(read.plate), time: f.timeWithSeconds(read.at) }),
    };
  else if (failure)
    message = {
      title: t(`gate.camera.frameMissing.${failure}`),
      hint: t(`gate.camera.frameMissing.${failure}Hint`),
    };
  else if (!source && !pending)
    message = { title: t(NO_FRAME[read.cameraId] ?? 'gate.camera.noFrame.other') };

  return (
    <CameraFrame
      source={source}
      view={view}
      label={
        read ? t('gate.camera.frameLabel', { plate: f.plate(read.plate) }) : t('gate.camera.frameEmptyLabel')
      }
      dimmed={!present && source !== null}
      className="rounded-xl"
      overlay={
        read && present && quad
          ? ({ toScreen, width }) => (
              <DetectionBox
                quad={mapQuad(toScreen, quad)}
                frameWidth={width}
                tone={detectionTone(read)}
                label={detectionLabel(f, read)}
              />
            )
          : undefined
      }
    >
      <CctvOsd
        name={t('gate.camera.main')}
        channel={t('gate.camera.channel', { number: '01' })}
        night={source?.night ?? false}
        // Машина проехала — на экране стоп-кадр события: время кадра, а не идущие часы.
        frozenAt={read && (!present || passed) ? read.at : undefined}
      />
      {message && <FrameMessage title={message.title} hint={message.hint} />}
    </CameraFrame>
  );
}
