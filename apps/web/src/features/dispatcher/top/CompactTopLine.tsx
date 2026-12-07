/**
 * Верхняя строка на телефоне и планшете: те же три числа, что на широком экране, но одной строкой
 * («1 решение · 4 ждут · 11 в пути»).
 * Справа — «Записать водителя» и режим ИИ кнопками 44 px.
 */
import { Navigation, ShieldAlert, SlidersHorizontal, SquareParking, UserPlus, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { cn, IconButton, TONE_TEXT, type Tone } from '@/ui';
import { useDispatcherData } from '../data/snapshot';
import { topLine } from '../model/board';

/** Число со значком сверху и короткой подписью снизу — пять таких помещаются в строку телефона 390 px. */
function Chip({ icon: Icon, value, unit, label, tone }: { icon: LucideIcon; value: string; unit?: string; label: string; tone?: Tone }) {
  return (
    <li className="flex min-w-0 flex-1 flex-col items-center rounded-xl bg-surface-2 px-1 py-1">
      <span className="flex items-baseline gap-0.5">
        <Icon aria-hidden="true" className={cn('size-3.5 shrink-0 self-center', tone ? TONE_TEXT[tone] : 'text-ink-subtle')} />
        <span className={cn('font-display text-base font-extrabold tabular-nums leading-tight', tone && TONE_TEXT[tone])}>{value}</span>
        {unit && <span className="text-[0.6875rem] font-semibold text-ink-muted">{unit}</span>}
      </span>
      <span className="max-w-full truncate text-[0.625rem] font-semibold leading-tight text-ink-muted">{label}</span>
    </li>
  );
}

export function CompactTopLine({ onCreate, onSettings }: { onCreate: () => void; onSettings: () => void }) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(30_000);
  const { settings } = useBootstrap();
  const { snapshot } = useDispatcherData();
  const line = useMemo(
    () => topLine(snapshot, { pLateThreshold: settings.pLateThreshold, graceMin: settings.graceMin }, now),
    [snapshot, settings.pLateThreshold, settings.graceMin, now],
  );

  return (
    <section aria-label={t('dispatcher.top.label')} className="flex shrink-0 items-center gap-2 border-b border-line bg-surface px-2 py-1.5">
      <ul className="flex min-w-0 flex-1 gap-1">
        <Chip
          icon={ShieldAlert}
          value={f.number(line.decide)}
          label={t('dispatcher.compact.decide', { count: line.decide })}
          tone={line.critical > 0 ? 'danger' : line.decide > 0 ? 'warning' : 'success'}
        />
        <Chip icon={SquareParking} value={f.number(line.waiting)} label={t('dispatcher.compact.waiting')} />
        <Chip icon={Navigation} value={f.number(line.enRoute)} label={t('dispatcher.compact.enRoute')} tone={line.troubled > 0 ? 'warning' : undefined} />
      </ul>
      <IconButton size="md" variant="primary" icon={<UserPlus aria-hidden="true" />} label={t('dispatcher.toolbar.newVisit')} onClick={onCreate} />
      <IconButton
        size="md"
        variant="secondary"
        icon={<SlidersHorizontal aria-hidden="true" />}
        label={t('dispatcher.toolbar.aiMode', { mode: t(`dispatcher.settings.modes.${settings.aiMode}.label`) })}
        onClick={onSettings}
      />
    </section>
  );
}
