/**
 * Выбор окна для записи или переноса: сегодня/завтра, загрузка окна, прогноз ожидания у ворот
 * и ярлыки ИИ («Без очереди», «Ближайшее», «Нужно заводу»). Окна и подсказки считает сервер (GET /api/slots).
 */
import { DAY, endpoints, localDateKey, type SlotDTO } from '@tz/shared';
import { CalendarCheck, Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Badge, cn, EmptyState, LoadBar, Segmented, Skeleton } from '@/ui';
import { LoadError } from './LoadError';

type Day = 'today' | 'tomorrow';

export interface SlotPickerProps {
  materialId: string;
  supplierId?: string | null;
  value: number | null;
  onChange: (slotStart: number) => void;
  /** Текущее окно визита (при переносе) — помечается и не выбирается. */
  currentSlotStart?: number | null;
  /** Подпись группы для диктора. */
  label: string;
}

function SlotOption({
  slot,
  selected,
  current,
  name,
  onSelect,
}: {
  slot: SlotDTO;
  selected: boolean;
  current: boolean;
  name: string;
  onSelect: () => void;
}) {
  const t = useT();
  const f = useFormat();
  const disabled = current || !slot.available;
  const wait =
    slot.predictedWaitMin === null
      ? null
      : slot.predictedWaitMin < 1
        ? t('dispatcher.move.noWait')
        : t('dispatcher.move.wait', { duration: f.minutes(slot.predictedWaitMin) });

  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 transition-colors',
        selected ? 'border-primary bg-primary-soft shadow-[inset_0_0_0_1px_var(--color-primary)]' : 'border-line hover:bg-surface-2',
        disabled && 'cursor-not-allowed opacity-55 hover:bg-transparent',
      )}
    >
      <input type="radio" name={name} className="sr-only" checked={selected} disabled={disabled} onChange={onSelect} />
      <span className="w-[6.5rem] shrink-0 font-mono text-base font-bold">{f.window(slot.start, slot.end)}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <LoadBar booked={slot.booked} capacity={slot.capacity} size="sm" showLabel={false} />
        <span className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
          <span>{t('common.loadBar.count', { booked: slot.booked, capacity: slot.capacity })}</span>
          {wait && <span>· {wait}</span>}
          {!slot.available && !current && <span className="font-semibold text-danger-ink">· {t('dispatcher.move.full')}</span>}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {current && <Badge tone="neutral">{t('dispatcher.move.current')}</Badge>}
        {slot.tag && (
          <Badge tone="brand" icon={<Sparkles aria-hidden="true" />}>
            {t(`dispatcher.move.tags.${slot.tag}`)}
          </Badge>
        )}
        {!slot.tag && slot.recommended && <Badge tone="info">{t('dispatcher.move.recommended')}</Badge>}
      </span>
    </label>
  );
}

export function SlotPicker({ materialId, supplierId, value, onChange, currentSlotStart = null, label }: SlotPickerProps) {
  const t = useT();
  const { settings } = useBootstrap();
  const now = usePlantNow(30_000);
  const name = useId();
  const [day, setDay] = useState<Day>('today');
  const date = localDateKey(day === 'today' ? now : now + DAY, settings.utcOffsetMin);
  // Поставщик — в ключе: сервер считает доступные окна и ярлыки с учётом времени пути от него.
  // Префикс ['slots', date, materialId] из ARCHITECTURE §8 сохранён — так же, как у водителя (useSlots).
  const query = useApiQuery([...qk.slots(date, materialId), supplierId ?? null], (api, signal) =>
    api(endpoints.slots, { query: { date, materialId, ...(supplierId ? { supplierId } : {}) }, signal }),
  );
  const slots = (query.data?.slots ?? []).filter((slot) => slot.end > now);

  return (
    <div className="flex flex-col gap-2">
      <Segmented
        label={t('dispatcher.move.day')}
        value={day}
        onChange={setDay}
        size="sm"
        options={[
          { value: 'today', label: t('dispatcher.move.today') },
          { value: 'tomorrow', label: t('dispatcher.move.tomorrow') },
        ]}
      />
      <div role="radiogroup" aria-label={label} className="flex max-h-[min(24rem,50dvh)] flex-col gap-1.5 overflow-y-auto pr-1">
        {!query.data && query.isError ? (
          <LoadError title={t('dispatcher.move.loadError')} error={query.error} retrying={query.isFetching} onRetry={() => void query.refetch()} />
        ) : !query.data ? (
          Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-14 w-full" />)
        ) : slots.length === 0 ? (
          <EmptyState icon={CalendarCheck} title={t('dispatcher.move.empty')} />
        ) : (
          slots.map((slot) => (
            <SlotOption
              key={slot.start}
              slot={slot}
              name={name}
              selected={value === slot.start}
              current={currentSlotStart === slot.start}
              onSelect={() => onChange(slot.start)}
            />
          ))
        )}
      </div>
    </div>
  );
}
