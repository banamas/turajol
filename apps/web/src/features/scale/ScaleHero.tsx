/**
 * Главное на весовой (docs/DATA_PRINCIPLES.md §1): одно крупное состояние — «Весы свободны / Заезжайте /
 * Взвешивание… / Готово: вес совпал / Расхождение: задержать», — кто на платформе, что везёт, сколько
 * по накладной и итог в кг и словами. Рядом — табло живого веса.
 * Вес фиксируется сам при стабилизации (PRODUCT.md W-01); если стабилизации нет минуту — просим записать вручную.
 * Пока машина стоит не целиком (колесо на краю), записать вручную нельзя: вес был бы занижен —
 * это известная схема обмана «ось мимо весов». Кнопка видна, но выключена, и рядом сказано почему.
 * Луч перекрыт дольше 2 минут — скорее неисправен датчик: кнопка снова доступна, но только для
 * введённого числа (manualCapture.ts), чтобы весы не стояли до приезда наладчика.
 */
import type { ScaleStateDTO, VisitDTO } from '@tz/shared';
import { PenLine, Printer } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Button, cn, PlateBadge, TONE_BORDER, TONE_SOLID } from '@/ui';
import { BEAM_STUCK_MS, manualButtonBlocked } from './manualCapture';
import { ManualCaptureDialog } from './ManualCaptureDialog';
import { PhaseText } from './PhaseText';
import { offlineTruckShown, PHASE_META, platformStep, scalePhase, type ScalePhase } from './scalePhase';
import type { PlatformEdge } from './usePlatformEdge';
import type { ScaleActions } from './useScale';
import type { ScaleAlerts } from './useScaleAlerts';
import { grossAndTare, weighsLoaded } from './weighing';
import { WeightDisplay } from './WeightDisplay';

/**
 * Через сколько без стабилизации передаём решение весовщику (research §3.2). Считаем по реальным часам:
 * весовщик ждёт в реальном времени, а ускоренное время демо иначе поднимало бы тревогу через секунду.
 */
const STABILITY_TIMEOUT_MS = 60_000;

/** Реальное время, когда на платформе началось текущее взвешивание (сбрасывается при смене машины или шага). */
function useWeighingStartedAt(key: string): number {
  const [since, setSince] = useState(() => ({ key, at: Date.now() }));
  if (since.key !== key) {
    const next = { key, at: Date.now() };
    setSince(next);
    return next.at;
  }
  return since.at;
}

/** Прошло ли timeoutMs реального времени с момента since; перерисовывает компонент, когда срок наступит. */
function useTimedOut(since: number, timeoutMs: number): boolean {
  const deadline = since + timeoutMs;
  const [, setTick] = useState(0);
  useEffect(() => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setTick((n) => n + 1), remaining);
    return () => window.clearTimeout(timer);
  }, [deadline]);
  return Date.now() >= deadline;
}

/** Когда видна кнопка ручной записи (при «колесо на краю» — выключенная, с причиной). */
const CAN_CAPTURE: ReadonlySet<ScalePhase> = new Set(['offline', 'driveOn', 'weighing', 'stalled', 'edge']);

/** Кто на платформе: номер, груз и откуда, какое взвешивание, сколько по накладной. */
function TruckLine({
  visit,
  plate,
  step,
  done,
}: {
  visit: VisitDTO | undefined;
  plate: string;
  step: 'first' | 'second';
  done: boolean;
}) {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const loaded = visit ? weighsLoaded(visit.direction, step) : null;
  const facts = visit
    ? [
        materialName(visit.materialId),
        visit.supplierName,
        `${t(`scale.truck.step.${step}`)}${loaded === null ? '' : `, ${t(loaded ? 'scale.truck.loaded' : 'scale.truck.empty')}`}`,
      ].filter((part): part is string => Boolean(part))
    : [];
  const firstKg = visit?.weights.firstKg ?? null;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <PlateBadge plate={plate} size="xl" />
      {visit && (
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-lg font-bold text-ink">{facts.join(' · ')}</p>
          {!done && (
            <p className="text-ink-muted">
              {visit.declaredNetKg !== null
                ? t('scale.truck.declared', { kg: f.kg(visit.declaredNetKg) })
                : t('scale.truck.noWaybill')}
              {step === 'second' && firstKg !== null && visit.times.weigh1At !== null && (
                <> · {t('scale.truck.firstWas', { kg: f.kg(firstKg), time: f.time(visit.times.weigh1At) })}</>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Cell({
  label,
  children,
  emphasis = false,
}: {
  label: string;
  children: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-0.5 rounded-xl px-3 py-2',
        emphasis ? 'bg-primary-soft' : 'bg-surface-2',
      )}
    >
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className={cn('font-mono font-bold text-ink', emphasis ? 'text-2xl' : 'text-lg')}>{children}</dd>
    </div>
  );
}

/** Брутто, тара, нетто и накладная — цифры, на которые опирается итог. */
export function WeightNumbers({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const { firstKg, secondKg, netKg } = visit.weights;
  if (firstKg === null || secondKg === null) return null;
  const { grossKg, tareKg } = grossAndTare(visit.direction, firstKg, secondKg);
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Cell label={t('scale.result.gross')}>{f.kg(grossKg)}</Cell>
      <Cell label={t('scale.result.tare')}>{f.kg(tareKg)}</Cell>
      <Cell label={t('scale.result.net')} emphasis>
        {netKg !== null ? f.kg(netKg) : '—'}
      </Cell>
      <Cell label={t('scale.result.declared')}>
        {visit.declaredNetKg !== null ? f.kg(visit.declaredNetKg) : t('scale.truck.noWaybill')}
      </Cell>
    </dl>
  );
}

/**
 * «Записать вручную…»: выключена, пока машина стоит не целиком, — с причиной рядом.
 * Луч завис (beamStuck) — снова доступна, а рядом сказано, что, вероятно, неисправен датчик.
 */
function ManualCaptureButton({
  phase,
  beamStuck,
  onOpen,
}: {
  phase: ScalePhase;
  beamStuck: boolean;
  onOpen: () => void;
}) {
  const t = useT();
  const reasonId = useId();
  const blocked = manualButtonBlocked(phase, beamStuck);
  const stuckNote = phase === 'edge' && beamStuck;
  const urgent = phase === 'stalled' || phase === 'offline' || stuckNote;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        variant={urgent ? 'primary' : 'secondary'}
        size={urgent ? 'lg' : 'md'}
        icon={<PenLine aria-hidden="true" />}
        disabled={blocked}
        aria-describedby={blocked || stuckNote ? reasonId : undefined}
        onClick={onOpen}
      >
        {t('scale.truck.manual')}
      </Button>
      {blocked && (
        <p id={reasonId} className="text-sm font-semibold text-danger-ink">
          {t('scale.truck.manualBlocked')}
        </p>
      )}
      {stuckNote && (
        <p id={reasonId} className="text-sm font-semibold text-warning-ink">
          {t('scale.truck.manualBeamStuck', { minutes: BEAM_STUCK_MS / 60_000 })}
        </p>
      )}
    </div>
  );
}

export interface ScaleHeroProps {
  state: ScaleStateDTO;
  visit: VisitDTO | undefined;
  actions: ScaleActions;
  /** Стоит ли машина не целиком и куда ей сдвинуться (usePlatformEdge). */
  edge: PlatformEdge;
  /** Открытые тревоги этих весов: подсказка водителю ушла, очередь перенаправлена. */
  alerts: ScaleAlerts;
  onPrint: (visit: VisitDTO) => void;
}

export function ScaleHero({ state, visit, actions, edge, alerts, onPrint }: ScaleHeroProps) {
  const t = useT();
  const [manualOpen, setManualOpen] = useState(false);
  const step = platformStep(state, visit);
  const startedAt = useWeighingStartedAt(`${state.visitId ?? 'none'}:${step}`);
  const stalled = useTimedOut(startedAt, STABILITY_TIMEOUT_MS);
  const phase = scalePhase({ state, visit, stalled, edge: edge.held });
  const meta = PHASE_META[phase];
  const plate = state.plate ?? visit?.plate ?? '';
  const done = phase.startsWith('done');
  // Без связи сервер держит номер последней машины, даже если она уже съехала (выезд он видит по весу):
  // её карточку и ручной ввод показываем, только если она правда стоит на весах с незаписанным весом.
  const truckShown =
    state.visitId !== null &&
    (phase !== 'offline' || offlineTruckShown(state, visit, alerts.offline ? alerts.offline.visitId : undefined));

  return (
    <section
      aria-labelledby="scale-hero-title"
      className={cn(
        'grid gap-5 rounded-2xl border-2 bg-surface p-4 text-ink shadow-raised sm:p-5 xl:grid-cols-[minmax(0,1fr)_minmax(280px,360px)] 2xl:grid-cols-[minmax(0,1fr)_minmax(380px,520px)]',
        TONE_BORDER[meta.tone],
      )}
    >
      <div className="flex min-w-0 flex-col gap-4" aria-live="polite">
        <h2
          id="scale-hero-title"
          className={cn(
            'inline-flex max-w-full items-center gap-3 self-start rounded-2xl px-5 py-2.5 font-display text-3xl font-extrabold leading-tight 2xl:text-4xl',
            TONE_SOLID[meta.tone],
          )}
        >
          <meta.icon aria-hidden="true" className="size-9 shrink-0" />
          {t(`scale.phase.${phase}`)}
        </h2>
        <div className="flex flex-col gap-1 text-lg text-ink">
          <PhaseText phase={phase} state={state} visit={visit} edge={edge} alerts={alerts} />
        </div>
        {truckShown && plate && <TruckLine visit={visit} plate={plate} step={step} done={done} />}
        {done && visit && step === 'second' && <WeightNumbers visit={visit} />}
        <div className="flex flex-wrap gap-2">
          {truckShown && CAN_CAPTURE.has(phase) && (
            <ManualCaptureButton phase={phase} beamStuck={edge.stuck} onOpen={() => setManualOpen(true)} />
          )}
          {done && visit && step === 'second' && (
            <Button variant="secondary" icon={<Printer aria-hidden="true" />} onClick={() => onPrint(visit)}>
              {t('scale.result.print')}
            </Button>
          )}
        </div>
      </div>
      <WeightDisplay state={state} className="self-start" />
      {state.visitId && truckShown && (
        <ManualCaptureDialog
          open={manualOpen}
          onClose={() => setManualOpen(false)}
          visitId={state.visitId}
          plate={plate}
          liveKg={state.online ? state.kg : null}
          block={state.captureBlock}
          beamStuck={edge.stuck}
          actions={actions}
        />
      )}
    </section>
  );
}
