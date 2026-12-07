/**
 * Режим вождения — поверх карты рейса, как в навигаторе: сверху крупная плашка (что делать, когда
 * приедете, окно), снизу одна кнопка «Я не за рулём» (для пассажира: без неё режим мешал бы тем,
 * кто едет в чужой машине). Посередине — сама карта: своя машина и дорога до завода. Шторка этапа
 * на это время свёрнута и скрыта, карта на касания не отвечает — за рулём телефон не трогают.
 * Одного взгляда (≤ 2 с) хватает, чтобы понять главное; ни одного поля ввода.
 */
import { isFinalStatus, type DriverNotificationDTO, type VisitDTO } from '@tz/shared';
import { Gauge, ShieldCheck } from 'lucide-react';
import { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router';
import { useT } from '@/lib/i18n';
import { cn } from '@/ui';
import type { InstructionKind } from '../model/instruction';
import { useArrivalLabel } from '../hooks/useArrivalLabel';
import { drivingActions } from '../hooks/useDrivingMode';
import { useVisitView, useWindowLabel } from '../hooks/useVisitView';
import { driverPaths } from '../routes';
import { DButton, STATUS_TEXT, StatusIcon } from '../ui';
import { INSTRUCTION_META } from './instructionMeta';
import { useInstructionCopy } from './StatusHero';

/**
 * Заголовок крупно, но так, чтобы длинное слово («Глинозапасник», «Басымдығыңыз») не вылезало
 * за край на 360 px: меньше кегль на узком экране и перенос.
 */
const DRIVING_TITLE =
  'text-[1.75rem] font-bold leading-9 tracking-[-0.02em] hyphens-auto [overflow-wrap:anywhere] min-[400px]:text-[2rem] min-[400px]:leading-10';

/** Подпись мелко, значение крупно — две колонки в одну строку. */
function DrivingFact({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex min-w-0 flex-1 flex-col">
      <span className="d-caption text-ink-muted">{label}</span>
      <span className="d-num truncate text-[1.375rem] font-semibold leading-7">{value}</span>
    </p>
  );
}

/** Этапы до приезда на завод: только на них в режиме вождения показываем окно. */
const BEFORE_ARRIVAL: ReadonlySet<InstructionKind> = new Set(['leave_later', 'leave_now', 'drive']);

function DrivingStatus({ visit, notifications }: { visit: VisitDTO; notifications: readonly DriverNotificationDTO[] }) {
  const t = useT();
  const view = useVisitView(visit);
  const copy = useInstructionCopy(visit, view, notifications);
  const windowLabel = useWindowLabel();
  const { tone, icon } = INSTRUCTION_META[view.kind];
  const arrivalLabel = useArrivalLabel();
  // Окно и время приезда нужны, пока машина едет к заводу; после приезда это уже прошлое.
  const beforeArrival = BEFORE_ARRIVAL.has(view.kind);
  const arrival = view.kind === 'drive' ? arrivalLabel(visit.eta) : null;
  const window = beforeArrival && visit.slotStart !== null && view.slotEnd !== null ? windowLabel(visit.slotStart, view.slotEnd, view.now) : null;

  return (
    <>
      <div className="flex items-center gap-3">
        <StatusIcon icon={icon} tone={tone} size="sm" />
        <p className={cn('text-lg font-semibold', STATUS_TEXT[tone])}>{copy.label}</p>
      </div>
      <h2 className={DRIVING_TITLE}>{copy.title}</h2>
      {copy.sub && <p className="d-num text-lg font-semibold leading-7">{copy.sub}</p>}
      {(arrival !== null || window !== null) && (
        <div className="flex gap-4 border-t border-line pt-3">
          {arrival !== null && <DrivingFact label={t('driver.facts.arrival')} value={arrival} />}
          {window !== null && <DrivingFact label={t('driver.facts.window')} value={window} />}
        </div>
      )}
    </>
  );
}

/** За рулём водитель смотрит на карту рейса: переводим на вкладку «Рейс», если он был на другой. */
function useShowTripMap(): void {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname !== driverPaths.home) navigate(driverPaths.home);
    // Только при включении режима: дальше вкладку меняет сам водитель (после остановки).
  }, []);
}

export interface DrivingOverlayProps {
  visit: VisitDTO | null;
  notifications: readonly DriverNotificationDTO[];
  preview: boolean;
}

export function DrivingOverlay({ visit, notifications, preview }: DrivingOverlayProps) {
  const t = useT();
  const titleId = useId();
  useShowTripMap();
  // Закрытый рейс (завершён, отменён) за рулём не показываем — только «Записей нет».
  const active = visit !== null && !isFinalStatus(visit.status) ? visit : null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex flex-col justify-between gap-3 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] text-ink"
    >
      <section className="drv-float mx-auto flex w-full max-w-xl flex-col gap-2 rounded-2xl px-4 pb-4 pt-3">
        <p id={titleId} className="d-caption inline-flex items-center gap-2 font-semibold text-ink-muted">
          <Gauge aria-hidden="true" className="size-5" />
          {t('driver.driving.label')}
        </p>
        {active ? (
          <DrivingStatus visit={active} notifications={notifications} />
        ) : (
          <h2 className={DRIVING_TITLE}>{t('driver.map.pill.noTrip')}</h2>
        )}
      </section>
      {/* Посередине — карта рейса под прозрачным слоем: смотреть можно, двигать — нет. */}
      <div aria-hidden="true" className="min-h-0 flex-1" />
      <section className="drv-float mx-auto flex w-full max-w-xl flex-col gap-3 rounded-2xl p-4">
        <p className="d-caption flex items-start gap-2 text-ink-muted">
          <ShieldCheck aria-hidden="true" className="size-5 shrink-0" />
          {t('driver.driving.hint')}
        </p>
        <DButton block variant="secondary" onClick={preview ? drivingActions.stopPreview : drivingActions.iAmPassenger}>
          {preview ? t('driver.driving.exitPreview') : t('driver.driving.passenger')}
        </DButton>
      </section>
    </div>,
    document.body,
  );
}
