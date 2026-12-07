/**
 * Разделы карточки рейса: водитель, груз, окно, прогноз приезда, ход рейса, вес, камера, решения ИИ.
 */
import {
  MINUTE,
  REASON_CODES,
  VISIT_STATUSES,
  isPreGateStatus,
  type AiDecisionDTO,
  type PlateReadDTO,
  type ReasonCode,
  type VisitDTO,
  type VisitEventDTO,
  type VisitStatus,
  type WeightVerdict,
} from '@tz/shared';
import {
  BrainCircuit,
  CalendarClock,
  Camera,
  CircleCheck,
  History,
  Navigation,
  OctagonAlert,
  Package,
  Phone,
  Scale,
  ShieldCheck,
  TriangleAlert,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { useBootstrap } from '@/lib/bootstrap';
import { isTKey, LANG_OPTIONS, useT, type TFunction } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Badge, buttonClasses, StatusPill, type Tone } from '@/ui';
import { MaterialDot } from '../components/MaterialDot';
import { RiskWord, useLateRisk } from '../components/RiskWord';
import { wasMoved } from '../model/timeline';
import { DecisionRow } from './DecisionRow';
import { DrawerSection, Fact, FactList } from './DrawerSection';

// ───────────────────────────── Водитель ─────────────────────────────

export function DriverSection({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const language = LANG_OPTIONS.find((option) => option.lang === visit.driverLang)?.label ?? visit.driverLang;
  return (
    <DrawerSection icon={UserRound} title={t('dispatcher.drawer.sections.driver')}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-bold">{visit.driverName}</span>
        {visit.driverReliable && (
          <Badge tone="success" icon={<ShieldCheck aria-hidden="true" />}>
            {t('dispatcher.drawer.driverReliable')}
          </Badge>
        )}
        <Badge tone="neutral">{t('dispatcher.drawer.driverLang', { lang: language })}</Badge>
      </div>
      <a href={`tel:${visit.driverPhone}`} className={buttonClasses({ variant: 'secondary', size: 'md', className: 'self-start' })}>
        <Phone aria-hidden="true" />
        {t('dispatcher.drawer.callDriver', { phone: f.phone(visit.driverPhone) })}
      </a>
    </DrawerSection>
  );
}

// ───────────────────────────── Груз ─────────────────────────────

export function CargoSection({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const { materialName, supplierName } = useBootstrap();
  const counterparty = visit.supplierName ?? (visit.supplierId ? supplierName(visit.supplierId) : null);
  return (
    <DrawerSection icon={Package} title={t('dispatcher.drawer.sections.cargo')}>
      <FactList>
        <Fact label={t('dispatcher.drawer.material')}>
          <span className="inline-flex items-center gap-1.5">
            <MaterialDot materialId={visit.materialId} />
            {materialName(visit.materialId)}
          </span>
        </Fact>
        <Fact label={t(visit.direction === 'inbound' ? 'dispatcher.drawer.supplier' : 'dispatcher.drawer.customer')}>
          {counterparty ?? '—'}
        </Fact>
        <Fact label={t('dispatcher.drawer.waybill')}>
          {visit.waybillNumber ? <span className="font-mono">{visit.waybillNumber}</span> : <span className="text-ink-muted">{t('dispatcher.drawer.noWaybill')}</span>}
        </Fact>
        {visit.declaredNetKg !== null && <Fact label={t('dispatcher.drawer.declared')}>{f.kg(visit.declaredNetKg)}</Fact>}
      </FactList>
    </DrawerSection>
  );
}

// ───────────────────────────── Окно ─────────────────────────────

export function WindowSection({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(60_000);
  const slotMs = useBootstrap().settings.slotMinutes * MINUTE;
  const moved = wasMoved(visit);
  const current =
    visit.slotStart !== null && visit.slotEnd !== null
      ? `${f.window(visit.slotStart, visit.slotEnd)}, ${f.dayLabel(visit.slotStart, now)}`
      : t('dispatcher.drawer.noWindowAssigned');

  return (
    <DrawerSection icon={CalendarClock} title={t('dispatcher.drawer.sections.window')}>
      <FactList>
        <Fact label={t('dispatcher.drawer.currentWindow')}>
          <span className="font-mono font-bold">{current}</span>
        </Fact>
        {moved && visit.originalSlotStart !== null && (
          <Fact label={t('dispatcher.drawer.originalWindow')}>
            <span className="font-mono text-ink-muted line-through">
              {f.window(visit.originalSlotStart, visit.originalSlotStart + slotMs)}
            </span>
          </Fact>
        )}
      </FactList>
      <div className="flex flex-wrap gap-1.5">
        {visit.queuePosition !== null && (
          <Badge tone="info">{t('dispatcher.drawer.queuePosition', { position: String(visit.queuePosition) })}</Badge>
        )}
        {visit.autoMoves > 0 && <Badge tone="warning">{t('dispatcher.drawer.movedByAi', { count: visit.autoMoves })}</Badge>}
        {visit.standby && <Badge tone="warning">{t('dispatcher.drawer.standby')}</Badge>}
        {visit.priorityReasons.map((reason) => (
          <Badge key={reason} tone="brand">
            {t(`reasons.short.${reason}`)}
          </Badge>
        ))}
        <Badge tone="neutral">{t('dispatcher.drawer.channel', { channel: t(`dispatcher.channel.${visit.channel}`) })}</Badge>
      </div>
      {visit.holdReason && <HoldReason reason={visit.holdReason} />}
      <p className="text-xs text-ink-subtle">{t('dispatcher.drawer.passCode', { code: visit.passCode })}</p>
    </DrawerSection>
  );
}

/** Причина проверки бывает кодом тревоги (weight_discrepancy) или текстом охраны/диспетчера. */
function HoldReason({ reason }: { reason: string }) {
  const t = useT();
  const titleKey = `alerts.${reason}.title`;
  const text = isTKey(titleKey) ? t(titleKey) : reason;
  return (
    <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-sm font-semibold text-warning-ink">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {t('dispatcher.drawer.holdReason', { reason: text })}
    </p>
  );
}

// ───────────────────────────── Прогноз ─────────────────────────────

/** Пробки показываем, только когда они заметно замедляют дорогу (больше чем на 5 %). */
const TRAFFIC_NOTICEABLE = 1.05;

export function PredictionSection({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(30_000);
  const { eta } = visit;
  const risk = useLateRisk(eta.pLate);
  if (!isPreGateStatus(visit.status)) return null;
  return (
    <DrawerSection icon={Navigation} title={t('dispatcher.drawer.sections.prediction')}>
      {eta.at === null ? (
        <p className="text-sm text-ink-muted">{t('dispatcher.drawer.noPrediction')}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-lg font-bold">
              {eta.p10At !== null && eta.p90At !== null
                ? t('dispatcher.drawer.arrives', { range: f.window(eta.p10At, eta.p90At) })
                : t('dispatcher.drawer.arrivesAt', { time: f.time(eta.at) })}
            </span>
            {risk && <RiskWord level={risk} className="text-sm" />}
          </div>
          <FactList>
            <Fact label={t('dispatcher.drawer.source')}>{t(`dispatcher.source.${eta.source}`)}</Fact>
            {eta.distanceKm !== null && (
              <Fact label={t('dispatcher.drawer.distance')}>{`${f.number(eta.distanceKm)} ${t('common.units.km')}`}</Fact>
            )}
            {eta.speedKmh !== null && eta.speedKmh > 0 && (
              <Fact label={t('dispatcher.drawer.speed')}>{`${f.number(eta.speedKmh)} ${t('common.units.kmh')}`}</Fact>
            )}
            {eta.trafficFactor !== null && eta.trafficFactor >= TRAFFIC_NOTICEABLE && (
              <Fact label={t('dispatcher.drawer.traffic')}>{t('dispatcher.drawer.trafficSlow', { pct: f.percent((eta.trafficFactor - 1) * 100) })}</Fact>
            )}
          </FactList>
          {eta.updatedAt !== null && (
            <p className="text-xs text-ink-subtle">{t('dispatcher.drawer.updated', { time: f.relative(eta.updatedAt, now) })}</p>
          )}
        </>
      )}
    </DrawerSection>
  );
}

// ───────────────────────────── Вес ─────────────────────────────

const VERDICT_VIEW: Readonly<Record<WeightVerdict, { tone: Tone; icon: LucideIcon }>> = {
  ok: { tone: 'success', icon: CircleCheck },
  warning: { tone: 'warning', icon: TriangleAlert },
  critical: { tone: 'danger', icon: OctagonAlert },
};

export function WeightsSection({ visit }: { visit: VisitDTO }) {
  const t = useT();
  const f = useFormat();
  const { weights, times } = visit;
  if (weights.firstKg === null && weights.secondKg === null) return null;
  // Привоз: брутто на въезде, тара на выезде; вывоз — наоборот.
  const inbound = visit.direction === 'inbound';
  const firstLabel = t(inbound ? 'dispatcher.drawer.weights.gross' : 'dispatcher.drawer.weights.tare');
  const secondLabel = t(inbound ? 'dispatcher.drawer.weights.tare' : 'dispatcher.drawer.weights.gross');
  const pending = t('dispatcher.drawer.weights.pending');
  const withTime = (kg: number | null, at: number | null) => (kg === null ? pending : at === null ? f.kg(kg) : `${f.kg(kg)} · ${f.time(at)}`);

  return (
    <DrawerSection icon={Scale} title={t('dispatcher.drawer.sections.weights')}>
      <FactList>
        <Fact label={`${t('dispatcher.drawer.weights.firstIn')} (${firstLabel})`}>{withTime(weights.firstKg, times.weigh1At)}</Fact>
        <Fact label={`${t('dispatcher.drawer.weights.second')} (${secondLabel})`}>{withTime(weights.secondKg, times.weigh2At)}</Fact>
        {weights.netKg !== null && (
          <Fact label={t('dispatcher.drawer.weights.net')}>
            <span className="font-bold">{f.kg(weights.netKg)}</span>
          </Fact>
        )}
        {visit.declaredNetKg !== null && <Fact label={t('dispatcher.drawer.weights.declared')}>{f.kg(visit.declaredNetKg)}</Fact>}
        {weights.diffKg !== null && (
          // Знак как на весовой и в отчёте: накладная − факт, «+» — в накладной больше, чем привезли.
          <Fact label={t('dispatcher.drawer.weights.diff')}>
            {f.kgSigned(weights.diffKg)}
            {weights.diffPct !== null && ` (${f.percentSigned(weights.diffPct, 2)})`}
          </Fact>
        )}
        {weights.toleranceKg !== null && <Fact label={t('dispatcher.drawer.weights.tolerance')}>± {f.kg(weights.toleranceKg)}</Fact>}
      </FactList>
      {weights.verdict && (
        <StatusPill
          tone={VERDICT_VIEW[weights.verdict].tone}
          icon={VERDICT_VIEW[weights.verdict].icon}
          label={t(`dispatcher.drawer.weights.verdicts.${weights.verdict}`)}
          variant={weights.verdict === 'ok' ? 'soft' : 'solid'}
          className="self-start"
        />
      )}
      {visit.reweighRequestedAt !== null && <Badge tone="warning">{t('dispatcher.drawer.weights.reweigh')}</Badge>}
    </DrawerSection>
  );
}

// ───────────────────────────── Ход рейса ─────────────────────────────

function isVisitStatus(value: unknown): value is VisitStatus {
  return typeof value === 'string' && (VISIT_STATUSES as readonly string[]).includes(value);
}

function isReasonCode(value: unknown): value is ReasonCode {
  return typeof value === 'string' && (REASON_CODES as readonly string[]).includes(value);
}

function useDescribeEvent(): (event: VisitEventDTO) => string {
  const t = useT();
  const status = (s: VisitStatus) => t(`common.visitStatus.${s}`);
  return (event) => {
    const reason = isReasonCode(event.data.reason) ? t('dispatcher.event.reason', { reason: t(`reasons.short.${event.data.reason}`) }) : null;
    let text: string;
    if (event.type === 'status' && event.data.recall === true) {
      text = t('dispatcher.event.recalled');
    } else if (event.type === 'queue_move') {
      text =
        typeof event.data.position === 'number'
          ? t('dispatcher.event.queueMove', { position: event.data.position })
          : t('dispatcher.event.queueAuto');
    } else if (event.type === 'status' && isVisitStatus(event.data.to)) {
      text = isVisitStatus(event.data.from)
        ? t('dispatcher.event.status', { from: status(event.data.from), to: status(event.data.to) })
        : t('dispatcher.event.created', { to: status(event.data.to) });
    } else if (event.type === 'confirmed') {
      text = t('dispatcher.event.confirmed');
    } else {
      // Новые типы событий сервера показываем кодом — лучше, чем потерять запись в журнале.
      text = event.type;
    }
    return reason ? `${text} · ${reason}` : text;
  };
}

function actorLabel(actor: string, t: TFunction): string {
  const key = `dispatcher.actor.${actor}`;
  return isTKey(key) ? t(key) : actor;
}

export function TimelineSection({ events }: { events: readonly VisitEventDTO[] | undefined }) {
  const t = useT();
  const f = useFormat();
  const describe = useDescribeEvent();
  const ordered = [...(events ?? [])].sort((a, b) => a.at - b.at);
  return (
    <DrawerSection icon={History} title={t('dispatcher.drawer.sections.timeline')}>
      {ordered.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('dispatcher.drawer.timelineEmpty')}</p>
      ) : (
        <ol className="relative flex flex-col gap-2 border-l-2 border-line pl-4">
          {ordered.map((event) => (
            <li key={event.id} className="relative text-sm">
              <span aria-hidden="true" className="absolute -left-[1.4rem] top-1.5 size-2.5 rounded-full border-2 border-surface bg-primary" />
              <span className="font-mono text-xs text-ink-subtle">{f.time(event.at)}</span>
              <span className="ml-2 text-xs font-semibold text-ink-muted">{actorLabel(event.actor, t)}</span>
              <p className="text-ink">{describe(event)}</p>
            </li>
          ))}
        </ol>
      )}
    </DrawerSection>
  );
}

// ───────────────────────────── Камера ─────────────────────────────

export function PlateReadsSection({ reads }: { reads: readonly PlateReadDTO[] | undefined }) {
  const t = useT();
  const f = useFormat();
  if (!reads) return null;
  return (
    <DrawerSection icon={Camera} title={t('dispatcher.drawer.sections.plateReads')}>
      {reads.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('dispatcher.drawer.plateReads.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {[...reads]
            .sort((a, b) => b.at - a.at)
            .map((read) => (
              <li key={read.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-surface-2 px-3 py-2 text-sm">
                <span className="font-mono text-xs text-ink-subtle">{f.timeWithSeconds(read.at)}</span>
                <span className="font-mono font-semibold">{t('dispatcher.drawer.plateReads.read', { raw: read.raw })}</span>
                <Badge tone={read.decision === 'auto_open' ? 'success' : read.decision === 'deny' ? 'danger' : 'info'}>
                  {t(`dispatcher.drawer.plateReads.decision.${read.decision}`)}
                </Badge>
                {read.decision === 'confirm' && <span className="text-xs text-ink-muted">{t('dispatcher.drawer.plateReads.unsure')}</span>}
              </li>
            ))}
        </ul>
      )}
    </DrawerSection>
  );
}

// ───────────────────────────── Решения ИИ ─────────────────────────────

/** decisions — уже отобраны по рейсу и отсортированы (model/decisions → visitDecisions). */
export function VisitDecisionsSection({ decisions, visitStatus }: { decisions: readonly AiDecisionDTO[]; visitStatus: VisitStatus }) {
  const t = useT();
  if (decisions.length === 0) return null;
  return (
    <DrawerSection icon={BrainCircuit} title={t('dispatcher.drawer.sections.decisions')}>
      <ul className="-mx-3.5 divide-y divide-line">
        {decisions.map((decision) => (
          <DecisionRow key={decision.id} decision={decision} visitStatus={visitStatus} />
        ))}
      </ul>
    </DrawerSection>
  );
}
