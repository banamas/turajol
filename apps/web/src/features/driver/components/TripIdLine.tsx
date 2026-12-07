import type { VisitDTO } from '@tz/shared';
import { useT } from '@/lib/i18n';
import { PlateBadge } from '@/ui';

/** Рейс и машина одной строкой (вызов на КПП, «Вы записаны»): номер рейса называют диспетчеру. */
export function TripIdLine({ visit }: { visit: VisitDTO }) {
  const t = useT();
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-muted">
      <PlateBadge plate={visit.plate} size="sm" />
      <span className="font-medium">{t('driver.facts.trip', { number: visit.number })}</span>
    </p>
  );
}
