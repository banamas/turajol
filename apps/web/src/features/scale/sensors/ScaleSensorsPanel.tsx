/**
 * «Датчики платформы»: одна фраза — что происходит на весах и можно ли верить весу,
 * под ней схема платформы сверху, состояние въезда и выезда (ИК-луч, светофор) и флаги терминала.
 * Терминал без датчиков (sensors = null) — честно пишем, что показаний нет.
 * Нет связи с терминалом — последние показания устарели: схему приглушаем и подписываем временем,
 * а лучи и флаги «стабильно / ноль» показываем как «нет данных», а не как живое «всё в норме».
 */
import type { ScaleStateDTO } from '@tz/shared';
import {
  Activity,
  ArrowRight,
  ArrowRightFromLine,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Hourglass,
  Scale,
  TriangleAlert,
  Unplug,
  type LucideIcon,
} from 'lucide-react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Badge, Card, CardHeader, cn, TONE_SOFT, type Tone } from '@/ui';
import { TrafficLightIcon } from '../../gate/lane/TrafficLightIcon';
import type { PlatformEdge } from '../usePlatformEdge';
import { MEANING_TONE, platformMeaning, systemCheckingWeight, type PlatformMeaning } from './platform';
import { PlatformDiagram } from './PlatformDiagram';

const MEANING_ICON: Readonly<Record<PlatformMeaning, LucideIcon>> = {
  noLink: Unplug,
  edgeEntry: TriangleAlert,
  edgeExit: TriangleAlert,
  drivingOn: ArrowRight,
  drivingOff: ArrowRightFromLine,
  settling: Activity,
  checking: Hourglass,
  steady: CircleCheck,
  empty: Scale,
  zeroOff: CircleAlert,
};

/** Состояние ИК-луча у торца; null — нет связи, показание устарело. */
type BeamView = 'clear' | 'blocked' | null;

/**
 * Торец платформы: ИК-луч и светофор. Луч, перекрытый под стоящей машиной (alarm), — красный:
 * нужно действие; перекрытый на секунду при заезде или съезде — синий: идёт процесс;
 * без связи — серый «нет данных».
 */
function EndState({
  label,
  beam,
  alarm,
  light,
  align,
}: {
  label: string;
  beam: BeamView;
  alarm: boolean;
  light: 'red' | 'green';
  align: 'start' | 'end';
}) {
  const t = useT();
  const blocked = beam === 'blocked';
  return (
    <div
      className={cn(
        'flex flex-col gap-0.5 whitespace-nowrap text-sm',
        align === 'end' && 'items-end text-right',
      )}
    >
      <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">{label}</span>
      <span
        className={cn(
          'inline-flex items-center gap-1.5 font-semibold',
          alarm
            ? 'text-danger-ink'
            : blocked
              ? 'text-primary-ink'
              : beam === null
                ? 'text-ink-muted'
                : 'text-ink',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-2.5 rounded-full',
            alarm
              ? 'bg-danger'
              : blocked
                ? 'bg-primary'
                : beam === null
                  ? 'border-2 border-dashed border-ink-subtle'
                  : 'border-2 border-dashed border-success',
          )}
        />
        {t(beam === null ? 'scale.sensors.beam.noData' : `scale.sensors.beam.${beam}`)}
      </span>
      <span className="inline-flex items-center gap-1 text-ink-muted [&_svg]:size-4">
        <TrafficLightIcon lit={light} />
        {t(`scale.sensors.light.${light}`)}
      </span>
    </div>
  );
}

/**
 * Флаг терминала. ok = null — без связи значение устарело: серое «… нет данных», а не зелёное
 * «в норме» по последнему показанию (DATA_PRINCIPLES §3: цвет говорит о том, что есть сейчас).
 * pendingLabel — флаг терминала в норме, но решает система, и она ещё проверяет: не зелёный вердикт,
 * а синее «стабилен · проверяем» (иначе чип спорил бы с табло «Вес успокаивается»).
 */
function Flag({
  ok,
  okLabel,
  badLabel,
  badTone,
  noDataLabel,
  pendingLabel,
}: {
  ok: boolean | null;
  okLabel: string;
  badLabel: string;
  badTone: Tone;
  /** Подпись для ok = null: «вес: нет данных». */
  noDataLabel?: string;
  /** Подпись для ok = true, пока система ещё проверяет; не задана — проверять нечего. */
  pendingLabel?: string;
}) {
  if (ok === null) {
    return (
      <Badge tone="neutral" icon={<CircleDashed aria-hidden="true" />}>
        {noDataLabel}
      </Badge>
    );
  }
  if (ok && pendingLabel) {
    return (
      <Badge tone="info" icon={<Hourglass aria-hidden="true" />}>
        {pendingLabel}
      </Badge>
    );
  }
  return (
    <Badge
      tone={ok ? 'success' : badTone}
      icon={ok ? <CircleCheck aria-hidden="true" /> : <CircleDot aria-hidden="true" />}
    >
      {ok ? okLabel : badLabel}
    </Badge>
  );
}

export interface ScaleSensorsPanelProps {
  state: ScaleStateDTO;
  /** Стоит ли машина не целиком (подтверждено, а не просто заезжает) и куда ей сдвинуться. */
  edge: PlatformEdge;
}

export function ScaleSensorsPanel({ state, edge }: ScaleSensorsPanelProps) {
  const t = useT();
  const f = useFormat();
  const sensors = state.sensors ?? null;
  if (!sensors) {
    return (
      <Card as="section" aria-labelledby="scale-sensors-title">
        <CardHeader title={<span id="scale-sensors-title">{t('scale.sensors.title')}</span>} />
        <p className="text-ink-muted">{t('scale.sensors.noData')}</p>
      </Card>
    );
  }
  // Флаг «стабильно» — мнение терминала; записывает вес система, когда наберёт своё окно устойчивости.
  const checking = systemCheckingWeight(state.captureBlock);
  const meaning = platformMeaning(sensors, state.kg, state.online, edge.held, checking);
  const tone = MEANING_TONE[meaning];
  const Icon = MEANING_ICON[meaning];
  const meaningText = t(`scale.sensors.meaning.${meaning}`);
  const linkOk = state.online && sensors.link === 'ok';
  // Без связи последнему показанию лучей и флагов не верим: null — «нет данных».
  const beamView = (blocked: boolean): BeamView => (linkOk ? (blocked ? 'blocked' : 'clear') : null);
  return (
    <Card as="section" aria-labelledby="scale-sensors-title" className="@container flex flex-col gap-3">
      <CardHeader className="mb-0" title={<span id="scale-sensors-title">{t('scale.sensors.title')}</span>} />
      <p
        aria-live="polite"
        className={cn(
          'flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-base font-semibold',
          TONE_SOFT[tone],
        )}
      >
        <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        {meaningText}
      </p>
      {/* Без связи показания датчиков устарели — схему приглушаем и подписываем, когда они сняты. */}
      <div className="relative">
        <div className={cn(!linkOk && 'opacity-45 grayscale')}>
          <PlatformDiagram sensors={sensors} meaning={meaningText} edge={edge} />
        </div>
        {!linkOk && (
          <p className="absolute inset-x-0 top-1/2 mx-auto w-fit -translate-y-1/2 rounded-full bg-surface/95 px-3 py-1 text-sm font-semibold text-ink shadow-raised">
            {t('scale.sensors.lastReading', { time: f.time(state.updatedAt) })}
          </p>
        )}
      </div>
      <div className="flex items-start justify-between gap-3">
        <EndState
          label={t('scale.sensors.entry')}
          beam={beamView(sensors.entryBeamBlocked)}
          alarm={meaning === 'edgeEntry'}
          light={sensors.lightEntry}
          align="start"
        />
        <span className="hidden self-center text-xs text-ink-subtle @xl:inline">
          {t('scale.sensors.direction')} →
        </span>
        <EndState
          label={t('scale.sensors.exit')}
          beam={beamView(sensors.exitBeamBlocked)}
          alarm={meaning === 'edgeExit'}
          light={sensors.lightExit}
          align="end"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-ink-subtle">
          {t('scale.sensors.flags.title')}
        </span>
        <Flag
          ok={linkOk ? sensors.terminalStable : null}
          okLabel={t('scale.sensors.flags.stable')}
          badLabel={t('scale.sensors.flags.unstable')}
          badTone="info"
          noDataLabel={t('scale.sensors.flags.stableNoData')}
          pendingLabel={checking ? t('scale.sensors.flags.stableChecking') : undefined}
        />
        <Flag
          ok={linkOk ? sensors.zeroOk : null}
          okLabel={t('scale.sensors.flags.zeroOk')}
          badLabel={t('scale.sensors.flags.zeroOff')}
          badTone="warning"
          noDataLabel={t('scale.sensors.flags.zeroNoData')}
        />
        <Flag
          ok={linkOk}
          okLabel={t('scale.sensors.flags.linkOk')}
          badLabel={t('scale.sensors.flags.linkLost')}
          badTone="danger"
        />
      </div>
    </Card>
  );
}
