/**
 * Строка рейса в «Записях»: слева — окно крупно (время — то, что водитель помнит), рядом — груз
 * и номер рейса; справа — итог: нетто и короткий вердикт веса («Вес совпал» / «На проверке»),
 * а у будущих — статус («Записан», «В пути»). Касание открывает чек или карту рейса.
 */
import type { VisitDTO, VisitStatus, WeightVerdict } from '@tz/shared';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { usePlantNow } from '@/lib/store';
import { cn } from '@/ui';
import { dayChipTitle, dayOptionAt } from '../lib/bookingDays';
import { driverPaths } from '../routes';

const VERDICT: Readonly<Record<WeightVerdict, { label: TKey; className: string }>> = {
  ok: { label: 'driver.history.result.ok', className: 'text-success-ink' },
  warning: { label: 'driver.history.result.warning', className: 'text-warning-ink' },
  critical: { label: 'driver.history.result.critical', className: 'text-danger-ink' },
};

/** Итог рейса без веса (отменён, не приехал, задержан) — словом. */
const STATUS_RESULT: Partial<Record<VisitStatus, { label: TKey; className: string }>> = {
  cancelled: { label: 'driver.history.result.cancelled', className: 'text-ink-subtle' },
  no_show: { label: 'driver.history.result.noShow', className: 'text-ink-subtle' },
  hold: { label: 'driver.history.result.hold', className: 'text-danger-ink' },
};

/** Будущий или идущий рейс — статус словом. */
const UPCOMING_STATUS: Partial<Record<VisitStatus, TKey>> = {
  booked: 'driver.history.status.booked',
  en_route: 'driver.history.status.enRoute',
  arrived: 'driver.history.status.arrived',
  called: 'driver.history.status.called',
  at_gate: 'driver.history.status.onSite',
  weigh_in: 'driver.history.status.onSite',
  processing: 'driver.history.status.onSite',
  weigh_out: 'driver.history.status.onSite',
};

function Result({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const upcoming = UPCOMING_STATUS[visit.status];
  if (upcoming) {
    return (
      <span className="d-caption shrink-0 rounded-full bg-primary-soft px-2.5 py-1 font-semibold text-primary-ink">
        {t(upcoming)}
      </span>
    );
  }
  const byStatus = STATUS_RESULT[visit.status];
  const net = visit.weights.netKg;
  const verdict = visit.weights.verdict === null ? null : VERDICT[visit.weights.verdict];
  return (
    <span className="flex shrink-0 flex-col items-end">
      {net !== null && <span className="d-num font-semibold">{f.kgAsTonnes(net)}</span>}
      {byStatus ? (
        <span className={cn('d-caption font-medium', byStatus.className)}>{t(byStatus.label)}</span>
      ) : (
        verdict && <span className={cn('d-caption font-medium', verdict.className)}>{t(verdict.label)}</span>
      )}
    </span>
  );
}

export interface VisitRowProps {
  visit: VisitDTO;
  /** Куда ведёт касание; по умолчанию — чек рейса. */
  to?: string;
  /** Показать день перед окном («Сегодня · 09:30–10:00») — у предстоящих, где нет заголовка дня. */
  withDay?: boolean;
}

export function VisitRow({ visit, to, withDay = false }: VisitRowProps) {
  const f = useFormat();
  const t = useT();
  const { materialName, supplierName, settings } = useBootstrap();
  const now = usePlantNow(60_000);
  const start = visit.slotStart ?? visit.times.gateInAt ?? visit.times.bookedAt;
  const time = visit.slotStart !== null && visit.slotEnd !== null ? f.window(visit.slotStart, visit.slotEnd) : f.time(start);
  const day = dayOptionAt(start, now, settings.utcOffsetMin);
  const window = withDay ? `${dayChipTitle(day, t, settings.utcOffsetMin)} · ${time}` : time;
  const from = visit.supplierId ? supplierName(visit.supplierId) : null;
  return (
    <li>
      <Link
        to={to ?? driverPaths.trip(visit.id)}
        className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2 active:bg-surface-3"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="d-num font-semibold leading-6">{window}</span>
          <span className="truncate text-ink">{materialName(visit.materialId)}</span>
          <span className="d-caption truncate text-ink-muted">
            {[t('driver.facts.trip', { number: visit.number }), from].filter(Boolean).join(' · ')}
          </span>
        </span>
        <Result visit={visit} />
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-subtle" />
      </Link>
    </li>
  );
}
