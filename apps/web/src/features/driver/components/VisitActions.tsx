/**
 * Действия рейса в шторке над картой, как в приложениях водителей:
 *   главное действие этапа — одна кнопка под шторкой («Я выехал», «Навигатор», «Починился — еду»);
 *   частые — круглые кнопки с подписью в ряд («Опаздываю», «Поломка», «Другое окно», «Пропуск»);
 *   редкие — строками внизу развёрнутой шторки («Освободить окно» — красным, «Итоги рейса»).
 * «Я выехал» до выезда работает за 3 ч до окна: раньше нажатие сбило бы прогноз и очередь — до этого
 * под шторкой «Маршрут» (посмотреть дорогу заранее) и строка «Отметить выезд можно с 04:00», а не
 * серая неработающая кнопка. Вызвали на КПП — под рукой «Показать пропуск» (запасной путь у шлагбаума).
 */
import { MINUTE, type VisitDTO } from '@tz/shared';
import {
  CalendarClock,
  CalendarPlus,
  CalendarX,
  CircleHelp,
  Clock,
  Navigation,
  QrCode,
  ReceiptText,
  ThumbsUp,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn, toast } from '@/ui';
import { canChooseOtherWindow, canReportBreakdown, canReportDelay, canRouteToGate } from '../model/instruction';
import { useGateDirections } from '../hooks/useGateDirections';
import { useMoment } from '../hooks/useMoment';
import { useVisitAction } from '../hooks/useVisitAction';
import type { VisitView } from '../hooks/useVisitView';
import { driverPaths } from '../routes';
import type { QueuedAction } from '../storage/outbox';
import { DButton, ListButton, ListGroup } from '../ui';

export type VisitSheet = 'delay' | 'breakdown' | 'release' | 'stopCheck' | 'navigator';

/** За сколько до начала окна можно нажать «Я выехал». */
export const DEPART_OPENS_BEFORE_MS = 3 * 60 * MINUTE;

export interface ActionSpec {
  key: string;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  /** Необратимое (освободить окно) — красным. */
  danger?: boolean;
  disabled?: boolean;
  /** Главная кнопка второстепенного вида (белая): «Маршрут» до выезда, «Показать пропуск». */
  secondary?: boolean;
}

export interface TripActions {
  /** Главное действие этапа под шторкой; null — на этом этапе нажимать нечего. */
  primary: ActionSpec | null;
  /** Строка над главной кнопкой: «Подтвердите, чтобы сохранить место», «Заработает в 04:30». */
  primaryHint: string | null;
  /** Частые действия — круглые кнопки в ряд. */
  quick: ActionSpec[];
  /** Редкие — строками в развёрнутой шторке. */
  more: ActionSpec[];
  /** Ключ действия, которое сейчас отправляется (спиннер на его кнопке). */
  pendingKey: string | null;
}

export interface UseTripActionsInput {
  visit: VisitDTO;
  view: VisitView;
  /** Сервер попросил подтвердить «Еду» (за 2 ч до окна), а водитель ещё не подтвердил. */
  confirmRequested: boolean;
  onOpenSheet: (sheet: VisitSheet) => void;
}

export function useTripActions({ visit, view, confirmRequested, onOpenSheet }: UseTripActionsInput): TripActions {
  const t = useT();
  const f = useFormat();
  const { moment } = useMoment();
  const navigate = useNavigate();
  const { settings } = useBootstrap();
  const action = useVisitAction();
  const directions = useGateDirections();
  const { kind } = view;
  const visitId = visit.id;
  const leaving = kind === 'leave_later' || kind === 'leave_now';

  const run = (queued: QueuedAction) => action.mutate(queued);
  const resume = () =>
    action.mutate(
      { kind: 'resume', visitId },
      {
        onSuccess: (outcome) => {
          if (!outcome.sent) return;
          const slotStart = outcome.result.decision?.toSlotStart ?? outcome.result.visit.slotStart;
          if (slotStart === null) toast.success(t('driver.breakdown.resumedPending'));
          else {
            const window = f.window(slotStart, slotStart + settings.slotMinutes * MINUTE);
            toast.success(t('driver.breakdown.resumed', { window }));
          }
        },
      },
    );

  // «Я выехал» раньше чем за 3 ч до окна — рано: кнопка видна, но заработает позже (время — в подсказке).
  const departOpensAt = visit.slotStart === null ? null : visit.slotStart - DEPART_OPENS_BEFORE_MS;
  const departTooEarly = kind === 'leave_later' && departOpensAt !== null && view.now < departOpensAt;

  const spec = {
    depart: {
      key: 'depart',
      label: t('driver.actions.depart'),
      icon: Navigation,
      onClick: () => run({ kind: 'depart', visitId }),
      disabled: departTooEarly,
    },
    confirm: { key: 'confirm', label: t('driver.actions.confirm'), icon: ThumbsUp, onClick: () => run({ kind: 'confirm', visitId }) },
    navigator: { key: 'navigator', label: t('driver.trip.actions.navigator'), icon: Navigation, onClick: () => onOpenSheet('navigator') },
    route: { key: 'route', label: t('driver.trip.actions.route'), icon: Navigation, onClick: () => onOpenSheet('navigator') },
    delay: { key: 'delay', label: t('driver.actions.delay'), icon: Clock, onClick: () => onOpenSheet('delay') },
    breakdown: { key: 'breakdown', label: t('driver.actions.breakdown'), icon: Wrench, onClick: () => onOpenSheet('breakdown') },
    resume: { key: 'resume', label: t('driver.actions.resume'), icon: Navigation, onClick: resume },
    reschedule: {
      key: 'reschedule',
      label: t('driver.actions.reschedule'),
      icon: CalendarClock,
      onClick: () => navigate(driverPaths.reschedule()),
    },
    changeWindow: {
      key: 'changeWindow',
      label: t('driver.trip.actions.otherWindow'),
      icon: CalendarClock,
      onClick: () => navigate(driverPaths.reschedule()),
    },
    stopCheck: { key: 'stopCheck', label: t('driver.trip.actions.stopped'), icon: CircleHelp, onClick: () => onOpenSheet('stopCheck') },
    pass: { key: 'pass', label: t('driver.trip.actions.pass'), icon: QrCode, onClick: () => navigate(driverPaths.pass) },
    showPass: {
      key: 'showPass',
      label: t('driver.actions.showPass'),
      icon: QrCode,
      onClick: () => navigate(driverPaths.pass),
      secondary: true,
    },
    release: {
      key: 'release',
      label: t('driver.actions.release'),
      icon: CalendarX,
      onClick: () => onOpenSheet('release'),
      danger: true,
    },
    summary: { key: 'summary', label: t('driver.actions.tripSummary'), icon: ReceiptText, onClick: () => navigate(driverPaths.trip(visitId)) },
    book: {
      key: 'book',
      label: t(kind === 'done' ? 'driver.actions.bookAgain' : 'driver.actions.book'),
      icon: CalendarPlus,
      onClick: () => navigate(driverPaths.book(visit.plate)),
    },
  } satisfies Record<string, ActionSpec>;

  let primary: ActionSpec | null = null;
  let primaryHint: string | null = null;
  const quick: ActionSpec[] = [];
  const more: ActionSpec[] = [];

  // Выезжать ещё рано — «Я выехал» не показываем серой кнопкой: под шторкой маршрут и когда можно отметить выезд.
  const departLater = leaving && !confirmRequested && departTooEarly && departOpensAt !== null;
  if (leaving) {
    if (confirmRequested) {
      primary = spec.confirm;
      primaryHint = t('driver.actions.confirmHint');
    } else if (departLater) {
      primary = directions ? { ...spec.route, secondary: true } : null;
      primaryHint = t('driver.trip.departOpens', { time: moment(departOpensAt) });
    } else primary = spec.depart;
  }
  if (kind === 'go_gate') primary = spec.showPass;
  if (kind === 'drive') primary = directions ? spec.navigator : null;
  if (kind === 'breakdown') primary = spec.resume;
  if (kind === 'reslot') primary = spec.reschedule;
  if (kind === 'done' || kind === 'cancelled') primary = spec.book;

  // Маршрут в навигаторе до выезда — посмотреть заранее; в пути он и есть главная кнопка.
  if (canRouteToGate(kind) && kind !== 'drive' && !departLater && directions) quick.push(spec.route);
  if (canReportDelay(kind)) quick.push(spec.delay);
  if (canReportBreakdown(kind) && kind !== 'breakdown') quick.push(spec.breakdown);
  // Окно за водителем — он всегда может выбрать другое сам (drivers-ux №5, №11).
  if (canChooseOtherWindow(kind)) quick.push(spec.changeWindow);
  if (kind === 'drive' && visit.eta.stopped) quick.push(spec.stopCheck);
  // Пропуск — запасной путь у шлагбаума; проехал КПП — он больше не нужен.
  if (kind === 'wait' || kind === 'standby') quick.push(spec.pass);
  if (kind === 'done') more.push(spec.summary);
  if (visit.status === 'booked' && kind !== 'breakdown') more.push(spec.release);

  return {
    primary,
    primaryHint,
    quick: quick.slice(0, 4),
    more: [...quick.slice(4), ...more],
    pendingKey: action.isPending ? (action.variables?.kind ?? null) : null,
  };
}

/** Главная кнопка этапа под шторкой (и строка над ней; бывает и строка без кнопки). */
export function TripPrimary({ actions }: { actions: TripActions }) {
  const { primary, primaryHint, pendingKey } = actions;
  if (!primary && !primaryHint) return null;
  const Icon = primary?.icon;
  return (
    <div className="flex flex-col gap-2 px-4 pb-3 pt-2">
      {primaryHint && <p className="d-caption text-center font-medium text-ink-muted">{primaryHint}</p>}
      {primary && Icon && (
        <DButton
          block
          variant={primary.secondary ? 'secondary' : 'primary'}
          icon={<Icon />}
          loading={pendingKey === primary.key}
          disabled={pendingKey !== null || primary.disabled}
          onClick={primary.onClick}
        >
          {primary.label}
        </DButton>
      )}
    </div>
  );
}

/** Частые действия: круглая кнопка 56 px и подпись под ней — в одно касание, как в Яндекс Про. */
export function QuickActions({ actions }: { actions: TripActions }) {
  const t = useT();
  if (actions.quick.length === 0) return null;
  const busy = actions.pendingKey !== null;
  return (
    <ul aria-label={t('driver.trip.actions.label')} className="grid grid-cols-4 gap-1">
      {actions.quick.map(({ key, label, icon: Icon, onClick, disabled }) => (
        <li key={key} className="min-w-0">
          <button
            type="button"
            onClick={onClick}
            disabled={busy || disabled}
            className="drv-press flex w-full flex-col items-center gap-1.5 rounded-xl px-0.5 py-1 text-center disabled:opacity-45"
          >
            <span className="grid size-14 place-items-center rounded-full bg-surface-2 text-ink [&_svg]:size-6">
              <Icon aria-hidden="true" />
            </span>
            <span className="d-caption line-clamp-2 font-medium leading-tight text-ink">{label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Редкие действия — строками списка. */
export function MoreActions({ actions, className }: { actions: TripActions; className?: string }) {
  if (actions.more.length === 0) return null;
  return (
    <ListGroup className={cn(className)}>
      {actions.more.map(({ key, label, icon, onClick, danger }) => (
        <ListButton key={key} icon={icon} title={label} tone={danger ? 'danger' : 'default'} chevron={!danger} onClick={onClick} />
      ))}
    </ListGroup>
  );
}
