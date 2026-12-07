/**
 * Кадр камеры: реальное фото (или снимок ANPR-камеры) в окне 16:9, номер визита наложен
 * перспективой, сверху — ночной ИК-вид, шум матрицы, рамки распознавания и подписи камеры.
 *
 * Слои:
 *  1. FrameStage — фото и номер в пикселях фото; масштабируется одним transform под ширину окна;
 *  2. освещение (ночь: тёмное небо, пятно ИК-прожектора, виньетка) и шум — в пикселях экрана;
 *  3. overlay(toScreen) — рамки и подписи к объектам кадра (координаты фото → экрана);
 *  4. children — подписи камеры (время, канал, имя), они не масштабируются.
 * Кадр новой машины появляется, когда его фото уже декодировано (framePreload), — без чёрной вспышки.
 */
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { cn } from '@/ui';
import { PLATE_HEIGHT_MM, PLATE_WIDTH_MM } from '../plateGeometry';
import { FilmGrain } from './FilmGrain';
import { useSettledFrame } from './framePreload';
import type { FrameSource } from './frameSource';
import {
  applyHomography,
  multiply,
  quadCenter,
  quadWidth,
  rectToQuad,
  scaling,
  translation,
  type Bounds,
  type Mat3,
} from './homography';
import { PlateComposite } from './PlateComposite';
import { useElementWidth } from './useElementWidth';
import { usePlateTone } from './usePlateTone';

/** Видеонаблюдение днём: цвета чуть приглушены, контраст чуть выше, чем у фотоаппарата. */
const DAY_IMAGE_FILTER = 'saturate(0.86) contrast(1.06)';
/** Ночь, ИК-режим: ч/б, сцена тёмная, контраст высокий. */
const NIGHT_IMAGE_FILTER = 'grayscale(1) brightness(0.5) contrast(1.4)';

export interface FrameStageProps {
  source: FrameSource;
  /** Какая часть фото попадает в слой (пиксели фото). */
  region: Bounds;
  /** Перенос слоя в окно (transform-origin 0 0). */
  transform: string;
}

/** Фото и наложенный номер в пикселях фото; рисуется только участок region. */
export function FrameStage({ source, region, transform }: FrameStageProps) {
  const tone = usePlateTone(source.src, source.quad, source.night);
  const placement =
    source.plate && source.quad ? rectToQuad(PLATE_WIDTH_MM, PLATE_HEIGHT_MM, source.quad) : null;
  return (
    <div
      className="absolute left-0 top-0 origin-top-left overflow-hidden"
      style={{ width: region.width, height: region.height, transform }}
    >
      <img
        src={source.src}
        alt=""
        draggable={false}
        decoding="async"
        className="absolute max-w-none select-none"
        style={{
          left: -region.x,
          top: -region.y,
          width: source.width,
          height: source.height,
          filter: source.night ? NIGHT_IMAGE_FILTER : DAY_IMAGE_FILTER,
        }}
      />
      {placement && source.plate && source.quad && (
        <PlateComposite
          plate={source.plate}
          placement={multiply(translation(-region.x, -region.y), placement)}
          pxPerMm={quadWidth(source.quad) / PLATE_WIDTH_MM}
          tone={tone}
          night={source.night}
        />
      )}
    </div>
  );
}

/** Ночь: небо и дальний план тонут в темноте, у камеры — пятно ИК-прожектора. */
function NightLight({ focus }: { focus: { x: number; y: number } | null }) {
  const at = focus ? `${(focus.x * 100).toFixed(1)}% ${(focus.y * 100).toFixed(1)}%` : '50% 70%';
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to bottom, rgb(0 0 0 / 0.82) 0%, rgb(0 0 0 / 0.55) 30%, rgb(0 0 0 / 0.12) 58%, rgb(0 0 0 / 0) 70%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 mix-blend-screen"
        style={{ background: `radial-gradient(ellipse 55% 65% at ${at}, rgb(255 255 255 / 0.13), transparent 70%)` }}
      />
    </>
  );
}

/** Объектив: края кадра чуть темнее середины (ночью — заметно). */
function Vignette({ night }: { night: boolean }) {
  const edge = night ? 0.7 : 0.22;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{ background: `radial-gradient(ellipse 75% 75% at 50% 50%, transparent 55%, rgb(0 0 0 / ${edge}) 100%)` }}
    />
  );
}

export interface FrameOverlayContext {
  /** Пиксели фото → пиксели экрана внутри кадра. */
  toScreen: Mat3;
  width: number;
  height: number;
}

export interface CameraFrameProps {
  /** null — кадра нет (тёмный экран, подписи камеры остаются). */
  source: FrameSource | null;
  /** Какую часть фото показывает камера; формат окна — её пропорции. */
  view: Bounds;
  /** Описание кадра для экранного диктора. */
  label: string;
  /** Машины у ворот уже нет: кадр затемнён (последний кадр события). */
  dimmed?: boolean;
  overlay?: (context: FrameOverlayContext) => ReactNode;
  children?: ReactNode;
  className?: string;
}

export function CameraFrame({
  source: nextSource,
  view: nextView,
  label,
  dimmed = false,
  overlay: nextOverlay,
  children,
  className,
}: CameraFrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  // Новый кадр — когда его фото готово; до того прежний кадр целиком: фото, номер и рамка распознавания.
  const { source, view, overlay } = useSettledFrame(
    { source: nextSource, view: nextView, overlay: nextOverlay },
    nextSource?.src ?? null,
  );
  const width = useElementWidth(ref);
  const scale = width > 0 ? width / view.width : 0;
  const height = view.height * scale;
  const toScreen = multiply(scaling(scale), translation(-view.x, -view.y));
  const night = source?.night ?? false;
  const focus =
    source?.quad && width > 0
      ? (() => {
          const [x, y] = applyHomography(toScreen, quadCenter(source.quad));
          return { x: x / width, y: y / height };
        })()
      : null;
  return (
    <div
      ref={ref}
      role="img"
      aria-label={label}
      className={cn('relative isolate w-full overflow-hidden bg-[#050607]', className)}
      style={{ aspectRatio: `${view.width} / ${view.height}` }}
    >
      {source && scale > 0 && <FrameStage source={source} region={view} transform={`scale(${scale})`} />}
      {source && night && <NightLight focus={focus} />}
      {source && <Vignette night={night} />}
      <FilmGrain mode={night ? 'night' : 'day'} />
      {dimmed && <div aria-hidden="true" className="absolute inset-0 bg-black/60" />}
      {scale > 0 && overlay?.({ toScreen, width, height })}
      {children}
    </div>
  );
}
