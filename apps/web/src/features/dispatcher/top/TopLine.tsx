/**
 * Верхняя строка: три числа, по которым за секунду видно, всё ли идёт по плану
 * (ожидание у ворот и итог смены — в «Отчёте», здесь они только отвлекали),
 * — у каждого подпись словами и единица (docs/DATA_PRINCIPLES.md §2). Справа — действия экрана.
 * На ноутбуке (1024–1439 px) места меньше: значки чисел скрыты, «Записать водителя» — значком;
 * пояснение под числом не обрезается многоточием, а переносится (число в нём всегда видно целиком),
 * полный текст — во всплывающей подсказке.
 */
import { Navigation, ShieldAlert, SlidersHorizontal, SquareParking, UserPlus, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Button, cn, IconButton, TONE_TEXT, type Tone } from '@/ui';
import { useDispatcherData } from '../data/snapshot';
import { topLine } from '../model/board';

interface StatProps {
  icon: LucideIcon;
  label: string;
  value: string;
  unit?: string;
  note: string;
  /** Подробное пояснение во всплывающей подсказке (по умолчанию — подпись и пояснение). */
  hint?: string;
  tone?: Tone;
  noteTone?: Tone;
}

function Stat({ icon: Icon, label, value, unit, note, hint, tone, noteTone }: StatProps) {
  return (
    <div role="group" aria-label={label} title={hint ?? `${label}: ${note}`} className="flex min-w-0 items-center gap-2.5 px-3 py-1.5 first:pl-0">
      <Icon aria-hidden="true" className={cn('hidden size-5 shrink-0 min-[1440px]:block', tone ? TONE_TEXT[tone] : 'text-ink-subtle')} />
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-ink-muted">{label}</p>
        <p className="flex min-w-0 items-baseline gap-1.5 leading-tight">
          <span className={cn('font-display text-xl font-extrabold tabular-nums 2xl:text-2xl', tone && TONE_TEXT[tone])}>{value}</span>
          {unit && <span className="text-sm font-semibold text-ink-muted">{unit}</span>}
        </p>
        <p className={cn('line-clamp-2 text-xs leading-4', noteTone ? cn('font-semibold', TONE_TEXT[noteTone]) : 'text-ink-muted')}>{note}</p>
      </div>
    </div>
  );
}

export function TopLine({ onCreate, onSettings }: { onCreate: () => void; onSettings: () => void }) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(30_000);
  const { settings } = useBootstrap();
  const { snapshot } = useDispatcherData();
  const line = useMemo(
    () => topLine(snapshot, { pLateThreshold: settings.pLateThreshold, graceMin: settings.graceMin }, now),
    [snapshot, settings.pLateThreshold, settings.graceMin, now],
  );
  const trucksWord = (count: number) => t('dispatcher.top.unit', { count });

  return (
    <section aria-label={t('dispatcher.top.label')} className="flex shrink-0 flex-wrap items-center gap-x-1 gap-y-2 border-b border-line bg-surface px-3 py-2 2xl:px-4">
      <div className="grid min-w-0 flex-1 grid-cols-3 divide-x divide-line">
        <Stat
          icon={ShieldAlert}
          label={t('dispatcher.top.decide')}
          value={line.decide > 0 ? f.number(line.decide) : '0'}
          tone={line.critical > 0 ? 'danger' : line.decide > 0 ? 'warning' : 'success'}
          note={line.critical > 0 ? t('dispatcher.top.decideCritical', { count: line.critical }) : line.decide > 0 ? t('dispatcher.top.decideNoCritical') : t('dispatcher.top.decideCalm')}
          noteTone={line.critical > 0 ? 'danger' : line.decide === 0 ? 'success' : undefined}
        />
        <Stat
          icon={SquareParking}
          label={t('dispatcher.top.waiting')}
          value={f.number(line.waiting)}
          unit={trucksWord(line.waiting)}
          note={line.longestWaitMin !== null ? t('dispatcher.top.waitingLongest', { duration: f.minutes(line.longestWaitMin) }) : t('dispatcher.top.waitingNone')}
        />
        <Stat
          icon={Navigation}
          label={t('dispatcher.top.enRoute')}
          value={f.number(line.enRoute)}
          unit={trucksWord(line.enRoute)}
          note={line.troubled > 0 ? t('dispatcher.top.enRouteTroubled', { count: line.troubled }) : t('dispatcher.top.enRouteCalm')}
          noteTone={line.troubled > 0 ? 'warning' : undefined}
        />
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button size="sm" icon={<UserPlus aria-hidden="true" />} title={t('dispatcher.toolbar.newVisitHint')} aria-label={t('dispatcher.toolbar.newVisit')} onClick={onCreate}>
          <span className="hidden xl:inline">{t('dispatcher.toolbar.newVisit')}</span>
        </Button>
        {/* Режим ИИ меняют редко — значок с подсказкой, а не широкая кнопка с текстом. */}
        <IconButton
          size="sm"
          variant="secondary"
          icon={<SlidersHorizontal aria-hidden="true" />}
          label={`${t('dispatcher.toolbar.aiMode', { mode: t(`dispatcher.settings.modes.${settings.aiMode}.label`) })}. ${t('dispatcher.toolbar.aiModeHint')}`}
          onClick={onSettings}
          className="size-9"
        />
      </div>
    </section>
  );
}
