/**
 * «Требует решения сейчас»: тревоги и предложения ИИ, самые срочные — сверху.
 * Каждая запись отвечает на три вопроса: что случилось, чем грозит, что сделать (кнопка рядом).
 * Ниже — свёрнутый список «ИИ сделал сам за час» с отменой в один клик.
 */
import type { AlertDTO, AlertSeverity, AiDecisionDTO, VisitDTO } from '@tz/shared';
import {
  BrainCircuit,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronDown,
  DoorOpen,
  FileBarChart,
  Info,
  LocateFixed,
  LogOut,
  OctagonAlert,
  Phone,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { Badge, Button, buttonClasses, cn, IconButton, PlateBadge, StatusPill, type Tone } from '@/ui';
import { Section } from '../components/Section';
import { useFreshIds } from '../components/useFreshIds';
import { useAlertCommand, useReleaseVisit } from '../data/actions';
import { useDispatcherData } from '../data/snapshot';
import { DecisionButtons, DecisionRow, KIND_ICON } from '../drawer/DecisionRow';
import { HoldDialog, MoveWindowDialog } from '../drawer/VisitDialogs';
import { alertAction, alertScaleId, isWeightAlert, scaleScreenPath } from '../model/alertActions';
import { decisionItems, recentAiActions, type DecisionItem } from '../model/board';
import { useMapFocus } from '../map/mapFocus';
import { useAlertText } from '../text/alertText';
import { useDecisionText } from '../text/decisionText';

export const SEVERITY_VIEW: Readonly<Record<AlertSeverity, { tone: Tone; icon: LucideIcon; edge: string }>> = {
  critical: { tone: 'danger', icon: OctagonAlert, edge: 'border-l-danger' },
  warning: { tone: 'warning', icon: TriangleAlert, edge: 'border-l-warning' },
  info: { tone: 'info', icon: Info, edge: 'border-l-primary' },
};

function ItemShell({ edge, fresh, children }: { edge: string; fresh: boolean; children: ReactNode }) {
  return (
    <li
      className={cn(
        'flex flex-col gap-1.5 border-l-4 px-3.5 py-2.5 transition-[background-color,box-shadow] duration-1000',
        edge,
        fresh && 'bg-amber-soft shadow-[inset_0_0_0_2px_var(--color-amber)] motion-safe:animate-pop-in',
      )}
    >
      {children}
    </li>
  );
}

/** Экран весовой с нужными весами — в новой вкладке, как КПП: панель диспетчера остаётся открытой. */
function ScaleLink({ scaleId, variant }: { scaleId: string | null; variant: 'primary' | 'ghost' }) {
  const t = useT();
  return (
    <a
      href={scaleScreenPath(scaleId)}
      target="_blank"
      rel="noopener"
      className={buttonClasses({ variant, size: 'sm' })}
    >
      <Scale aria-hidden="true" />
      {t('alerts.actions.scale')}
    </a>
  );
}

/** Кнопка по смыслу тревоги: задержать, перенести, позвонить… */
function AlertPrimary({ alert, visit }: { alert: AlertDTO; visit: VisitDTO | undefined }) {
  const t = useT();
  const { material } = useBootstrap();
  const { showObject } = useMapFocus();
  const release = useReleaseVisit();
  const describe = useAlertText();
  const [dialog, setDialog] = useState<'hold' | 'move' | null>(null);
  const action = alertAction(alert, visit);
  if (!action) return null;
  switch (action) {
    case 'hold':
      return (
        <>
          <Button size="sm" variant="danger" icon={<ShieldAlert aria-hidden="true" />} onClick={() => setDialog('hold')}>
            {t('dispatcher.decide.actions.hold')}
          </Button>
          {visit && <HoldDialog visit={visit} open={dialog === 'hold'} onClose={() => setDialog(null)} defaultReason={describe(alert).title} />}
        </>
      );
    case 'release':
      return visit ? (
        <Button size="sm" variant="success" icon={<LogOut aria-hidden="true" />} loading={release.isPending} onClick={() => release.mutate({ id: visit.id })}>
          {t('dispatcher.decide.actions.release')}
        </Button>
      ) : null;
    case 'move':
      return (
        <>
          <Button size="sm" variant="primary" icon={<CalendarClock aria-hidden="true" />} onClick={() => setDialog('move')}>
            {t('dispatcher.decide.actions.move')}
          </Button>
          {visit && <MoveWindowDialog visit={visit} open={dialog === 'move'} onClose={() => setDialog(null)} />}
        </>
      );
    case 'callDriver':
      return visit ? (
        <a href={`tel:${visit.driverPhone}`} className={buttonClasses({ variant: 'primary', size: 'sm' })}>
          <Phone aria-hidden="true" />
          {t('dispatcher.decide.actions.callDriver')}
        </a>
      ) : null;
    case 'gate':
      return (
        <a href="/gate" target="_blank" rel="noopener" className={buttonClasses({ variant: 'primary', size: 'sm' })}>
          <DoorOpen aria-hidden="true" />
          {t('dispatcher.decide.actions.gate')}
        </a>
      );
    case 'scale':
      return <ScaleLink scaleId={alertScaleId(alert)} variant="primary" />;
    case 'report':
      return (
        <a href="/report" target="_blank" rel="noopener" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
          <FileBarChart aria-hidden="true" />
          {t('dispatcher.decide.actions.report')}
        </a>
      );
    case 'stock': {
      const pointId = alert.materialId ? material(alert.materialId)?.pointId : undefined;
      return pointId ? (
        <Button size="sm" variant="secondary" icon={<Warehouse aria-hidden="true" />} onClick={() => showObject(pointId)}>
          {t('dispatcher.decide.actions.stock')}
        </Button>
      ) : null;
    }
  }
}

function AlertItemBase({ alert, fresh }: { alert: AlertDTO; fresh: boolean }) {
  const t = useT();
  const f = useFormat();
  const describe = useAlertText();
  const { visitById } = useDispatcherData();
  const { showVisit } = useMapFocus();
  const command = useAlertCommand();
  const visit = alert.visitId ? visitById(alert.visitId) : undefined;
  const view = SEVERITY_VIEW[alert.severity];
  const { title, text } = describe(alert);
  const pending = command.isPending ? command.variables?.action : null;
  // Тревога про весы, а главная кнопка — другая (позвонить водителю): весовая — второй ссылкой.
  const scaleId = alertScaleId(alert);
  const extraScaleLink = scaleId !== null && alertAction(alert, visit) !== 'scale';

  return (
    <ItemShell edge={view.edge} fresh={fresh}>
      <div className="flex items-center gap-1.5">
        <StatusPill tone={view.tone} icon={view.icon} label={t(`alerts.severity.${alert.severity}`)} size="sm" variant={alert.status === 'open' ? 'solid' : 'soft'} />
        {alert.status === 'ack' && <Badge tone="neutral" icon={<Check aria-hidden="true" />}>{t('dispatcher.decide.inWork')}</Badge>}
        {alert.plate && <PlateBadge plate={alert.plate} size="sm" />}
        <time dateTime={new Date(alert.at).toISOString()} className="ml-auto font-mono text-xs text-ink-subtle">
          {f.time(alert.at)}
        </time>
      </div>
      <p className="font-bold leading-snug text-ink">{title}</p>
      <p className="text-sm leading-snug text-ink-muted">{text}</p>
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <AlertPrimary alert={alert} visit={visit} />
        {extraScaleLink && <ScaleLink scaleId={scaleId} variant="ghost" />}
        {alert.status === 'open' && (
          <Button size="sm" variant="ghost" icon={<Check aria-hidden="true" />} loading={pending === 'ack'} disabled={command.isPending} onClick={() => command.mutate({ id: alert.id, action: 'ack' })}>
            {t('dispatcher.decide.ack')}
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          icon={isWeightAlert(alert) ? <ShieldCheck aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}
          loading={pending === 'resolve'}
          disabled={command.isPending}
          onClick={() => command.mutate({ id: alert.id, action: 'resolve' })}
        >
          {t(isWeightAlert(alert) ? 'dispatcher.decide.pass' : 'dispatcher.decide.resolve')}
        </Button>
        {visit && <IconButton size="sm" className="ml-auto" icon={<LocateFixed />} label={t('dispatcher.decide.show')} onClick={() => showVisit(visit.id)} />}
      </div>
    </ItemShell>
  );
}

const AlertItem = memo(AlertItemBase);

function SuggestionItemBase({ decision, fresh }: { decision: AiDecisionDTO; fresh: boolean }) {
  const t = useT();
  const f = useFormat();
  const explain = useDecisionText();
  const { visitById } = useDispatcherData();
  const { showVisit } = useMapFocus();
  const KindIcon = KIND_ICON[decision.kind];
  return (
    <ItemShell edge="border-l-amber" fresh={fresh}>
      <div className="flex items-center gap-1.5">
        <StatusPill tone="brand" icon={Sparkles} label={t('dispatcher.decide.suggestion')} size="sm" variant="solid" />
        <KindIcon aria-hidden="true" className="size-4 text-amber-ink" />
        <time dateTime={new Date(decision.at).toISOString()} className="ml-auto font-mono text-xs text-ink-subtle">
          {f.time(decision.at)}
        </time>
      </div>
      <p className="text-sm leading-snug text-ink">{explain(decision)}</p>
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <DecisionButtons decision={decision} visitStatus={visitById(decision.visitId)?.status} />
        <IconButton size="sm" className="ml-auto" icon={<LocateFixed />} label={t('dispatcher.decide.show')} onClick={() => showVisit(decision.visitId)} />
      </div>
    </ItemShell>
  );
}

const SuggestionItem = memo(SuggestionItemBase);

/** Что ИИ сделал сам за последний час — свёрнуто, раскрывается для проверки и отмены. */
function AiDone({ decisions }: { decisions: readonly AiDecisionDTO[] }) {
  const t = useT();
  const { visitById } = useDispatcherData();
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-line">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-sm hover:bg-surface-2"
      >
        <BrainCircuit aria-hidden="true" className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1">
          <span className="font-semibold">{t('dispatcher.decide.aiDone', { count: decisions.length })}</span>
          <span className="block text-xs text-ink-muted">{t('dispatcher.decide.aiDoneHint')}</span>
        </span>
        <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-ink-muted transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="divide-y divide-line bg-surface-2/40">
          {decisions.map((d) => (
            <DecisionRow key={d.id} decision={d} visitStatus={visitById(d.visitId)?.status} />
          ))}
        </ul>
      )}
    </div>
  );
}

export function DecideSection() {
  const t = useT();
  const { snapshot } = useDispatcherData();
  const now = usePlantNow(60_000);
  const items = useMemo((): DecisionItem[] => decisionItems(snapshot.alerts, snapshot.decisions), [snapshot.alerts, snapshot.decisions]);
  const aiDone = useMemo(() => recentAiActions(snapshot.decisions, now), [snapshot.decisions, now]);
  const fresh = useFreshIds(items.map((i) => i.id));
  const critical = items.some((i) => i.severity === 'critical');

  return (
    <Section
      icon={ShieldAlert}
      title={t('dispatcher.decide.title')}
      meta={
        items.length > 0 && (
          <Badge tone={critical ? 'danger' : 'warning'} variant="solid">
            {items.length}
          </Badge>
        )
      }
    >
      {items.length === 0 ? (
        <div className="flex items-start gap-2.5 px-3.5 py-3">
          <CheckCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
          <div>
            <p className="font-semibold text-ink">{t('dispatcher.decide.empty')}</p>
            <p className="text-sm text-ink-muted">{t('dispatcher.decide.emptyHint')}</p>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((item) =>
            item.kind === 'alert' ? (
              <AlertItem key={item.id} alert={item.alert} fresh={fresh.has(item.id)} />
            ) : (
              <SuggestionItem key={item.id} decision={item.decision} fresh={fresh.has(item.id)} />
            ),
          )}
        </ul>
      )}
      {aiDone.length > 0 && <AiDone decisions={aiDone} />}
    </Section>
  );
}
