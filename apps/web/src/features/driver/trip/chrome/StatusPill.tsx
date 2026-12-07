/**
 * Плашка статуса над картой — одна строка: значок в цвете этапа, главное слово и пометка цветом
 * («Приедете 07:42 · успеваете»). Цвет — не единственный носитель смысла: рядом всегда слово.
 */
import type { DriverNotificationDTO, VisitDTO } from '@tz/shared';
import { CalendarPlus, Truck, type LucideIcon } from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import { INSTRUCTION_META } from '../../components/instructionMeta';
import { useGateName, useOwnScaleReading, useWindowLabel, type VisitView } from '../../hooks/useVisitView';
import { processingElapsedMs } from '../../model/processing';
import { roadPill } from '../../model/tripPill';
import { STATUS_TEXT, type StatusTone } from '../../ui';

export interface PillContent {
  readonly tone: StatusTone;
  readonly icon: LucideIcon;
  readonly main: string;
  /** Пометка цветом этапа после точки; null — нет. */
  readonly accent: string | null;
}

/** Заливка кружка со значком — цвет этапа, значок белый. */
const SOLID: Readonly<Record<StatusTone, string>> = {
  ok: 'bg-success text-white',
  process: 'bg-primary text-[color:var(--d-on-primary)]',
  waiting: 'bg-neutral-ink text-white',
  attention: 'bg-warning text-white',
  error: 'bg-danger text-white',
};

/** Сколько на весах сейчас — только если весы на связи и показывают именно нашу машину. */
function useLiveKg(visit: VisitDTO): number | null {
  const reading = useOwnScaleReading(visit);
  return reading?.online ? reading.kg : null;
}

/** Первая буква заглавная: «Завтра, 07:00–07:30» — строка плашки начинается с неё. */
function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}

export function useTripPill(visit: VisitDTO, view: VisitView, notifications: readonly DriverNotificationDTO[]): PillContent {
  const t = useT();
  const f = useFormat();
  const { settings, scaleName } = useBootstrap();
  const windowLabel = useWindowLabel();
  const gate = useGateName(visit, notifications);
  const liveKg = useLiveKg(visit);
  const { kind } = view;
  const meta = INSTRUCTION_META[kind];
  const label = t(`driver.instruction.${kind}.label`);
  const scale = visit.weighbridgeId === null ? null : scaleName(visit.weighbridgeId);
  const base = { tone: meta.tone, icon: meta.icon, main: label };

  switch (kind) {
    case 'drive': {
      const pill = roadPill(visit.eta, view.slotEnd, settings.pLateThreshold);
      if (pill.kind === 'late') return { tone: 'attention', icon: Truck, main: t('driver.map.pill.late', { minutes: f.minutes(pill.minutes) }), accent: null };
      if (pill.kind === 'unknown') return { ...base, accent: null };
      const risky = pill.verdict === 'late_risk';
      return {
        tone: risky ? 'attention' : 'ok',
        icon: Truck,
        main: t('driver.map.pill.arrive', { time: f.time(pill.at) }),
        accent: pill.verdict === null ? null : t(risky ? 'driver.map.pill.lateRisk' : 'driver.map.pill.onTime'),
      };
    }
    case 'leave_later':
    case 'leave_now': {
      if (visit.slotStart === null || view.slotEnd === null) return { ...base, accent: null };
      const window = windowLabel(visit.slotStart, view.slotEnd, view.now);
      // Сегодня — «Записаны · 09:00–09:30». Другой день — только окно («Завтра, 07:00–07:30»): значок этапа
      // уже говорит «записаны», а «Записаны · завтра, 07:00–…» на 360 px обрезало бы именно время.
      const today = f.dayLabel(visit.slotStart, view.now) === f.dayLabel(view.now, view.now);
      return today ? { ...base, accent: window } : { ...base, main: capitalize(window), accent: null };
    }
    case 'wait':
    case 'standby': {
      // «Место 14 · вы 3-й»: номер места важнее слова «На стоянке» — его и пишем первым.
      const position = visit.queuePosition;
      const queue = position === null ? null : position <= 1 ? t('driver.facts.queueNext') : t('driver.facts.queuePosition', { position: String(position) });
      const main = visit.parkingStall != null ? t('driver.map.target.stall', { number: String(visit.parkingStall) }) : label;
      return { ...base, main, accent: queue };
    }
    case 'go_gate':
      return { ...base, accent: gate || null };
    case 'to_scale':
      return { ...base, accent: liveKg === null ? scale : f.kg(liveKg) };
    case 'to_scale_out':
      // «Второе взвешивание» длинное — весы названы крупно в шторке; на весах — живой вес.
      return { ...base, accent: liveKg === null ? null : f.kg(liveKg) };
    case 'weigh':
      return { ...base, accent: liveKg === null ? scale : f.kg(liveKg) };
    case 'unload':
    case 'load': {
      // Название места — крупно в шторке; в плашке — слово этапа и сколько он уже идёт («Разгрузка · 7 мин»).
      const elapsed = processingElapsedMs(visit, view.now);
      return { ...base, accent: elapsed === null ? null : f.duration(elapsed) };
    }
    case 'done':
      return { ...base, accent: visit.weights.netKg === null ? null : t('driver.map.pill.net', { weight: f.kgAsTonnes(visit.weights.netKg) }) };
    default:
      return { ...base, accent: null };
  }
}

export function StatusPill({ content }: { content: PillContent }) {
  const { tone, icon: Icon, main, accent } = content;
  return (
    // Без живой области: живой вес меняется 4 раза в секунду, а смену этапа диктор уже читает в заголовке шторки.
    <div className="drv-float flex h-12 min-w-0 items-center gap-2 rounded-full pl-1.5 pr-4">
      <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-full [&_svg]:size-5', SOLID[tone])}>
        <Icon />
      </span>
      <p className="flex min-w-0 flex-1 items-baseline gap-1.5 text-[0.9375rem] leading-5">
        <span
          className={cn(
            'min-w-0 truncate font-semibold',
            accent === null ? 'flex-1' : 'max-w-[75%] shrink-0',
            tone === 'attention' && accent === null ? STATUS_TEXT.attention : 'text-ink',
          )}
        >
          {main}
        </span>
        {accent && <span className={cn('min-w-0 shrink-[3] truncate font-semibold', STATUS_TEXT[tone])}>· {accent}</span>}
      </p>
    </div>
  );
}

/** Плашка, когда рейса нет: «Записей нет». */
export function useIdlePill(): PillContent {
  const t = useT();
  return { tone: 'waiting', icon: CalendarPlus, main: t('driver.map.pill.noTrip'), accent: null };
}
