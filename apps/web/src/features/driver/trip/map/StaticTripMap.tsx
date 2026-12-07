/**
 * Простая схема вместо карты — когда карта ещё грузится, у телефона нет WebGL или карта упала.
 * Маршрут рисуется SVG по тем же координатам (обводка, пройденное серым, остаток ярко), завод — пином,
 * своя машина — стрелкой. На территории — план въезда из генплана. Никаких плиток и сети.
 */
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import type { LonLat } from '@/features/map/geo/geodesy';
import { EntrancePlan } from '../../components/EntrancePlan';
import type { TripScene } from '../../model/tripScene';

const VIEW = 1000;
const PAD = 0.14;

interface Projection {
  readonly toXY: (p: LonLat) => [number, number];
  readonly width: number;
  readonly height: number;
}

/** Равнопромежуточная проекция вокруг середины (на сотни км искажение незаметно глазу). */
function project(points: readonly LonLat[]): Projection | null {
  if (points.length < 2) return null;
  const lat0 = (points.reduce((s, p) => s + p[1], 0) / points.length) * (Math.PI / 180);
  const kx = Math.cos(lat0);
  const xs = points.map((p) => p[0] * kx);
  const ys = points.map((p) => -p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const scale = (VIEW * (1 - 2 * PAD)) / span;
  const width = (maxX - minX) * scale + VIEW * 2 * PAD;
  const height = (maxY - minY) * scale + VIEW * 2 * PAD;
  return {
    toXY: (p) => [(p[0] * kx - minX) * scale + VIEW * PAD, (-p[1] - minY) * scale + VIEW * PAD],
    width,
    height,
  };
}

const pointsAttr = (line: readonly LonLat[], toXY: Projection['toXY']) => line.map((p) => toXY(p).join(',')).join(' ');

function RouteSketch({ scene, gate }: { scene: TripScene; gate: LonLat }) {
  const all = [...(scene.route ?? []), gate, ...(scene.truck ? [scene.truck.at] : [])];
  const proj = project(all);
  if (!proj) return null;
  const { toXY, width, height } = proj;
  const [gx, gy] = toXY(gate);
  const truck = scene.truck ? toXY(scene.truck.at) : null;
  const unit = Math.max(width, height) / VIEW;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" className="size-full" aria-hidden="true">
      {scene.route && (
        <polyline points={pointsAttr(scene.route, toXY)} fill="none" stroke="#FFFFFF" strokeWidth={16 * unit} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {scene.passed && (
        <polyline points={pointsAttr(scene.passed, toXY)} fill="none" stroke="#98A2B3" strokeWidth={8 * unit} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {scene.ahead && (
        <polyline points={pointsAttr(scene.ahead, toXY)} fill="none" stroke="var(--color-primary)" strokeWidth={9 * unit} strokeLinecap="round" strokeLinejoin="round" />
      )}
      <circle cx={gx} cy={gy} r={18 * unit} fill="var(--color-ink)" stroke="#FFFFFF" strokeWidth={5 * unit} />
      {truck && (
        <g transform={`translate(${truck[0]} ${truck[1]}) rotate(${scene.truck?.heading ?? 0}) scale(${unit})`}>
          <circle r="26" fill="var(--color-primary)" opacity="0.18" />
          <path d="M0 -18 L13 14 L0 7 L-13 14 Z" fill="var(--color-primary)" stroke="#FFFFFF" strokeWidth="4" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}

export interface StaticTripMapProps {
  readonly scene: TripScene;
  readonly gate: LonLat;
  readonly className?: string;
}

export function StaticTripMap({ scene, gate, className }: StaticTripMapProps) {
  const t = useT();
  const onSite = scene.camera === 'site' || scene.camera === 'plant';
  return (
    <div role="img" aria-label={t('driver.map.staticLabel')} className={cn('drv-static-map grid place-items-center overflow-hidden', className)}>
      {onSite ? (
        <div className="w-full max-w-md px-4 pb-[40%] pt-24">
          <EntrancePlan focus={scene.target?.kind === 'stall' || scene.target?.kind === 'parking' ? 'parking' : 'gate'} className="rounded-xl border border-line bg-surface" />
        </div>
      ) : (
        <div className="size-full px-6 pb-[45%] pt-24">
          <RouteSketch scene={scene} gate={gate} />
        </div>
      )}
    </div>
  );
}
