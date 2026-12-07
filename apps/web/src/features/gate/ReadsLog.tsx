/**
 * Журнал проездов КПП: когда, кто, чем кончилось и почему, сколько заняла реакция «камера → шлагбаум».
 * Сырое чтение камеры и её «уверенность» охраннику не нужны — они остаются в выгрузке и API.
 * Строки разных дней разделены подписью («Сегодня, 26.11» / «Вчера, 25.11»): утром за сегодняшними
 * проездами идут вчерашние вечерние, и без подписи время «скачет» (readsByDay.ts).
 */
import type { PlateReadDTO } from '@tz/shared';
import { History } from 'lucide-react';
import { isTKey, useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Card, CardHeader, cn, EmptyState, PlateBadge, StatusPill } from '@/ui';
import { groupReadsByDay, needsDayHeaders, type ReadsDay } from './readsByDay';
import { LATENCY_TARGET_MS, OUTCOME_META, readOutcome, readReasonText } from './readMeta';

function CameraName({ cameraId }: { cameraId: string }) {
  const t = useT();
  const key = `gate.log.cameras.${cameraId}`;
  return <>{isTKey(key) ? t(key) : t('gate.log.cameras.sim')}</>;
}

/** Столбцов в таблице — подпись дня растягиваем на все. */
const COLUMNS = 6;

/** «Вчера, 25.11» / «Сегодня, 26.11»; дальше — просто дата «24.11.2026». */
function useDayTitle(): (day: ReadsDay, now: number) => string {
  const t = useT();
  const f = useFormat();
  return (day, now) => {
    const label = f.dayLabel(day.at, now);
    if (label === f.date(day.at)) return label;
    const named = label.charAt(0).toLocaleUpperCase() + label.slice(1);
    return t('gate.log.day', { day: named, date: f.dateShort(day.at) });
  };
}

function ReadRow({ read }: { read: PlateReadDTO }) {
  const t = useT();
  const f = useFormat();
  const outcome = readOutcome(read);
  const meta = OUTCOME_META[outcome];
  return (
    <tr>
      <td className="px-4 py-2 font-mono">{f.time(read.at)}</td>
      <td className="px-2 py-2">
        <PlateBadge plate={read.plate} size="sm" />
      </td>
      <td className="px-2 py-2">
        <StatusPill tone={meta.tone} icon={meta.icon} label={t(`gate.outcome.${outcome}`)} size="sm" />
      </td>
      <td className="px-2 py-2 text-ink-muted">{readReasonText(t, read)}</td>
      <td
        className={cn(
          'whitespace-nowrap px-2 py-2 text-right font-mono',
          read.latencyMs > LATENCY_TARGET_MS && 'font-semibold text-warning-ink',
        )}
      >
        {t('gate.log.seconds', { value: f.number(read.latencyMs / 1000, 1) })}
      </td>
      <td className="px-4 py-2 text-ink-muted">
        <CameraName cameraId={read.cameraId} />
      </td>
    </tr>
  );
}

export function ReadsLog({ reads }: { reads: readonly PlateReadDTO[] }) {
  const t = useT();
  const f = useFormat();
  const dayTitle = useDayTitle();
  // Подпись «Сегодня / Вчера» меняется в полночь завода — минутного обновления хватает.
  const now = usePlantNow(60_000);
  const days = groupReadsByDay(reads, f.utcOffsetMin);
  const headers = needsDayHeaders(days, now, f.utcOffsetMin);
  return (
    <Card as="section" aria-labelledby="gate-log-title" padding="none">
      <CardHeader
        className="px-4 pt-4 sm:px-5"
        icon={<History aria-hidden="true" />}
        title={<span id="gate-log-title">{t('gate.log.title')}</span>}
      />
      {reads.length === 0 ? (
        <EmptyState title={t('gate.log.empty')} />
      ) : (
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 border-y border-line bg-surface-2 text-xs uppercase tracking-wide text-ink-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-semibold">
                  {t('gate.log.time')}
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  {t('gate.log.plate')}
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  {t('gate.log.outcome')}
                </th>
                <th scope="col" className="px-2 py-2 font-semibold">
                  {t('gate.log.reason')}
                </th>
                <th scope="col" className="px-2 py-2 text-right font-semibold">
                  {t('gate.log.latency')}
                </th>
                <th scope="col" className="px-4 py-2 font-semibold">
                  {t('gate.log.camera')}
                </th>
              </tr>
            </thead>
            {days.map((day) => (
              <tbody key={day.key} className="divide-y divide-line">
                {headers && (
                  <tr className="border-t border-line bg-surface-2">
                    <th
                      scope="rowgroup"
                      colSpan={COLUMNS}
                      className="px-4 py-1.5 text-left text-xs font-semibold text-ink-muted"
                    >
                      {dayTitle(day, now)}
                    </th>
                  </tr>
                )}
                {day.reads.map((read) => (
                  <ReadRow key={read.id} read={read} />
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </Card>
  );
}
