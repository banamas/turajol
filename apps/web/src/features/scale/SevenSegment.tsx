/**
 * Семисегментное табло, как у настоящего весового терминала: весовщик узнаёт его с одного взгляда.
 * Цифры рисуются SVG-сегментами; погасшие сегменты видны тускло — как на табло.
 */
import { cn } from '@/ui';

type Segment = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g';

/** Какие сегменты горят у символа: a — верх, b/c — справа, d — низ, e/f — слева, g — середина. */
const GLYPHS: Readonly<Record<string, readonly Segment[]>> = {
  '0': ['a', 'b', 'c', 'd', 'e', 'f'],
  '1': ['b', 'c'],
  '2': ['a', 'b', 'g', 'e', 'd'],
  '3': ['a', 'b', 'g', 'c', 'd'],
  '4': ['f', 'g', 'b', 'c'],
  '5': ['a', 'f', 'g', 'c', 'd'],
  '6': ['a', 'f', 'g', 'e', 'c', 'd'],
  '7': ['a', 'b', 'c'],
  '8': ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
  '9': ['a', 'b', 'c', 'd', 'f', 'g'],
  '-': ['g'],
  ' ': [],
};

/** Сегменты в системе координат цифры 60×100 (шестиугольники с наклоном, как у табло). */
const SEGMENT_POINTS: Readonly<Record<Segment, string>> = {
  a: '10,4 50,4 56,10 50,16 10,16 4,10',
  b: '52,18 58,12 64,18 64,46 58,52 52,46',
  c: '52,54 58,48 64,54 64,82 58,88 52,82',
  d: '10,84 50,84 56,90 50,96 10,96 4,90',
  e: '-4,54 2,48 8,54 8,82 2,88 -4,82',
  f: '-4,18 2,12 8,18 8,46 2,52 -4,46',
  g: '10,44 50,44 56,50 50,56 10,56 4,50',
};

const ALL_SEGMENTS = Object.keys(SEGMENT_POINTS) as Segment[];
const DIGIT_WIDTH = 76;
const DIGIT_HEIGHT = 100;
const SKEW = -6;

function Digit({ char, index, lit, dim }: { char: string; index: number; lit: string; dim: string }) {
  const on = new Set(GLYPHS[char] ?? []);
  return (
    <g transform={`translate(${index * DIGIT_WIDTH + 8}, 0) skewX(${SKEW})`}>
      {ALL_SEGMENTS.map((segment) => (
        <polygon key={segment} points={SEGMENT_POINTS[segment]} fill={on.has(segment) ? lit : dim} />
      ))}
    </g>
  );
}

export interface SevenSegmentProps {
  /** Текст из цифр, пробелов и «-»; другие символы не рисуются. */
  text: string;
  /** Цвет горящих сегментов. */
  tone: 'green' | 'amber' | 'red';
  label: string;
  className?: string;
}

const LIT: Readonly<Record<SevenSegmentProps['tone'], string>> = {
  green: '#34D399',
  amber: '#FBBF24',
  red: '#F87171',
};

export function SevenSegment({ text, tone, label, className }: SevenSegmentProps) {
  const chars = [...text];
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${chars.length * DIGIT_WIDTH + 12} ${DIGIT_HEIGHT}`}
      className={cn('h-auto w-full', className)}
      style={{ filter: `drop-shadow(0 0 6px ${LIT[tone]}66)` }}
    >
      {chars.map((char, index) => (
        <Digit key={index} char={char} index={index} lit={LIT[tone]} dim="#ffffff0f" />
      ))}
    </svg>
  );
}
