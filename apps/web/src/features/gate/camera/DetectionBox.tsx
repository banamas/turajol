/**
 * Рамка распознанного номера поверх кадра (в пикселях экрана): цвет решения — зелёный «пропущен
 * автоматически», янтарный «проверка охраной», красный «нет записи / отказ», синий — номер на весах.
 * Подпись «245 KZA 02 · 93 %» — компактно, как в ANPR-просмотрщиках; над рамкой, а у верхнего края — под ней.
 */
import { quadBounds, type Quad } from './homography';

export type DetectionTone = 'success' | 'warning' | 'danger' | 'info';

/** Цвета рамки на видео: насыщенные, читаются и на светлом, и на тёмном кадре. */
const STROKE: Readonly<Record<DetectionTone, string>> = {
  success: '#22C55E',
  warning: '#FBBF24',
  danger: '#F43F5E',
  info: '#38BDF8',
};

/** Ширина символа моноширинной подписи 12 px — чтобы подпись не вылезала за кадр справа. */
const TAG_CHAR_PX = 7.4;
const TAG_HEIGHT_PX = 20;

export interface DetectionBoxProps {
  /** Углы номера в пикселях экрана. */
  quad: Quad;
  frameWidth: number;
  tone: DetectionTone;
  label: string;
}

export function DetectionBox({ quad, frameWidth, tone, label }: DetectionBoxProps) {
  const plate = quadBounds(quad);
  const pad = Math.max(4, plate.height * 0.3);
  const box = {
    left: plate.x - pad,
    top: plate.y - pad,
    width: plate.width + pad * 2,
    height: plate.height + pad * 2,
  };
  const tagWidth = label.length * TAG_CHAR_PX + 16;
  const tagLeft = Math.max(2, Math.min(box.left, frameWidth - tagWidth - 2));
  const above = box.top >= TAG_HEIGHT_PX + 4;
  const color = STROKE[tone];
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <div
        className="absolute rounded-[2px] border-2 shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
        style={{ ...box, borderColor: color }}
      />
      <div
        className="absolute whitespace-nowrap rounded-[3px] bg-black/75 pr-1.5 font-mono text-xs font-bold leading-5 text-white"
        style={{
          left: tagLeft,
          top: above ? box.top - TAG_HEIGHT_PX - 3 : box.top + box.height + 3,
          boxShadow: `inset 3px 0 0 ${color}`,
          paddingLeft: 8,
        }}
      >
        {label}
      </div>
    </div>
  );
}
