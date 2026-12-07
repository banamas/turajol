import type { ReactElement } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { boxOf, intersectBox } from '../model/entrancePlan';
import { C, featureName, Label, type LayerProps } from './planParts';

/** Подписи: «Вы здесь», стоянка, своя полоса, КПП, здания, «с трассы». */
export function PlanLabels({ plan, px, focus }: LayerProps) {
  const t = useT();
  const f = useFormat();
  const labels: ReactElement[] = [];

  if (plan.parking) {
    const parkingBox = boxOf(plan.parking.points);
    const visible = parkingBox === null ? null : intersectBox(parkingBox, plan.view);
    if (visible) {
      const center = { x: visible.x + visible.w / 2, y: visible.y + visible.h / 2 };
      if (focus === 'parking') {
        labels.push(
          <Label
            key="here"
            at={{ x: center.x, y: center.y - 8 * px }}
            px={px}
            size={14}
            weight={800}
            fill={C.text}
          >
            {t('driver.plan.youAreHere')}
          </Label>,
          <Label key="parking" at={{ x: center.x, y: center.y + 9 * px }} px={px} fill={C.muted}>
            {t('driver.plan.parking')}
          </Label>,
        );
      } else {
        labels.push(
          <Label key="parking" at={center} px={px} fill={C.muted}>
            {t('driver.plan.parking')}
          </Label>,
        );
      }
    }
  }

  const mine = plan.lanes.find((lane) => lane.mine);
  if (mine && focus === 'gate') {
    // Над своей полосой, между развилкой и шлагбаумом (линия шлагбаумов — начало координат плана, x = 0).
    const a = mine.points[1] ?? mine.points[0];
    const barrierX = 0;
    if (a) {
      labels.push(
        <Label
          key="lane"
          at={{ x: (a.x + barrierX) / 2, y: a.y - mine.widthM / 2 - 7 * px }}
          px={px}
          size={12}
          weight={800}
          fill={C.route}
        >
          {t('driver.plan.yourLane')}
        </Label>,
      );
    }
  }

  if (focus === 'gate') {
    // Чужие полосы подписаны мелко за шлагбаумом («Без записи», «Выезд»): видно, куда не вставать.
    for (const lane of plan.lanes) {
      const name = lane.mine ? null : featureName(lane.feature, f.text);
      const end = lane.points.at(-1);
      if (!name || !end) continue;
      labels.push(
        <Label
          key={lane.id}
          at={{ x: 4 * px, y: end.y }}
          px={px}
          size={9}
          weight={600}
          fill={C.muted}
          anchor="start"
        >
          {name}
        </Label>,
      );
    }
  }

  if (plan.gatehouse) {
    const name = featureName(plan.gatehouse.feature, f.text);
    const bottom = Math.max(...plan.gatehouse.points.map((p) => p.y));
    if (name) {
      labels.push(
        <Label key="gate" at={{ x: plan.gatehouse.center.x, y: bottom + 8 * px }} px={px} weight={700}>
          {name}
        </Label>,
      );
    }
  }

  for (const b of plan.buildings) {
    const name = featureName(b.feature, f.text);
    if (!name) continue;
    const right = Math.max(...b.points.map((p) => p.x));
    labels.push(
      <Label
        key={b.id}
        at={{ x: right + 4 * px, y: b.center.y }}
        px={px}
        size={10}
        weight={500}
        fill={C.muted}
        anchor="start"
      >
        {name}
      </Label>,
    );
  }

  if (plan.roadEntry) {
    labels.push(
      <Label
        key="highway"
        at={{ x: plan.roadEntry.x + 4 * px, y: plan.roadEntry.y + 12 * px }}
        px={px}
        size={10}
        weight={500}
        fill={C.muted}
        anchor="start"
      >
        {`← ${t('driver.plan.fromHighway')}`}
      </Label>,
    );
  }
  return <g>{labels}</g>;
}
