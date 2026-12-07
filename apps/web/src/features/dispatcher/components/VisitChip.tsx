/**
 * Машина в ленте окон: номер, цвет материала, иконка статуса (цвет + иконка, слово — в подсказке и легенде).
 * Перенесённые ИИ отмечены стрелкой — видно, кого и откуда сдвинули.
 */
import type { VisitDTO } from '@tz/shared';
import { Redo2 } from 'lucide-react';
import { memo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn, TONE_BORDER, TONE_SOFT, VISIT_STATUS_META } from '@/ui';
import { wasMoved } from '../model/timeline';
import { MaterialDot } from './MaterialDot';

export interface VisitChipProps {
  visit: VisitDTO;
  onOpen: (visitId: string) => void;
}

function VisitChipBase({ visit, onOpen }: VisitChipProps) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const { tone, icon: StatusIcon } = VISIT_STATUS_META[visit.status];
  const closed = visit.status === 'cancelled' || visit.status === 'no_show';
  const moved = wasMoved(visit) && visit.originalSlotStart !== null;
  const status = t(`common.visitStatus.${visit.status}`);
  const title = [
    t('dispatcher.windows.chip', { plate: f.plate(visit.plate), status, material: materialName(visit.materialId) }),
    moved && visit.originalSlotStart !== null ? t('dispatcher.windows.moved', { from: f.time(visit.originalSlotStart) }) : null,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <button
      type="button"
      onClick={() => onOpen(visit.id)}
      title={title}
      aria-label={title}
      className={cn(
        'inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-1.5 text-xs font-semibold transition-[filter,box-shadow] hover:shadow-card hover:brightness-95',
        TONE_SOFT[tone],
        visit.standby ? 'border-dashed' : 'border-transparent',
        visit.standby && TONE_BORDER[tone],
        closed && 'opacity-60',
        visit.status === 'completed' && 'opacity-75',
      )}
    >
      <MaterialDot materialId={visit.materialId} />
      <StatusIcon aria-hidden="true" className="size-3.5 shrink-0" />
      <span className={cn('whitespace-nowrap font-mono tracking-tight', closed && 'line-through')}>{f.plate(visit.plate)}</span>
      {moved && <Redo2 aria-hidden="true" className="size-3.5 shrink-0 text-amber-ink" />}
    </button>
  );
}

export const VisitChip = memo(VisitChipBase);
