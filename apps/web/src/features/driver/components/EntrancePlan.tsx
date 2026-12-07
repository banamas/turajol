/**
 * План въезда на завод — лёгкая SVG-схема из генплана (настоящие координаты, без карты и плиток).
 * Отвечает водителю на два вопроса: «где я стою» (стоянка подсвечена) и «куда ехать по вызову»
 * (маршрут со стоянки в свою полосу «По записи» и за шлагбаум). Масштабная линейка и север — как на плане.
 *
 * Единицы viewBox — метры, поэтому ширина дорог и полос настоящая; размеры текста и линий
 * пересчитываем из «пикселей при ширине 320» (px), чтобы на телефоне подписи были читаемыми.
 */
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import { arrowHead, svgPoints, type PlanFocus } from '../model/entrancePlan';
import { useEntrancePlan } from '../hooks/useEntrancePlan';
import { PlanLabels } from './PlanLabels';
import { BaseLayer, GateLayer, ParkingLayer, RouteLayer } from './planLayers';
import { C, Label, type LayerProps } from './planParts';

/** Ширина, под которую подобраны размеры подписей, CSS px. */
const DESIGN_WIDTH_PX = 320;

/** Масштабная линейка (внизу слева) и стрелка на север (вверху справа). */
function Furniture({ plan, px }: LayerProps) {
  const t = useT();
  const { view, scaleBarM, north } = plan;
  const left = view.x + 8 * px;
  const bottom = view.y + view.h - 8 * px;
  // Север может смотреть куда угодно — оставляем место под подпись «С» с любой стороны стрелки.
  const arrowCenter = { x: view.x + view.w - 22 * px, y: view.y + 26 * px };
  const r = 9 * px;
  const tip = { x: arrowCenter.x + north.x * r, y: arrowCenter.y + north.y * r };
  const tail = { x: arrowCenter.x - north.x * r, y: arrowCenter.y - north.y * r };
  return (
    <g>
      <polyline
        points={svgPoints([
          { x: left, y: bottom - 3 * px },
          { x: left, y: bottom },
          { x: left + scaleBarM, y: bottom },
          { x: left + scaleBarM, y: bottom - 3 * px },
        ])}
        fill="none"
        stroke={C.text}
        strokeWidth={1.5 * px}
      />
      <Label
        at={{ x: left + scaleBarM + 4 * px, y: bottom - 2 * px }}
        px={px}
        size={10}
        weight={600}
        anchor="start"
      >
        {t('driver.plan.metres', { m: scaleBarM })}
      </Label>
      <line x1={tail.x} y1={tail.y} x2={tip.x} y2={tip.y} stroke={C.text} strokeWidth={1.5 * px} />
      <polygon points={svgPoints(arrowHead([tail, tip], 5 * px))} fill={C.text} />
      <Label at={{ x: tip.x + north.x * 7 * px, y: tip.y + north.y * 7 * px }} px={px} size={10} weight={800}>
        {t('driver.plan.north')}
      </Label>
    </g>
  );
}

export interface EntrancePlanProps {
  focus: PlanFocus;
  className?: string;
}

export function EntrancePlan({ focus, className }: EntrancePlanProps) {
  const t = useT();
  const plan = useEntrancePlan(focus);
  if (plan === null) return null;
  const { view } = plan;
  const px = view.w / DESIGN_WIDTH_PX;
  const layer = { plan, px, focus };
  return (
    <svg
      viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
      role="img"
      aria-label={t('driver.plan.label')}
      className={cn('block h-auto w-full overflow-hidden', className)}
    >
      <rect x={view.x} y={view.y} width={view.w} height={view.h} fill={C.ground} />
      <BaseLayer {...layer} />
      <ParkingLayer {...layer} />
      <GateLayer {...layer} />
      <RouteLayer {...layer} />
      <PlanLabels {...layer} />
      <Furniture {...layer} />
    </svg>
  );
}
