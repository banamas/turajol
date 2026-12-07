/**
 * Сценарии демо: одна кнопка — одна ситуация завода, которую система должна заметить и обработать.
 * Две группы: «Рейсы и вес» и «Сбои оборудования» (датчики весов и КПП). У каждой кнопки — что увидит
 * жюри (одна строка) и ссылка на экран, где это видно (открывается в новой вкладке — пульт остаётся).
 * Результат запуска — тост со ссылкой на рейс или экран. Сбой, взведённый на следующую машину
 * (сервер не назвал номер), — тост «Сработает…», а когда сбой случится — второй тост с машиной и местом.
 */
import { formatPlate, type DashboardSnapshot, type DemoScenario } from '@tz/shared';
import { ExternalLink, Play } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { getPlantNow } from '@/lib/store';
import { toast } from '@/lib/toast';
import { useFormat } from '@/lib/useFormat';
import { Card, CardHeader, cn, Spinner } from '@/ui';
import {
  armedPlace,
  SCENARIO_GROUPS,
  SCENARIO_ICONS,
  scenarioGroup,
  scenarioPath,
  type ScenarioGroup,
  type ScreenContext,
} from './scenarioMeta';
import { useArmedFaults, type FaultFired } from './useArmedFaults';
import type { DemoActions } from './useDemoActions';

interface LaunchRecord {
  id: number;
  scenario: DemoScenario;
  at: number;
  plate: string | null;
}

interface ScenarioItemProps {
  scenario: DemoScenario;
  running: DemoScenario | undefined;
  screenPath: string;
  onLaunch: (scenario: DemoScenario) => void;
}

/** Кнопка запуска (что произойдёт) и под ней — где смотреть, ссылкой на экран. */
function ScenarioItem({ scenario, running, screenPath, onLaunch }: ScenarioItemProps) {
  const t = useT();
  const Icon = SCENARIO_ICONS[scenario];
  const isRunning = running === scenario;
  return (
    <li
      className={cn(
        'flex flex-col overflow-hidden rounded-xl border-2 transition-colors',
        isRunning
          ? 'border-amber bg-amber-soft'
          : 'border-line bg-surface has-[button:hover]:border-primary has-[button:hover]:bg-primary-soft',
      )}
    >
      <button
        type="button"
        disabled={running !== undefined}
        onClick={() => onLaunch(scenario)}
        className="flex items-start gap-3 px-3 pb-1.5 pt-2.5 text-left disabled:opacity-60"
      >
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-lg bg-navy text-amber"
        >
          {isRunning ? <Spinner size="sm" /> : <Icon className="size-5" />}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="font-bold text-ink">{t(`demo.scenarios.${scenario}.title`)}</span>
          <span className="text-sm leading-snug text-ink-muted">
            {t(`demo.scenarios.${scenario}.description`)}
          </span>
        </span>
      </button>
      <a
        href={screenPath}
        target="_blank"
        rel="noopener"
        className="ml-[3.75rem] mb-2 inline-flex items-center gap-1 self-start rounded text-xs font-semibold text-primary-ink underline-offset-2 hover:underline"
      >
        {t(`demo.scenarios.${scenario}.look`)}
        <ExternalLink aria-hidden="true" className="size-3.5" />
        <span className="sr-only">{t('demo.scenario.newTab')}</span>
      </a>
    </li>
  );
}

function GroupHeading({ group }: { group: ScenarioGroup }) {
  const t = useT();
  return (
    <div className="flex flex-col gap-0.5">
      <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted">
        {t(`demo.scenario.groups.${group}`)}
      </h3>
      {group === 'faults' && <p className="text-xs text-ink-subtle">{t('demo.scenario.faultsHint')}</p>}
    </div>
  );
}

export interface ScenarioCardProps {
  actions: DemoActions;
  /** Снимок завода: у какой машины колесо на краю — на каких она весах. */
  snapshot: DashboardSnapshot | undefined;
}

export function ScenarioCard({ actions, snapshot }: ScenarioCardProps) {
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const { scales, scaleName, gateName } = useBootstrap();
  const [log, setLog] = useState<readonly LaunchRecord[]>([]);
  const nextId = useRef(1);
  const running = actions.scenario.isPending ? actions.scenario.variables : undefined;
  const screens: ScreenContext = { scaleIds: scales.map((scale) => scale.id) };

  // Взведённый сбой сработал: называем машину и место, дописываем номер в журнал.
  const onFired = (fired: FaultFired) => {
    const record = log.find((item) => item.id === fired.id);
    setLog((items) => items.map((item) => (item.id === fired.id ? { ...item, plate: fired.plate } : item)));
    const scenario = record?.scenario ?? (fired.place === 'scale' ? 'axle_off_platform' : 'gate_obstacle');
    const place = fired.place === 'scale' ? scaleName(fired.placeId) : gateName(fired.placeId);
    const target = scenarioPath(scenario, {
      ...screens,
      scaleId: fired.place === 'scale' ? fired.placeId : null,
    });
    toast.success(t('demo.scenario.fired', { title: t(`demo.scenarios.${scenario}.title`) }), {
      description: fired.plate
        ? t('demo.scenario.firedAt', { plate: formatPlate(fired.plate), place })
        : place,
      action: { label: t('demo.scenario.openScreen'), onClick: () => void navigate(target) },
      duration: 10_000,
    });
  };
  const armed = useArmedFaults(onFired);

  const launch = (scenario: DemoScenario) => {
    actions.scenario.mutate(scenario, {
      onSuccess: ({ ok, visitId, plate }) => {
        const title = t(`demo.scenarios.${scenario}.title`);
        const id = nextId.current++;
        setLog((items) => [{ id, scenario, at: getPlantNow(), plate }, ...items].slice(0, 5));
        if (!ok) {
          toast.warning(t('demo.scenario.notStarted', { title }), {
            description: t('demo.scenario.notStartedHint'),
          });
          return;
        }
        // Машины пока нет (весы пусты, стрела не поднята) — сбой случится на следующей: так и пишем.
        const place = armedPlace(scenario, { ok, plate });
        if (place) {
          armed.arm(id, place);
          toast.success(t('demo.scenario.started', { title }), {
            description: t(place === 'scale' ? 'demo.scenario.armedScale' : 'demo.scenario.armedGate'),
            action: {
              label: t('demo.scenario.openScreen'),
              onClick: () => void navigate(scenarioPath(scenario, screens)),
            },
            duration: 10_000,
          });
          return;
        }
        // Сбой оборудования виден на экране весовой или КПП, а не в карточке рейса.
        const fault = scenarioGroup(scenario) === 'faults';
        const scaleId = visitId
          ? (snapshot?.visits.find((v) => v.id === visitId)?.weighbridgeId ?? null)
          : null;
        const target =
          visitId && !fault
            ? `/dispatcher?visit=${encodeURIComponent(visitId)}`
            : scenarioPath(scenario, { ...screens, scaleId });
        toast.success(t('demo.scenario.started', { title }), {
          description: plate
            ? t('demo.scenario.plate', { plate: formatPlate(plate) })
            : t(`demo.scenarios.${scenario}.look`),
          action: {
            label: visitId && !fault ? t('demo.scenario.openVisit') : t('demo.scenario.openScreen'),
            onClick: () => void navigate(target),
          },
          duration: 10_000,
        });
      },
    });
  };

  return (
    <Card as="section" aria-labelledby="demo-scenarios-title">
      <CardHeader
        icon={<Play aria-hidden="true" />}
        title={<span id="demo-scenarios-title">{t('demo.scenario.title')}</span>}
        subtitle={t('demo.scenario.subtitle')}
      />
      {/* Две колонки — только если карточка достаточно широкая (на пульте-телефоне и в узкой колонке — одна). */}
      <div className="@container flex flex-col gap-4">
        {SCENARIO_GROUPS.map(({ group, scenarios }) => (
          <section
            key={group}
            aria-label={t(`demo.scenario.groups.${group}`)}
            className="flex flex-col gap-2"
          >
            <GroupHeading group={group} />
            <ul className="grid gap-2 @xl:grid-cols-2">
              {scenarios.map((scenario) => (
                <ScenarioItem
                  key={scenario}
                  scenario={scenario}
                  running={running}
                  screenPath={scenarioPath(scenario, screens)}
                  onLaunch={launch}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
      {log.length > 0 && (
        <ul
          className="mt-4 flex flex-col gap-1 border-t border-line pt-3 text-sm text-ink-muted"
          aria-label={t('demo.scenario.log')}
        >
          {log.map((item) => (
            <li key={item.id} className="flex gap-2">
              <span className="font-mono">{f.time(item.at)}</span>
              <span>{t(`demo.scenarios.${item.scenario}.title`)}</span>
              {item.plate && (
                <span className="font-mono font-semibold text-ink">{formatPlate(item.plate)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
