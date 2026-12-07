/**
 * Табличка номера для печати в настоящих пропорциях 520×112 мм (в масштабе ширины листа).
 * Ширина задана в миллиметрах — на бумаге выходит ровно она; рисунок тот же, что у «кадра камеры» КПП.
 */
import { formatPlate } from '@tz/shared';
import { SvgPlate } from '../camera/SvgPlate';
import { PLATE_HEIGHT_MM, PLATE_WIDTH_MM } from '../plateGeometry';

/** Поле вокруг таблички в единицах рисунка (мм натуры) — чтобы рамка не обрезалась. */
const MARGIN = 4;

export interface PrintablePlateProps {
  plate: string;
  /** Ширина таблички на бумаге, мм. */
  widthMm: number;
}

export function PrintablePlate({ plate, widthMm }: PrintablePlateProps) {
  const scale = widthMm / PLATE_WIDTH_MM;
  return (
    <svg
      role="img"
      aria-label={formatPlate(plate)}
      viewBox={`${-MARGIN} ${-MARGIN} ${PLATE_WIDTH_MM + MARGIN * 2} ${PLATE_HEIGHT_MM + MARGIN * 2}`}
      style={{
        width: `${(PLATE_WIDTH_MM + MARGIN * 2) * scale}mm`,
        height: `${(PLATE_HEIGHT_MM + MARGIN * 2) * scale}mm`,
      }}
      className="block print-avoid-break"
    >
      <SvgPlate plate={plate} x={0} y={0} width={PLATE_WIDTH_MM} />
    </svg>
  );
}
