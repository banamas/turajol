/**
 * Силуэты машин сбоку — чтобы водитель узнал свою машину с первого взгляда, а не угадывал по значку.
 * Один стиль для всех: кабина справа, кузов — заливка цветом текста, колёса со ступицей цвета фона.
 * viewBox 100 × 40, земля на y = 38.
 */
import type { VehicleType } from '@tz/shared';
import type { ReactNode } from 'react';
import { cn } from '@/ui';

/** Колесо со ступицей: ступица — цвет фона карточки, поэтому силуэт читается и в тёмной теме. */
function Wheel({ x }: { x: number }) {
  return (
    <g>
      <circle cx={x} cy={33.5} r={4.6} />
      <circle cx={x} cy={33.5} r={1.7} className="fill-surface" />
    </g>
  );
}

/** Кабина грузовика (капотная морда не нужна — у самосвалов КамАЗ/МАЗ/Shacman кабина над мотором). */
function Cab({ x }: { x: number }) {
  return (
    <g>
      <path d={`M${x} 28V12.5Q${x} 10 ${x + 2.5} 10H${x + 13}L${x + 20} 18.5V28Z`} />
      {/* Окно кабины, фара и бампер. */}
      <path d={`M${x + 9} 12H${x + 12.6}L${x + 17.4} 18H${x + 9}Z`} className="fill-surface" />
      <rect x={x + 17.4} y={21} width={2} height={1.8} rx={0.6} className="fill-surface" />
      <rect x={x + 15} y={26.2} width={6.2} height={2.6} rx={1} />
    </g>
  );
}

/** Рама шасси под кузовом. */
function Frame({ from, to }: { from: number; to: number }) {
  return <rect x={from} y={26} width={to - from} height={3} rx={1} />;
}

const SHAPES: Readonly<Record<VehicleType, ReactNode>> = {
  // Самосвал: короткая база, ковш с откосом назад и козырьком над кабиной.
  dump_truck: (
    <>
      <Frame from={10} to={74} />
      <path d="M12 25L9 12H64V25Z" />
      <path d="M64 8.5H70V25H64Z" />
      <Cab x={72} />
      <Wheel x={24} />
      <Wheel x={35} />
      <Wheel x={84} />
    </>
  ),
  // Полуприцеп-самосвал: седельный тягач и длинный ковш-полутруба на трёх осях.
  tipper_trailer: (
    <>
      <path d="M4 14H62V20Q62 26 56 26H10Q4 26 4 20Z" />
      <rect x={6} y={26} width={58} height={2.4} rx={1} />
      <rect x={60} y={26} width={18} height={2.4} rx={1} />
      <Cab x={76} />
      <rect x={66} y={24} width={10} height={4} rx={1} />
      <Wheel x={14} />
      <Wheel x={24} />
      <Wheel x={34} />
      <Wheel x={70} />
      <Wheel x={88} />
    </>
  ),
  // Цементовоз: тягач и цистерна с конусами разгрузки снизу.
  cement_tanker: (
    <>
      <path d="M8 10H60Q66 10 66 16V18Q66 22 62 22H8Q4 22 4 18V16Q4 10 8 10Z" />
      <path d="M14 22H30L26 26H18Z" />
      <path d="M34 22H50L46 26H38Z" />
      <rect x={6} y={26} width={58} height={2.4} rx={1} />
      <rect x={60} y={26} width={18} height={2.4} rx={1} />
      <rect x={30} y={7.5} width={8} height={2.5} rx={1} />
      <Cab x={76} />
      <Wheel x={14} />
      <Wheel x={24} />
      <Wheel x={34} />
      <Wheel x={70} />
      <Wheel x={88} />
    </>
  ),
  // Бортовая: платформа с откидными бортами (видны секции).
  flatbed: (
    <>
      <Frame from={10} to={74} />
      <path d="M8 17H68V25H8Z" />
      <path d="M27.5 17.5V24.5M47.5 17.5V24.5" className="stroke-surface" strokeWidth={1.2} fill="none" />
      <path d="M68 12H71V25H68Z" />
      <Cab x={72} />
      <Wheel x={22} />
      <Wheel x={33} />
      <Wheel x={84} />
    </>
  ),
  // Зерновоз: высокие борта и тент на дугах.
  grain_truck: (
    <>
      <Frame from={10} to={74} />
      <path d="M8 9Q8 6 11 6H65Q68 6 68 9V25H8Z" />
      <path d="M20 7V24.5M32 7V24.5M44 7V24.5M56 7V24.5" className="stroke-surface" strokeWidth={1} fill="none" opacity={0.7} />
      <path d="M8 18.5H68" className="stroke-surface" strokeWidth={1.2} fill="none" />
      <Cab x={72} />
      <Wheel x={22} />
      <Wheel x={33} />
      <Wheel x={84} />
    </>
  ),
};

export function TruckSilhouette({ type, className }: { type: VehicleType; className?: string }) {
  return (
    <svg viewBox="0 0 100 40" aria-hidden="true" className={cn('fill-current', className)}>
      {SHAPES[type]}
    </svg>
  );
}
