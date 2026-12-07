/**
 * Рядом с кадром — то, что ANPR-программа «вырезала»: выпрямленный номер с кадра, прочитанный текст
 * и уверенность. Рамка вырезки — цвета решения (как рамка на кадре). Для чтения веб-камерой показываем
 * её снимок, для ручного ввода и QR — что кадра нет.
 */
import type { PlateReadDTO } from '@tz/shared';
import { ImageOff } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { detectionTone } from './detection';
import type { DetectionTone } from './DetectionBox';
import type { FrameSource } from './frameSource';
import { PLATE_CROP_ASPECT, PlateCrop } from './PlateCrop';
import type { FrameFailure } from './useAuthorizedSource';

const RING: Readonly<Record<DetectionTone, string>> = {
  success: 'ring-[#22C55E]',
  warning: 'ring-[#FBBF24]',
  danger: 'ring-[#F43F5E]',
  info: 'ring-[#38BDF8]',
};

const BAR: Readonly<Record<DetectionTone, string>> = {
  success: 'bg-[#22C55E]',
  warning: 'bg-[#FBBF24]',
  danger: 'bg-[#F43F5E]',
  info: 'bg-[#38BDF8]',
};

function CropPlaceholder({ text }: { text: string }) {
  return (
    <div
      className="grid w-full place-items-center gap-1 rounded-md bg-white/5 p-2 text-center text-xs text-white/55"
      style={{ aspectRatio: PLATE_CROP_ASPECT }}
    >
      <ImageOff aria-hidden="true" className="size-5" />
      <span>{text}</span>
    </div>
  );
}

export interface RecognitionPanelProps {
  read: PlateReadDTO | null;
  source: FrameSource | null;
  /** Снимок камеры не получить (удалён по сроку хранения, не загрузился). */
  failure: FrameFailure | null;
  present: boolean;
  /** Снимок номера с веб-камеры этого компьютера (data URL), если чтение оттуда. */
  localSnapshot: string | null;
}

export function RecognitionPanel({ read, source, failure, present, localSnapshot }: RecognitionPanelProps) {
  const t = useT();
  const f = useFormat();
  const tone = read ? detectionTone(read) : 'info';

  let crop;
  if (!read) crop = <CropPlaceholder text={t('gate.camera.crop.empty')} />;
  else if (source?.quad)
    crop = (
      <PlateCrop
        source={source}
        label={t('gate.camera.crop.label', { plate: f.plate(read.plate) })}
        className={cn('rounded-md ring-2', RING[tone], !present && 'opacity-60')}
      />
    );
  else if (localSnapshot)
    crop = (
      <img
        src={localSnapshot}
        alt={t('gate.camera.crop.webcam')}
        className={cn('w-full rounded-md object-contain ring-2', RING[tone])}
        style={{ aspectRatio: PLATE_CROP_ASPECT }}
      />
    );
  else if (failure) crop = <CropPlaceholder text={t(`gate.camera.frameMissing.${failure}`)} />;
  else crop = <CropPlaceholder text={t('gate.camera.noFrame.other')} />;

  return (
    <section
      aria-label={t('gate.camera.crop.title')}
      className="@container flex flex-col gap-2.5 rounded-xl bg-navy-950 p-3 text-white"
    >
      <header className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wide text-white/60">
        <span>{t(present || !read ? 'gate.camera.crop.title' : 'gate.camera.crop.last')}</span>
        {read && <span className="font-mono normal-case tabular-nums">{f.timeWithSeconds(read.at)}</span>}
      </header>
      {crop}
      {read && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="whitespace-nowrap font-mono text-xl font-bold tracking-wider @xs:text-2xl">
              {f.plate(read.plate)}
            </span>
            <span className="whitespace-nowrap font-mono text-sm text-white/75">
              {t('gate.camera.crop.confidence', { value: f.percent(read.confidence * 100) })}
            </span>
          </div>
          <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={cn('h-full rounded-full', BAR[tone])}
              style={{ width: `${Math.round(read.confidence * 100)}%` }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
