import type { VisitStatus } from '@tz/shared';
import {
  Ban,
  CalendarCheck,
  CircleCheck,
  CircleSlash,
  DoorOpen,
  Megaphone,
  Navigation,
  PackageOpen,
  Scale,
  ShieldAlert,
  SquareParking,
  type LucideIcon,
} from 'lucide-react';
import { useT } from '@/lib/i18n';
import { StatusPill, type StatusPillSize } from './StatusPill';
import type { Tone } from './tone';

export interface VisitStatusMeta {
  tone: Tone;
  icon: LucideIcon;
}

/**
 * Как показывать статус визита персоналу: тон + иконка (+ слово из common.visitStatus.*).
 * У водителя свои, более простые формулировки («Ехать / Ждать / Въезжайте»).
 */
export const VISIT_STATUS_META: Readonly<Record<VisitStatus, VisitStatusMeta>> = {
  booked: { tone: 'neutral', icon: CalendarCheck },
  en_route: { tone: 'info', icon: Navigation },
  arrived: { tone: 'info', icon: SquareParking },
  called: { tone: 'brand', icon: Megaphone },
  at_gate: { tone: 'brand', icon: DoorOpen },
  weigh_in: { tone: 'info', icon: Scale },
  processing: { tone: 'info', icon: PackageOpen },
  weigh_out: { tone: 'info', icon: Scale },
  completed: { tone: 'success', icon: CircleCheck },
  cancelled: { tone: 'neutral', icon: Ban },
  no_show: { tone: 'danger', icon: CircleSlash },
  hold: { tone: 'warning', icon: ShieldAlert },
};

export function VisitStatusPill({ status, size = 'sm' }: { status: VisitStatus; size?: StatusPillSize }) {
  const t = useT();
  const { tone, icon } = VISIT_STATUS_META[status];
  return <StatusPill tone={tone} icon={icon} label={t(`common.visitStatus.${status}`)} size={size} />;
}
