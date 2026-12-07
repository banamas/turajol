/**
 * Общие части плана въезда: цвета (токены темы — план читается и днём, и ночью), свойства слоя
 * и подпись с «ореолом» цвета земли, чтобы текст читался поверх дорог и линий.
 */
import type { Lang, SiteFeature } from '@tz/shared';
import type { EntrancePlan as Plan, PlanFocus, Vec } from '../model/entrancePlan';

export const C = {
  ground: 'var(--color-surface-2)',
  road: 'var(--color-line-strong)',
  lane: 'var(--color-line-strong)',
  building: 'var(--color-surface-3)',
  outline: 'var(--color-line-strong)',
  thin: 'var(--color-line)',
  text: 'var(--color-ink)',
  muted: 'var(--color-ink-muted)',
  here: 'var(--color-success)',
  hereSoft: 'var(--color-success-soft)',
  route: 'var(--color-primary)',
  barrier: 'var(--color-danger)',
} as const;

export interface LayerProps {
  plan: Plan;
  /** Метров в одном «пикселе дизайна». */
  px: number;
  focus: PlanFocus;
}

export function Label({
  at,
  px,
  children,
  size = 11,
  weight = 600,
  fill = C.text,
  anchor = 'middle',
}: {
  at: Vec;
  px: number;
  children: string;
  size?: number;
  weight?: number;
  fill?: string;
  anchor?: 'start' | 'middle' | 'end';
}) {
  // Обводка цветом фона под текстом — подпись читается поверх линий и дорог.
  return (
    <text
      x={at.x}
      y={at.y}
      fontSize={size * px}
      fontWeight={weight}
      fill={fill}
      textAnchor={anchor}
      dominantBaseline="middle"
      stroke={C.ground}
      strokeWidth={3 * px}
      strokeLinejoin="round"
      paintOrder="stroke"
    >
      {children}
    </text>
  );
}

export function featureName(
  feature: SiteFeature,
  text: (name: Readonly<Record<Lang, string>>) => string,
): string | null {
  return feature.properties.name === null ? null : text(feature.properties.name);
}
