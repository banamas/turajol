/**
 * Статус рейса — первое, что видит водитель на «Мой рейс»: одним взглядом (≤ 3 с) ответ на вопрос
 * «что делать сейчас и когда». Слово статуса цветом, крупный заголовок с глаголом, одна строка срока,
 * справа — иконка в цвете статуса. Цифры, действия и шаги — ниже, отдельными блоками.
 */
import type { DriverNotificationDTO, VisitDTO } from '@tz/shared';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TFunction } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';
import type { InstructionKind } from '../model/instruction';
import { processingElapsedMs } from '../model/processing';
import { useCallDeadline, useGateName, usePointName, type VisitView } from '../hooks/useVisitView';
import { useLanePosition } from '../hooks/useEntrancePlan';
import { tidy } from '../lib/typography';
import { STATUS_TEXT, StatusIcon } from '../ui';
import { INSTRUCTION_META } from './instructionMeta';

export interface InstructionCopy {
  label: string;
  title: string;
  /** Срок под заголовком: «через 35 мин», «ждём вас ещё 12 мин». */
  sub: string | null;
  /** Одна фраза о том, чего нет в заголовке и цифрах ниже; null — нечего добавить. */
  detail: string | null;
}

interface CopyContext {
  t: TFunction;
  kind: InstructionKind;
  leaveTime: string | null;
  /** День выезда, если не сегодня («завтра»); null — сегодня. */
  leaveDay: string | null;
  leaveIn: string | null;
  gate: string;
  lane: string | null;
  callLeft: string | null;
  /** Срок вызова вышел, а сервер его ещё держит: камера может не ждать — пропуск или диспетчер. */
  callOver: boolean;
  scale: string | null;
  point: string;
  /** Своё машино-место на стоянке (номер); null — не закреплено. */
  stall: number | null;
  /** Сколько уже идёт разгрузка/погрузка («7 мин»); null — не на этом этапе. */
  processingFor: string | null;
}

/** «КПП №1», «Весовая №2»: номер не отрывается от названия при переносе строки. */
function keepNumber(name: string): string {
  return name.replace(/\s+№/g, '\u00a0№');
}

function buildCopy(c: CopyContext): InstructionCopy {
  const { t, kind } = c;
  const label = t(`driver.instruction.${kind}.label`);
  switch (kind) {
    case 'leave_later':
      // Время в пути неизвестно — час выезда не выдумываем, просим выехать заранее.
      return c.leaveTime === null
        ? {
            label,
            title: t('driver.instruction.leave_later.titleNoTime'),
            sub: null,
            detail: t('driver.instruction.leave_later.detailNoTime'),
          }
        : {
            label,
            title:
              c.leaveDay === null
                ? t('driver.instruction.leave_later.title', { time: c.leaveTime })
                : t('driver.instruction.leave_later.titleOnDay', { day: c.leaveDay, time: c.leaveTime }),
            sub: c.leaveIn,
            detail: null,
          };
    case 'leave_now':
      return { label, title: t('driver.instruction.leave_now.title'), sub: null, detail: null };
    case 'wait':
      // Место закреплено — первое, что нужно водителю у ворот: куда встать.
      return {
        label,
        title: c.stall === null ? t('driver.instruction.wait.title') : t('driver.trip.stallTitle', { number: String(c.stall) }),
        sub: null,
        detail: t('driver.instruction.wait.detail'),
      };
    case 'standby':
      return {
        label,
        title: t('driver.instruction.standby.title'),
        sub: null,
        detail: t('driver.instruction.wait.detail'),
      };
    case 'go_gate':
      return {
        label,
        title: t('driver.instruction.go_gate.title', { gate: keepNumber(c.gate) }),
        sub: c.callLeft,
        detail: c.callOver
          ? t('driver.instruction.go_gate.detailLate')
          : c.lane === null
            ? t('driver.instruction.go_gate.detailNoLane')
            : t('driver.instruction.go_gate.detail', { lane: c.lane }),
      };
    case 'to_scale':
    case 'to_scale_out':
      return {
        label,
        title:
          c.scale === null
            ? t(`driver.instruction.${kind}.titleNoScale`)
            : t(`driver.instruction.${kind}.title`, { scale: keepNumber(c.scale) }),
        sub: null,
        detail: t(`driver.instruction.${kind}.detail`),
      };
    case 'unload':
    case 'load':
      return {
        label,
        title: t(`driver.instruction.${kind}.title`, { point: c.point }),
        // Самый долгий тихий этап: строка «Разгрузка идёт 7 мин» показывает, что рейс движется.
        sub: c.processingFor === null ? null : t(`driver.instruction.${kind}.elapsed`, { duration: c.processingFor }),
        detail: t(`driver.instruction.${kind}.detail`),
      };
    default:
      return {
        label,
        title: t(`driver.instruction.${kind}.title`),
        sub: null,
        detail: t(`driver.instruction.${kind}.detail`),
      };
  }
}

export function useInstructionCopy(
  visit: VisitDTO,
  view: VisitView,
  notifications: readonly DriverNotificationDTO[],
): InstructionCopy {
  const t = useT();
  const f = useFormat();
  const { scaleName } = useBootstrap();
  const gate = useGateName(visit, notifications);
  const point = usePointName(visit);
  const lane = useLanePosition();
  const { now } = view;
  const callDeadline = useCallDeadline(visit, notifications);
  const processingMs = processingElapsedMs(visit, now);
  return buildCopy({
    t,
    kind: view.kind,
    leaveTime: view.leaveAt === null ? null : f.time(view.leaveAt),
    leaveDay:
      view.leaveAt === null || f.dayLabel(view.leaveAt, now) === f.dayLabel(now, now)
        ? null
        : f.dayLabel(view.leaveAt, now),
    leaveIn: view.leaveAt !== null && view.leaveAt > now ? f.relative(view.leaveAt, now) : null,
    gate,
    lane,
    callLeft:
      callDeadline !== null && callDeadline > now
        ? t('driver.facts.calledFor', { duration: f.duration(callDeadline - now) })
        : null,
    callOver: callDeadline !== null && callDeadline <= now,
    scale: visit.weighbridgeId === null ? null : scaleName(visit.weighbridgeId),
    point,
    stall: visit.parkingStall ?? null,
    processingFor: processingMs === null ? null : f.duration(processingMs),
  });
}

export interface StatusHeroProps {
  view: VisitView;
  copy: InstructionCopy;
}

/**
 * Длинные слова («Глинозапасник», «Басымдығыңыз») при 360 px не помещаются в строку — поэтому
 * перенос по слогам и «где угодно» как страховка; иконка справа не сжимается.
 */
export function StatusHero({ view, copy }: StatusHeroProps) {
  const { tone, icon } = INSTRUCTION_META[view.kind];
  return (
    <section aria-label={copy.label} className="flex items-start gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className={cn('d-caption font-semibold', STATUS_TEXT[tone])}>{copy.label}</p>
        <h2 aria-live="polite" className="d-status hyphens-auto text-ink [overflow-wrap:anywhere]">
          {tidy(copy.title)}
        </h2>
        {copy.sub && <p className="d-num font-medium text-ink">{tidy(copy.sub)}</p>}
        {copy.detail && <p className="text-ink-muted">{tidy(copy.detail)}</p>}
      </div>
      <StatusIcon icon={icon} tone={tone} size="sm" className="mt-1" />
    </section>
  );
}
