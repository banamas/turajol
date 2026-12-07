/**
 * Номер визита, «впечатанный» в реальное фото: табличка 520×112 переносится на разметку номера
 * настоящей перспективой (CSS matrix3d из гомографии), а цепочка SVG-фильтров убирает эффект наклейки:
 *  1. грязь — неровное затемнение низкочастотным шумом (у каждой машины своё, по номеру);
 *  2. тон — белое поле и чёрные символы переводятся в цвета освещения на фото (plateTone.ts);
 *  3. зерно — шум матрицы размером около пикселя кадра;
 *  4. ночью — ч/б и ореол световозвращающей плёнки под ИК-прожектором;
 *  5. мягкость — размытие ≈ 0,6 пикселя кадра, как у оптики и сжатия JPEG.
 * Все размеры фильтров заданы в пикселях кадра и пересчитаны в миллиметры таблички.
 */
import { useId } from 'react';
import { PLATE_HEIGHT_MM, PLATE_WIDTH_MM } from '../plateGeometry';
import { toCssMatrix3d, type Mat3 } from './homography';
import type { PlateTone } from './plateTone';
import { KzPlateArt } from './SvgPlate';

/** Размытие в пикселях кадра: днём — оптика и JPEG, ночью ИК-кадр мягче. */
const BLUR_PX = { day: 0.6, night: 0.8 } as const;
/** Размер зерна в пикселях кадра и его сила. */
const GRAIN_PX = 1.1;
const GRAIN_AMOUNT = { day: 0.09, night: 0.16 } as const;
/** Насколько грязь темнит табличку (0..1). */
const DIRT_STRENGTH = 0.32;

function seedOf(text: string): number {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return h;
}

export interface PlateCompositeProps {
  plate: string;
  /** Перенос из миллиметров таблички в пиксели слоя, где лежит фото. */
  placement: Mat3;
  /** Сколько пикселей фото приходится на миллиметр таблички (по ширине номера на кадре). */
  pxPerMm: number;
  tone: PlateTone;
  night: boolean;
}

export function PlateComposite({ plate, placement, pxPerMm, tone, night }: PlateCompositeProps) {
  const filterId = `plate-look-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const mode = night ? 'night' : 'day';
  const mmPerPx = 1 / Math.max(pxPerMm, 1e-3);
  const seed = seedOf(plate);
  const grain = GRAIN_AMOUNT[mode];
  const channel = (i: 0 | 1 | 2) => ({
    type: 'linear' as const,
    slope: tone.white[i] - tone.black[i],
    intercept: tone.black[i],
  });
  // Ночью грязь почти не видна: ИК-прожектор «пересвечивает» плёнку номера.
  const dirt = night ? DIRT_STRENGTH * 0.3 : DIRT_STRENGTH;
  return (
    <svg
      aria-hidden="true"
      width={PLATE_WIDTH_MM}
      height={PLATE_HEIGHT_MM}
      viewBox={`0 0 ${PLATE_WIDTH_MM} ${PLATE_HEIGHT_MM}`}
      overflow="visible"
      className="pointer-events-none absolute left-0 top-0 origin-top-left"
      style={{ transform: toCssMatrix3d(placement) }}
    >
      <defs>
        <filter
          id={filterId}
          filterUnits="userSpaceOnUse"
          x={-30}
          y={-30}
          width={PLATE_WIDTH_MM + 60}
          height={PLATE_HEIGHT_MM + 60}
          colorInterpolationFilters="sRGB"
        >
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.05" numOctaves={3} seed={seed} result="dirtNoise" />
          <feColorMatrix
            in="dirtNoise"
            type="matrix"
            values={`${-dirt} 0 0 0 ${1 + dirt * 0.25}  ${-dirt} 0 0 0 ${1 + dirt * 0.22}  ${-dirt * 1.3} 0 0 0 ${1 + dirt * 0.2}  0 0 0 0 1`}
            result="dirt"
          />
          <feComposite in="SourceGraphic" in2="dirt" operator="arithmetic" k1={1} k2={0} k3={0} k4={0} result="dirty" />
          {night && <feColorMatrix in="dirty" type="saturate" values="0" result="mono" />}
          <feComponentTransfer in={night ? 'mono' : 'dirty'} result="toned">
            <feFuncR {...channel(0)} />
            <feFuncG {...channel(1)} />
            <feFuncB {...channel(2)} />
          </feComponentTransfer>
          <feTurbulence
            type="fractalNoise"
            baseFrequency={(1 / (GRAIN_PX * mmPerPx)).toFixed(4)}
            numOctaves={1}
            seed={seed + 11}
            result="grainNoise"
          />
          <feColorMatrix
            in="grainNoise"
            type="matrix"
            values="1 0 0 0 0  1 0 0 0 0  1 0 0 0 0  0 0 0 0 1"
            result="grain"
          />
          <feComposite in="toned" in2="grain" operator="arithmetic" k1={0} k2={1} k3={grain} k4={-grain / 2} result="grainy" />
          <feComposite in="grainy" in2="SourceAlpha" operator="in" result="clipped" />
          {night && (
            <>
              <feGaussianBlur in="clipped" stdDeviation={1.6 * mmPerPx} result="halo" />
              <feComponentTransfer in="halo" result="haloSoft">
                <feFuncA type="linear" slope={0.4} />
              </feComponentTransfer>
              <feMerge result="glowing">
                <feMergeNode in="haloSoft" />
                <feMergeNode in="clipped" />
              </feMerge>
            </>
          )}
          <feGaussianBlur in={night ? 'glowing' : 'clipped'} stdDeviation={BLUR_PX[mode] * mmPerPx} />
        </filter>
        <linearGradient id={`${filterId}-mud`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.45" stopColor="#5a4632" stopOpacity={0} />
          <stop offset="1" stopColor="#5a4632" stopOpacity={night ? 0.08 : 0.22} />
        </linearGradient>
      </defs>
      <g filter={`url(#${filterId})`}>
        <KzPlateArt plate={plate} />
        {/* Брызги из-под колёс оседают на нижней кромке. */}
        <rect
          width={PLATE_WIDTH_MM}
          height={PLATE_HEIGHT_MM}
          rx={6}
          fill={`url(#${filterId}-mud)`}
          style={{ mixBlendMode: 'multiply' }}
        />
      </g>
    </svg>
  );
}
