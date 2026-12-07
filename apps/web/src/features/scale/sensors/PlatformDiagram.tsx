/**
 * Схема платформы сверху в настоящих пропорциях (18 × 3,4 м), как на мнемосхеме весового терминала:
 * два модуля по 9 м, тензодатчики с живой нагрузкой, ИК-лучи у торцов (зелёный пунктир — свободен,
 * красная линия — перекрыт), светофоры въезда и выезда и «след» машины по центру нагрузки.
 * Колесо на краю (подтверждено): у перекрытого торца — красная пульсирующая зона и колёса на луче,
 * по центру машины — что сделать водителю («→ Проехать вперёд» / «← Сдать назад»).
 * Геометрия — в SVG, подписи — HTML поверх: при любой ширине экрана текст остаётся читаемым.
 */
import type { ScaleSensorsDTO } from '@tz/shared';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useId } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import type { PlatformEdge } from '../usePlatformEdge';
import {
  footprintM,
  loadCells,
  loadCenterM,
  MODULE_JOINTS_M,
  PLATFORM_LENGTH_M,
  PLATFORM_WIDTH_M,
  type LoadCell,
} from './platform';

/** Единиц SVG на метр и поля вокруг платформы (под светофоры и стойки лучей), м. */
const PX = 40;
const MARGIN_X = 2.6;
const MARGIN_Y = 1.3;
const TOTAL_W = PLATFORM_LENGTH_M + MARGIN_X * 2;
const TOTAL_H = PLATFORM_WIDTH_M + MARGIN_Y * 2;
const CELL_EDGE_M = 0.42;
const TRUCK_WIDTH_M = 2.5;
const CAB_LENGTH_M = 2.4;
/** Колесо сдвоенной оси сверху: длина и ширина, м; на сколько от края следа — ось, м. */
const WHEEL_LENGTH_M = 1.05;
const WHEEL_WIDTH_M = 0.5;
const AXLE_INSET_M = 0.8;
/** Зона у перекрытого торца: сколько захватывает подъезд и платформу, м. */
const EDGE_ZONE_M = 1.6;

/** Номинальная нагрузка на датчик для заливки: 60-тонная платформа на шести датчиках. */
const CELL_NOMINAL_KG = 10_000;

const CLEAR = '#22C55E';
const BLOCKED = '#F43F5E';
const LOAD = '#38BDF8';

const sx = (xM: number) => (MARGIN_X + xM) * PX;
const sy = (yM: number) => (MARGIN_Y + yM) * PX;
const pctX = (xM: number) => `${((MARGIN_X + xM) / TOTAL_W) * 100}%`;
const pctY = (yM: number) => `${((MARGIN_Y + yM) / TOTAL_H) * 100}%`;

function cellY(cell: LoadCell): number {
  return cell.side === 'left' ? CELL_EDGE_M : PLATFORM_WIDTH_M - CELL_EDGE_M;
}

/** Подпись крайних датчиков сдвигаем внутрь платформы, средних — по центру. */
function labelAnchor(cell: LoadCell): string {
  if (cell.xM < 2) return 'translate-x-[-10%]';
  if (cell.xM > PLATFORM_LENGTH_M - 2) return 'translate-x-[-90%]';
  return '-translate-x-1/2';
}

function Beam({ xM, blocked }: { xM: number; blocked: boolean }) {
  const top = -0.5;
  const bottom = PLATFORM_WIDTH_M + 0.5;
  return (
    <g>
      <line
        x1={sx(xM)}
        x2={sx(xM)}
        y1={sy(top)}
        y2={sy(bottom)}
        stroke={blocked ? BLOCKED : CLEAR}
        strokeWidth={blocked ? 4 : 2.5}
        strokeDasharray={blocked ? undefined : '7 6'}
        style={blocked ? { filter: `drop-shadow(0 0 4px ${BLOCKED})` } : undefined}
      />
      {[top, bottom].map((y) => (
        <rect key={y} x={sx(xM) - 6} y={sy(y) - 6} width={12} height={12} rx={2} fill="#94A3B8" />
      ))}
    </g>
  );
}

/** Красная пульсирующая зона у торца, где колесо стоит на луче. */
function EdgeZone({ xM }: { xM: number }) {
  const half = EDGE_ZONE_M / 2;
  return (
    <rect
      className="motion-safe:animate-pulse"
      x={sx(xM - half)}
      y={sy(-0.6)}
      width={EDGE_ZONE_M * PX}
      height={(PLATFORM_WIDTH_M + 1.2) * PX}
      rx={8}
      fill={BLOCKED}
      fillOpacity={0.22}
      stroke={BLOCKED}
      strokeOpacity={0.7}
      strokeWidth={2}
      strokeDasharray="6 5"
    />
  );
}

/** Пара колёс оси на краю следа машины — красные, потому что стоят на перекрытом луче. */
function EdgeWheels({ xM }: { xM: number }) {
  const top = (PLATFORM_WIDTH_M - TRUCK_WIDTH_M) / 2 - WHEEL_WIDTH_M * 0.25;
  const bottom = (PLATFORM_WIDTH_M + TRUCK_WIDTH_M) / 2 - WHEEL_WIDTH_M * 0.75;
  return (
    <g>
      {[top, bottom].map((y) => (
        <rect
          key={y}
          x={sx(xM - WHEEL_LENGTH_M / 2)}
          y={sy(y)}
          width={WHEEL_LENGTH_M * PX}
          height={WHEEL_WIDTH_M * PX}
          rx={5}
          fill="#0B1220"
          stroke={BLOCKED}
          strokeWidth={3}
        />
      ))}
    </g>
  );
}

function Light({ xM, lit }: { xM: number; lit: 'red' | 'green' }) {
  const w = 0.7 * PX;
  const h = 1.5 * PX;
  const x = sx(xM) - w / 2;
  const y = sy(PLATFORM_WIDTH_M / 2) - h / 2;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={6} fill="#020617" stroke="#334155" strokeWidth={2} />
      <circle cx={x + w / 2} cy={y + h * 0.3} r={9} fill={lit === 'red' ? '#EF4444' : '#3F3F46'} />
      <circle cx={x + w / 2} cy={y + h * 0.7} r={9} fill={lit === 'green' ? '#22C55E' : '#3F3F46'} />
    </g>
  );
}

export interface PlatformDiagramProps {
  sensors: ScaleSensorsDTO;
  /** Фраза-смысл для экранного диктора. */
  meaning: string;
  /** Колесо на краю (подтверждено) и куда сдвинуться водителю. */
  edge: PlatformEdge;
}

export function PlatformDiagram({ sensors, meaning, edge }: PlatformDiagramProps) {
  const t = useT();
  const f = useFormat();
  const patternId = `steel-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const cells = loadCells(sensors.cellsKg);
  const footprint = footprintM(loadCenterM(cells), sensors);
  const entryEdge = edge.held && sensors.entryBeamBlocked;
  const exitEdge = edge.held && sensors.exitBeamBlocked;
  const MoveIcon = edge.move === 'back' ? ArrowLeft : ArrowRight;
  return (
    <div
      role="img"
      aria-label={t('scale.sensors.diagramLabel', { meaning })}
      className="relative w-full overflow-hidden rounded-xl bg-navy-950"
      style={{ aspectRatio: `${TOTAL_W} / ${TOTAL_H}` }}
    >
      <svg
        viewBox={`0 0 ${TOTAL_W * PX} ${TOTAL_H * PX}`}
        className="absolute inset-0 size-full"
        aria-hidden="true"
      >
        <defs>
          {/* Рифлёный стальной лист платформы. */}
          <pattern
            id={patternId}
            width={14}
            height={14}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width={14} height={14} fill="#1E2B3C" />
            <rect x={2} y={5} width={8} height={2.4} rx={1.2} fill="#2A3B51" />
          </pattern>
        </defs>
        {/* Бетонные подъезды к платформе. */}
        <rect x={0} y={sy(0.15)} width={sx(0)} height={(PLATFORM_WIDTH_M - 0.3) * PX} fill="#162133" />
        <rect
          x={sx(PLATFORM_LENGTH_M)}
          y={sy(0.15)}
          width={MARGIN_X * PX}
          height={(PLATFORM_WIDTH_M - 0.3) * PX}
          fill="#162133"
        />
        <rect
          x={sx(0)}
          y={sy(0)}
          width={PLATFORM_LENGTH_M * PX}
          height={PLATFORM_WIDTH_M * PX}
          fill={`url(#${patternId})`}
          stroke="#475569"
          strokeWidth={2}
        />
        {MODULE_JOINTS_M.map((x) => (
          <line
            key={x}
            x1={sx(x)}
            x2={sx(x)}
            y1={sy(0)}
            y2={sy(PLATFORM_WIDTH_M)}
            stroke="#0B1220"
            strokeWidth={3}
          />
        ))}
        {footprint && (
          <g>
            <rect
              x={sx(footprint[0])}
              y={sy((PLATFORM_WIDTH_M - TRUCK_WIDTH_M) / 2)}
              width={(footprint[1] - footprint[0]) * PX}
              height={TRUCK_WIDTH_M * PX}
              rx={10}
              fill={`${LOAD}1f`}
              stroke={LOAD}
              strokeWidth={2}
              strokeDasharray="10 6"
            />
            {/* Кабина — впереди, со стороны выезда. */}
            <rect
              x={sx(footprint[1] - CAB_LENGTH_M)}
              y={sy((PLATFORM_WIDTH_M - TRUCK_WIDTH_M) / 2 + 0.15)}
              width={(CAB_LENGTH_M - 0.15) * PX}
              height={(TRUCK_WIDTH_M - 0.3) * PX}
              rx={8}
              fill={`${LOAD}40`}
            />
          </g>
        )}
        {entryEdge && <EdgeZone xM={0.15} />}
        {exitEdge && <EdgeZone xM={PLATFORM_LENGTH_M - 0.15} />}
        {footprint && entryEdge && <EdgeWheels xM={footprint[0] + AXLE_INSET_M} />}
        {footprint && exitEdge && <EdgeWheels xM={footprint[1] - AXLE_INSET_M} />}
        {cells.map((cell) => (
          <circle
            key={cell.index}
            cx={sx(cell.xM)}
            cy={sy(cellY(cell))}
            r={11}
            fill={LOAD}
            fillOpacity={0.15 + 0.85 * Math.min(1, Math.max(0, cell.kg / CELL_NOMINAL_KG))}
            stroke="#7DD3FC"
            strokeWidth={2}
          />
        ))}
        <Beam xM={0.15} blocked={sensors.entryBeamBlocked} />
        <Beam xM={PLATFORM_LENGTH_M - 0.15} blocked={sensors.exitBeamBlocked} />
        <Light xM={-1.35} lit={sensors.lightEntry} />
        <Light xM={PLATFORM_LENGTH_M + 1.35} lit={sensors.lightExit} />
      </svg>
      {cells.map((cell) => (
        <span
          key={cell.index}
          aria-hidden="true"
          className={cn(
            'absolute whitespace-nowrap rounded bg-black/60 px-1 font-mono text-[11px] font-semibold leading-4 text-white tabular-nums @lg:text-xs',
            // Подписи — за кромкой платформы (сверху — левые датчики, снизу — правые),
            // у торцов прижаты внутрь, чтобы не наезжать на стойки лучей.
            cell.side === 'left' ? '-translate-y-[135%]' : 'translate-y-[35%]',
            labelAnchor(cell),
          )}
          style={{ left: pctX(cell.xM), top: pctY(cell.side === 'left' ? 0 : PLATFORM_WIDTH_M) }}
          title={t('scale.sensors.cellLabel', { n: String(cell.index + 1), kg: f.kg(cell.kg) })}
        >
          {f.kg(Math.round(cell.kg))}
        </span>
      ))}
      {footprint && edge.move && (
        // Что сделать водителю — по центру машины, крупно: это ответ, ради которого смотрят на схему.
        <span
          aria-hidden="true"
          className="absolute inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 whitespace-nowrap rounded-md bg-danger px-2 py-0.5 text-xs font-bold text-white shadow-lg @lg:text-sm [&_svg]:size-4"
          style={{ left: pctX((footprint[0] + footprint[1]) / 2), top: pctY(PLATFORM_WIDTH_M / 2) }}
        >
          {edge.move === 'back' && <MoveIcon />}
          {t(`scale.sensors.edgeMove.${edge.move}`)}
          {edge.move === 'forward' && <MoveIcon />}
        </span>
      )}
    </div>
  );
}
