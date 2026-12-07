/**
 * «Шлагбаум и датчики полосы»: живая картинка полосы въезда (как с камеры над подъездом),
 * положение стрелы с ручным управлением и строка датчиков. Показания — живые (GateStateDTO.sensors,
 * событие `gate`). Пояснение — только для показаний, которые требуют действия охранника.
 */
import type { BarrierState, GateSensorsDTO } from '@tz/shared';
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { useId } from 'react';
import { useT } from '@/lib/i18n';
import { Button, Card, CardHeader, cn, TONE_TEXT } from '@/ui';
import { BARRIER_META } from '../BarrierWidget';
import { readGateSensors } from './gateSensors';
import { LaneScene } from './LaneScene';

export interface LanePanelProps {
  barrier: BarrierState;
  /** null — контроллер не прислал показания датчиков. */
  sensors: GateSensorsDTO | null;
  /** Под стрелой препятствие (useLaneFault): луч перекрыт без машины на петле. */
  obstacle: boolean;
  pending: boolean;
  onCommand: (action: 'open' | 'close') => void;
}

export function LanePanel({ barrier, sensors, obstacle, pending, onCommand }: LanePanelProps) {
  const t = useT();
  const reasonId = useId();
  const readings = readGateSensors(sensors, barrier, obstacle);
  const alerts = readings.filter((r) => r.key !== null && (r.tone === 'warning' || r.tone === 'danger'));
  const meta = BARRIER_META[barrier];
  const moving = barrier === 'opening' || barrier === 'closing';
  const StateIcon = meta.icon;

  return (
    <Card as="section" id="gate-lane" aria-labelledby="gate-lane-title" className="scroll-mt-20">
      <CardHeader title={<span id="gate-lane-title">{t('gate.lane.title')}</span>} className="mb-3" />
      <div className="@container">
        <div className="overflow-hidden rounded-xl bg-navy shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]">
          <LaneScene barrier={barrier} sensors={sensors} obstacle={obstacle} />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p aria-live="polite" className={cn('flex min-w-0 flex-1 items-center gap-2 text-lg font-bold', meta.tone === 'neutral' ? 'text-ink' : TONE_TEXT[meta.tone])}>
            <StateIcon aria-hidden="true" className={cn('size-5 shrink-0', moving && 'animate-spin')} />
            <span>
              {t('gate.barrier.title')}: {t(`gate.barrier.state.${barrier}`)}
            </span>
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="success"
              icon={<ArrowUpFromLine aria-hidden="true" />}
              disabled={pending || barrier === 'open' || barrier === 'opening'}
              onClick={() => onCommand('open')}
            >
              {t('gate.barrier.open')}
            </Button>
            <Button
              variant="secondary"
              icon={<ArrowDownToLine aria-hidden="true" />}
              disabled={pending || obstacle || barrier === 'closed' || barrier === 'closing'}
              aria-describedby={obstacle ? reasonId : undefined}
              onClick={() => onCommand('close')}
            >
              {t('gate.barrier.close')}
            </Button>
          </div>
        </div>
        {obstacle && (
          <p id={reasonId} className="mt-2 text-sm font-semibold text-danger-ink">
            {t('gate.barrier.closeBlocked')}
          </p>
        )}

        <dl className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line @md:grid-cols-4">
          {readings.map((r) => (
            <div key={r.id} className="bg-surface px-3 py-2" title={r.key ? t(`gate.sensors.${r.key}Hint`) : t('gate.sensors.unknownHint')}>
              <dt className="text-xs text-ink-muted">{t(`gate.sensors.${r.id}.name`)}</dt>
              <dd className={cn('text-sm font-semibold', r.tone === 'neutral' ? 'text-ink' : TONE_TEXT[r.tone])}>
                {r.key ? t(`gate.sensors.${r.key}`) : t('gate.sensors.unknown')}
              </dd>
            </div>
          ))}
        </dl>
        {alerts.map((r) => (
          <p key={r.id} className={cn('mt-2 flex items-start gap-1.5 text-sm', TONE_TEXT[r.tone])}>
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {t(`gate.sensors.${r.key!}Hint`)}
          </p>
        ))}
      </div>
    </Card>
  );
}
