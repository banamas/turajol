/**
 * Как показывать состояние склада: тон + иконка (+ слово из dispatcher.stock.status.*).
 */
import type { StockStatus } from '@tz/shared';
import { CircleCheck, Eye, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Tone } from '@/ui';

export const STOCK_VIEW: Readonly<Record<StockStatus, { tone: Tone; icon: LucideIcon }>> = {
  ok: { tone: 'success', icon: CircleCheck },
  watch: { tone: 'info', icon: Eye },
  risk: { tone: 'warning', icon: TriangleAlert },
  critical: { tone: 'danger', icon: OctagonAlert },
};
