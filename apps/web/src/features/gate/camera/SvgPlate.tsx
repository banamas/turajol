/**
 * Казахстанский номер образца 2012 г. (520×112 мм) в SVG: белое поле, чёрная рамка, слева — флаг
 * (голубое полотнище, солнце, степной орёл, орнамент у древка) и «KZ», справа за разделителем — код
 * региона. Пропорции — из plateGeometry.ts. Один рисунок для кадра камеры (наложение на фото) и для
 * печатных табличек: печатная табличка совпадает с рамкой-подсказкой веб-камеры.
 *
 * Символы настоящих номеров узкие; у нас — Inter, сжатый по ширине одинаково для основной части
 * и региона (как один шрифт), чтобы текст влезал в поля.
 */
import { splitPlate } from '@/ui';
import {
  PLATE_CAP_SHARE,
  PLATE_FLAG_SHARE,
  PLATE_HEIGHT_MM,
  PLATE_REGION_SHARE,
  PLATE_WIDTH_MM,
} from '../plateGeometry';

/** Высота прописной буквы Inter в долях кегля. */
const INTER_CAP_HEIGHT_EM = 0.727;
/** Средняя ширина символа Inter Bold (цифры tnum, прописные) в долях кегля. */
const INTER_CHAR_WIDTH_EM = 0.66;
/** Сколько ширины поля может занять текст. */
const FIELD_FILL = 0.88;
/** Сильнее не сжимаем — иначе символы слипаются. */
const MIN_CONDENSE = 0.55;

const FONT_FAMILY = "'Inter Variable', Inter, Arial, sans-serif";

const W = PLATE_WIDTH_MM;
const H = PLATE_HEIGHT_MM;
const BORDER_INSET = 2.5;
const BORDER_WIDTH = 3;
const FLAG_FIELD = W * PLATE_FLAG_SHARE;
const REGION_FIELD = W * PLATE_REGION_SHARE;

const FLAG_BLUE = '#00AFCA';
const FLAG_GOLD = '#FEC50C';

/** Лучи солнца: 16 узких треугольников вокруг диска. */
function sunRays(cx: number, cy: number, r1: number, r2: number): string {
  const rays: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const da = Math.PI / 32;
    const p = (r: number, ang: number) => `${(cx + r * Math.cos(ang)).toFixed(2)},${(cy + r * Math.sin(ang)).toFixed(2)}`;
    rays.push(`M${p(r1, a - da)}L${p(r2, a)}L${p(r1, a + da)}Z`);
  }
  return rays.join('');
}

/** Флаг Казахстана 2:1 в прямоугольнике x, y, w (высота w/2). */
function KzFlag({ x, y, w }: { x: number; y: number; w: number }) {
  const h = w / 2;
  const sunX = x + w * 0.55;
  const sunY = y + h * 0.4;
  const ornament = x + w * 0.04;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={FLAG_BLUE} />
      {/* Орнамент у древка: столбик ромбов. */}
      {[0, 1, 2, 3, 4].map((i) => {
        const cy = y + h * (0.12 + i * 0.19);
        const s = h * 0.075;
        return (
          <path
            key={i}
            d={`M${ornament + s} ${cy - s}L${ornament + 2 * s} ${cy}L${ornament + s} ${cy + s}L${ornament} ${cy}Z`}
            fill={FLAG_GOLD}
          />
        );
      })}
      <circle cx={sunX} cy={sunY} r={h * 0.17} fill={FLAG_GOLD} />
      <path d={sunRays(sunX, sunY, h * 0.21, h * 0.3)} fill={FLAG_GOLD} />
      {/* Степной орёл: раскинутые крылья под солнцем. */}
      <path
        d={`M${sunX - w * 0.27} ${y + h * 0.72}
            Q${sunX - w * 0.12} ${y + h * 0.6} ${sunX} ${y + h * 0.74}
            Q${sunX + w * 0.12} ${y + h * 0.6} ${sunX + w * 0.27} ${y + h * 0.72}
            Q${sunX + w * 0.12} ${y + h * 0.86} ${sunX} ${y + h * 0.82}
            Q${sunX - w * 0.12} ${y + h * 0.86} ${sunX - w * 0.27} ${y + h * 0.72}Z`}
        fill={FLAG_GOLD}
      />
    </g>
  );
}

function naturalWidth(text: string, fontSize: number): number {
  return text.length * fontSize * INTER_CHAR_WIDTH_EM;
}

/** Рисунок таблички в миллиметрах натуры: (0,0)–(520,112). */
export function KzPlateArt({ plate }: { plate: string }) {
  const { main, region } = splitPlate(plate);
  const regionWidth = region ? REGION_FIELD : 0;
  const mainField = W - FLAG_FIELD - regionWidth;
  const fontSize = (H * PLATE_CAP_SHARE) / INTER_CAP_HEIGHT_EM;
  const baseline = (H + H * PLATE_CAP_SHARE) / 2;
  // Одинаковое сжатие для основной части и региона — как один узкий шрифт.
  const condense = Math.max(
    MIN_CONDENSE,
    Math.min(
      1,
      (mainField * FIELD_FILL) / naturalWidth(main, fontSize),
      region ? (regionWidth * FIELD_FILL) / naturalWidth(region, fontSize) : 1,
    ),
  );
  const kzSize = (H * 0.24) / INTER_CAP_HEIGHT_EM;
  const flagWidth = FLAG_FIELD * 0.7;
  return (
    <g fontFamily={FONT_FAMILY} fontWeight={700} style={{ fontFeatureSettings: "'tnum' 1" }}>
      <rect width={W} height={H} rx={6} fill="#ffffff" />
      <rect
        x={BORDER_INSET}
        y={BORDER_INSET}
        width={W - BORDER_INSET * 2}
        height={H - BORDER_INSET * 2}
        rx={4.5}
        fill="none"
        stroke="#000000"
        strokeWidth={BORDER_WIDTH}
      />
      <KzFlag x={(FLAG_FIELD - flagWidth) / 2 + 1.5} y={H * 0.15} w={flagWidth} />
      <text
        x={FLAG_FIELD / 2 + 1.5}
        y={H * 0.85}
        textAnchor="middle"
        fontSize={kzSize}
        fontWeight={800}
        textLength={naturalWidth('KZ', kzSize) * 0.85}
        lengthAdjust="spacingAndGlyphs"
        fill="#000000"
      >
        KZ
      </text>
      <text
        x={FLAG_FIELD + mainField / 2}
        y={baseline}
        textAnchor="middle"
        fontSize={fontSize}
        textLength={naturalWidth(main, fontSize) * condense}
        lengthAdjust="spacingAndGlyphs"
        fill="#000000"
      >
        {main}
      </text>
      {region && (
        <>
          <line
            x1={W - regionWidth}
            x2={W - regionWidth}
            y1={BORDER_INSET}
            y2={H - BORDER_INSET}
            stroke="#000000"
            strokeWidth={BORDER_WIDTH}
          />
          <text
            x={W - regionWidth / 2}
            y={baseline}
            textAnchor="middle"
            fontSize={fontSize}
            textLength={naturalWidth(region, fontSize) * condense}
            lengthAdjust="spacingAndGlyphs"
            fill="#000000"
          >
            {region}
          </text>
        </>
      )}
    </g>
  );
}

export interface SvgPlateProps {
  plate: string;
  x: number;
  y: number;
  width: number;
}

/** Табличка внутри чужого SVG: левый верхний угол (x, y) и ширина в единицах этого SVG. */
export function SvgPlate({ plate, x, y, width }: SvgPlateProps) {
  return (
    <g aria-hidden="true" transform={`translate(${x} ${y}) scale(${width / W})`}>
      <KzPlateArt plate={plate} />
    </g>
  );
}
