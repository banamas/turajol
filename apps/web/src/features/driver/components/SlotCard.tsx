/**
 * Карточка окна, которое советует ИИ: ярлык мелким текстом («Без очереди»), время крупно, причина
 * одной строкой («Почти без ожидания · выезд в 08:15») — у каждой карточки своя — и тонкая полоска
 * загрузки, янтарная, когда окно почти заполнено. Дробь «3 из 5» не показываем — водителю она ничего
 * не говорит; «Осталось 1 место» — только когда место последнее. Выбор окна самим водителем даёт
 * чувство контроля.
 */
import type { SlotDTO } from '@tz/shared';
import { useId } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { haptic } from '../lib/haptics';
import { placesLeft } from '../model/slots';
import { RadioMark } from '../ui';

/** Ожидание меньше этого показываем как «почти без ожидания», а не «≈ 2 мин». */
export const NEGLIGIBLE_WAIT_MIN = 5;

/** С этой загрузки полоска янтарная: окно почти заполнено. */
const HIGH_LOAD = 0.8;
/** «Осталось 1 место» — только когда место правда последнее: иначе янтарная надпись на каждом окне — шум. */
const LAST_PLACE = 1;

export function useWaitLabel(): (minutes: number | null) => string | null {
  const t = useT();
  const f = useFormat();
  return (minutes) => {
    if (minutes === null) return null;
    if (minutes < NEGLIGIBLE_WAIT_MIN) return t('driver.booking.waitNone');
    return t('driver.booking.wait', { minutes: f.minutes(Math.round(minutes)) });
  };
}

/** Тонкая полоска загрузки окна. Смысл передан словами рядом, поэтому для диктора она скрыта. */
export function LoadLine({ load, className }: { load: number; className?: string }) {
  const share = Math.min(1, Math.max(0, load));
  return (
    <span aria-hidden="true" className={cn('block h-1 w-full overflow-hidden rounded-full bg-surface-3', className)}>
      <span
        className={cn('block h-full rounded-full transition-[width] duration-500', share >= HIGH_LOAD ? 'bg-warning' : 'bg-ink-subtle')}
        style={{ width: `${Math.max(share * 100, 4)}%` }}
      />
    </span>
  );
}

/** Причина одной строкой: чем это окно хорошо — у соседних карточек она другая. */
function useReason(): (slot: SlotDTO) => string | null {
  const t = useT();
  const waitLabel = useWaitLabel();
  return (slot) => {
    if (slot.tag === 'plant_needs') return t('driver.booking.reasonPlant');
    // «Ближайший» без ярлыка «Без очереди» — окно не спокойное: честно говорим, чем именно.
    if (slot.tag === 'earliest' && (slot.predictedWaitMin ?? 0) < NEGLIGIBLE_WAIT_MIN) return t('driver.booking.reasonBusy');
    return waitLabel(slot.predictedWaitMin);
  };
}

export interface SlotCardProps {
  slot: SlotDTO;
  /** Это самое раннее доступное окно дня: «Без очереди» на нём читается «Ближайший · без очереди». */
  earliest?: boolean;
  selected: boolean;
  onSelect: () => void;
}

export function SlotCard({ slot, earliest = false, selected, onSelect }: SlotCardProps) {
  const t = useT();
  const f = useFormat();
  const reason = useReason();
  const left = placesLeft(slot);
  // Имя карточки для диктора и автотестов — видимые время и ярлык («08:00–09:00, Без очереди»);
  // подсказка и загрузка — описание.
  const id = useId();
  const detailsId = `${id}-details`;
  const windowText = f.window(slot.start, slot.end);
  const tag =
    slot.tag === null
      ? null
      : slot.tag === 'no_queue' && earliest
        ? t('driver.booking.tagSoonest')
        : t(`driver.booking.tag.${slot.tag}`);
  const hint = [
    reason(slot),
    slot.leaveAt === null ? null : t('driver.booking.leaveAt', { time: f.time(slot.leaveAt) }),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={tag === null ? windowText : `${windowText}, ${tag}`}
      aria-describedby={detailsId}
      onClick={() => {
        if (!selected) haptic('tap');
        onSelect();
      }}
      className={cn(
        'drv-tap flex w-full flex-col gap-2.5 rounded-2xl border-2 bg-surface px-4 pb-3.5 pt-3 text-left',
        selected ? 'border-primary bg-primary-soft' : 'border-line hover:border-line-strong',
      )}
    >
      <span className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-col">
          {tag !== null && <span className="d-caption font-semibold text-primary-ink">{tag}</span>}
          <span className="d-num text-[1.75rem] font-bold leading-9 tracking-[-0.02em]">{windowText}</span>
        </span>
        <RadioMark checked={selected} />
      </span>
      <span id={detailsId} className="d-caption flex flex-col gap-2 text-ink-muted">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span>{hint}</span>
          {left > 0 && left <= LAST_PLACE && (
            <span className="font-semibold text-warning-ink">{t('driver.booking.placesLeft', { count: left })}</span>
          )}
        </span>
        <LoadLine load={slot.load} />
      </span>
    </button>
  );
}
