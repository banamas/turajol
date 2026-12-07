/**
 * Въезд в промзону — настоящее фото: камера смотрит вдоль въезда, стрела перекрывает дорогу.
 * Стрела этого шлагбаума вырезана в отдельный слой и поворачивается вокруг оси на тумбе:
 * «Открыть» — стрела поднимается за время привода, «Закрыть» — опускается.
 * Поверх — подписи, как у камеры видеонаблюдения (время, имя), и
 * тревоги, которые охранник должен увидеть сразу: препятствие под стрелой, нет связи с контроллером.
 * Ночью (по времени завода) — ИК-вид, как у остальных камер КПП.
 */
import type { BarrierState, GateSensorsDTO } from '@tz/shared';
import { AlertTriangle, WifiOff } from 'lucide-react';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { BARRIER_META } from '../BarrierWidget';
import { CctvOsd } from '../camera/CctvOsd';
import { FilmGrain } from '../camera/FilmGrain';
import { isCameraNight } from '../camera/frameSource';
import { BARRIER_PHOTO as P } from './barrierPhoto';

const DAY_FILTER = 'saturate(0.86) contrast(1.06)';
/** Ночь, ИК-режим: ч/б. Въезд в свете прожектора КПП — светлее, чем дорога у обзорной камеры. */
const NIGHT_FILTER = 'grayscale(1) brightness(0.7) contrast(1.3)';
/** Светоотражающие полосы стрелы в ИК-подсветке горят ярче всего в кадре. */
const NIGHT_BOOM_FILTER = 'brightness(1.6) contrast(1.2)';

const pct = (value: number, of: number) => `${(value / of) * 100}%`;

export interface LaneSceneProps {
  barrier: BarrierState;
  sensors: GateSensorsDTO | null;
  obstacle: boolean;
}

export function LaneScene({ barrier, sensors, obstacle }: LaneSceneProps) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(60_000);
  const night = isCameraNight(now, f.utcOffsetMin);
  const raised = BARRIER_META[barrier].raised;
  const offline = sensors !== null && !sensors.controllerOnline;
  const photoBox = { top: `-${pct(P.view.y, P.view.height)}`, height: pct(P.height, P.view.height) };

  return (
    <div
      role="img"
      aria-label={t('gate.scene.aria', { state: t(`gate.barrier.state.${barrier}`) })}
      className="relative aspect-video overflow-hidden bg-navy-950"
    >
      {/* Фото целиком, сдвинутое так, чтобы в кадр 16:9 попала нужная полоса. */}
      <div
        className="absolute inset-x-0"
        style={{ ...photoBox, filter: night ? NIGHT_FILTER : DAY_FILTER }}
      >
        <img src={P.file} alt="" draggable={false} className="absolute inset-0 size-full select-none" />
        <img
          src={P.boomFile}
          alt=""
          draggable={false}
          className="absolute select-none transition-transform duration-[1600ms] ease-[cubic-bezier(0.45,0,0.25,1)] motion-reduce:transition-none"
          style={{
            left: pct(P.boom.x, P.width),
            top: pct(P.boom.y, P.height),
            width: pct(P.boom.width, P.width),
            height: pct(P.boom.height, P.height),
            transformOrigin: `${pct(P.pivot.x - P.boom.x, P.boom.width)} ${pct(P.pivot.y - P.boom.y, P.boom.height)}`,
            transform: `rotate(${raised ? P.raisedDeg : 0}deg)`,
            filter: night ? NIGHT_BOOM_FILTER : undefined,
          }}
        />
      </div>

      {/* Ночью — виньетка ИК-прожектора: края кадра темнее центра. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 75% 70% at 45% 62%, transparent 40%, rgb(0 0 0 / ${night ? 0.7 : 0.22}) 100%)`,
        }}
      />
      <FilmGrain mode={night ? 'night' : 'day'} />
      {offline && <div aria-hidden="true" className="absolute inset-0 bg-black/45" />}

      <CctvOsd name={t('gate.scene.name')} channel="" night={night} />

      {(obstacle || offline) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-end p-2.5">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[12px] font-bold uppercase tracking-wide text-white shadow',
              obstacle ? 'bg-[#d92d20]/90' : 'bg-[#b54708]/90',
            )}
          >
            {obstacle ? (
              <AlertTriangle aria-hidden="true" className="size-3.5" />
            ) : (
              <WifiOff aria-hidden="true" className="size-3.5" />
            )}
            {obstacle ? t('gate.scene.obstacle') : t('gate.scene.offline')}
          </span>
        </div>
      )}
    </div>
  );
}
