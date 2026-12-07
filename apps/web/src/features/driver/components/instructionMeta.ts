/**
 * Как выглядит каждое указание: тон и иконка. Статус всегда = цвет + иконка + слово,
 * чтобы его различали при дальтонизме, на солнце и в перчатках с одного взгляда.
 * Тоны — по смыслу (docs/DATA_PRINCIPLES.md, п. 4): план и ожидание — серый, процесс — синий,
 * всё готово — зелёный, внимание — янтарный.
 */
import {
  Ban,
  CalendarSync,
  CircleCheckBig,
  Clock,
  DoorOpen,
  Hourglass,
  Megaphone,
  Navigation,
  Package,
  PackageOpen,
  Scale,
  ScanLine,
  ShieldAlert,
  SquareParking,
  Truck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { InstructionKind } from '../model/instruction';
import type { StatusTone } from '../ui';

export interface InstructionMeta {
  tone: StatusTone;
  icon: LucideIcon;
}

export const INSTRUCTION_META: Readonly<Record<InstructionKind, InstructionMeta>> = {
  leave_later: { tone: 'waiting', icon: Clock },
  leave_now: { tone: 'process', icon: Navigation },
  reslot: { tone: 'waiting', icon: CalendarSync },
  breakdown: { tone: 'attention', icon: Wrench },
  drive: { tone: 'process', icon: Truck },
  wait: { tone: 'waiting', icon: SquareParking },
  standby: { tone: 'attention', icon: Hourglass },
  go_gate: { tone: 'process', icon: Megaphone },
  to_scale: { tone: 'process', icon: ScanLine },
  to_scale_out: { tone: 'process', icon: Scale },
  weigh: { tone: 'process', icon: Scale },
  exit: { tone: 'ok', icon: DoorOpen },
  unload: { tone: 'process', icon: PackageOpen },
  load: { tone: 'process', icon: Package },
  hold: { tone: 'attention', icon: ShieldAlert },
  done: { tone: 'ok', icon: CircleCheckBig },
  cancelled: { tone: 'waiting', icon: Ban },
};
