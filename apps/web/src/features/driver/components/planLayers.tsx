/** Слои плана въезда: земля и здания, стоянка, полосы КПП со шлагбаумами, маршрут по вызову. */
import { arrowHead, svgPoints } from '../model/entrancePlan';
import { C, type LayerProps } from './planParts';

/** Земля, ограждение, дороги, здания и весы. */
export function BaseLayer({ plan, px }: LayerProps) {
  return (
    <g>
      {plan.fence && (
        <polygon
          points={svgPoints(plan.fence.points)}
          fill="none"
          stroke={C.outline}
          strokeWidth={1 * px}
          strokeDasharray={`${4 * px} ${3 * px}`}
        />
      )}
      {plan.roads.map((road) => (
        <polyline
          key={road.id}
          points={svgPoints(road.points)}
          fill="none"
          stroke={C.road}
          strokeWidth={road.widthM}
          strokeLinejoin="round"
        />
      ))}
      {[...plan.buildings, ...(plan.gatehouse ? [plan.gatehouse] : [])].map((b) => (
        <polygon
          key={b.id}
          points={svgPoints(b.points)}
          fill={C.building}
          stroke={C.outline}
          strokeWidth={1 * px}
        />
      ))}
      {plan.scales.map((s) => (
        <polygon
          key={s.id}
          points={svgPoints(s.points)}
          fill={C.building}
          stroke={C.outline}
          strokeWidth={1 * px}
        />
      ))}
    </g>
  );
}

/** Стоянка и машино-места; на виде «стоянка» она подсвечена — водитель здесь. */
export function ParkingLayer({ plan, px, focus }: LayerProps) {
  if (!plan.parking) return null;
  const here = focus === 'parking';
  return (
    <g>
      <polygon
        points={svgPoints(plan.parking.points)}
        fill={here ? C.hereSoft : C.building}
        stroke={here ? C.here : C.outline}
        strokeWidth={(here ? 2 : 1) * px}
      />
      {plan.stalls.map((stall) => (
        <polygon
          key={stall.id}
          points={svgPoints(stall.points)}
          fill="none"
          stroke={C.thin}
          strokeWidth={0.5 * px}
        />
      ))}
    </g>
  );
}

/**
 * Полосы КПП (своя — цветом) и шлагбаумы поперёк полос. Камеру не рисуем: водителю она ничего
 * не подсказывает («номер камера узнает сама» сказано словами), а точка без подписи — шум.
 */
export function GateLayer({ plan, px }: LayerProps) {
  const lanes = [...plan.lanes].sort((a, b) => Number(a.mine) - Number(b.mine));
  return (
    <g>
      {lanes.map((lane) => (
        <polyline
          key={lane.id}
          points={svgPoints(lane.points)}
          fill="none"
          stroke={lane.mine ? C.route : C.lane}
          strokeOpacity={lane.mine ? 0.35 : 1}
          strokeWidth={lane.widthM}
          strokeLinejoin="round"
        />
      ))}
      {plan.barriers.map((b) => (
        <polyline
          key={b.id}
          points={svgPoints(b.points)}
          stroke={C.barrier}
          strokeWidth={2 * px}
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}

/** Маршрут по вызову: со стоянки в свою полосу и за шлагбаум. Пока ждёт — пунктиром. */
export function RouteLayer({ plan, px, focus }: LayerProps) {
  if (plan.route.length < 2) return null;
  const pending = focus === 'parking';
  return (
    <g opacity={pending ? 0.8 : 1}>
      <polyline
        points={svgPoints(plan.route)}
        fill="none"
        stroke={C.route}
        strokeWidth={3 * px}
        strokeLinejoin="round"
        strokeLinecap="round"
        strokeDasharray={pending ? `${5 * px} ${4 * px}` : undefined}
      />
      <polygon points={svgPoints(arrowHead(plan.route, 9 * px))} fill={C.route} />
    </g>
  );
}
