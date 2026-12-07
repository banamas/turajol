/**
 * «Склад»: крупно — только материалы под риском (сколько на складе, на сколько хватит,
 * сколько машин везут), остальное — одной строкой «в норме». Щелчок — склад на карте.
 */
import { CircleCheck, Sparkles, Warehouse } from 'lucide-react';
import { useMemo } from 'react';
import { useHorizon } from '../components/useHorizon';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Badge, cn, StatusPill, TONE_TEXT } from '@/ui';
import { Section } from '../components/Section';
import { STOCK_VIEW } from '../components/stockView';
import { useDispatcherData } from '../data/snapshot';
import { useMapFocus } from '../map/mapFocus';
import { hoursLeft, stockWatch, type StockLine } from '../model/board';

function StockCard({ line, aiPriority }: { line: StockLine; aiPriority: boolean }) {
  const t = useT();
  const f = useFormat();
  const { showObject } = useMapFocus();
  const horizonText = useHorizon();
  const { material, forecast, trucksComing } = line;
  const view = STOCK_VIEW[forecast.status];
  const inbound = material.direction === 'inbound';
  const hours = hoursLeft(material, forecast);
  const horizon =
    hours !== null
      ? t(inbound ? 'dispatcher.stock.lastsFor' : 'dispatcher.stock.fullIn', { duration: horizonText(hours) })
      : t(inbound ? 'dispatcher.stock.safe' : 'dispatcher.stock.safeOut');
  const fill = Math.min(1, Math.max(0, material.stockT / Math.max(1, material.capacityT)));
  return (
    <li>
      <button type="button" onClick={() => showObject(material.pointId)} className="flex w-full flex-col gap-1 px-3.5 py-2 text-left hover:bg-surface-2">
        <span className="flex w-full items-center gap-2">
          <span aria-hidden="true" className="size-3 shrink-0 rounded-full ring-1 ring-black/10" style={{ backgroundColor: material.color }} />
          <span className="min-w-0 flex-1 truncate font-semibold">{f.text(material.name)}</span>
          <StatusPill tone={view.tone} icon={view.icon} label={t(`dispatcher.stock.status.${forecast.status}`)} size="sm" />
        </span>
        <span className={cn('text-sm font-bold', TONE_TEXT[view.tone])}>{horizon}</span>
        <span aria-hidden="true" className="relative h-2 w-full overflow-hidden rounded-full bg-surface-3">
          <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${fill * 100}%`, backgroundColor: material.color }} />
          {inbound && material.minStockT > 0 && (
            <span className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: `${Math.min(1, material.minStockT / Math.max(1, material.capacityT)) * 100}%` }} />
          )}
        </span>
        <span className="text-xs text-ink-muted">
          {t('dispatcher.stock.inStock', { stock: f.tonnes(material.stockT), capacity: f.tonnes(material.capacityT) })}
          {' · '}
          {inbound && trucksComing === 0 ? t('dispatcher.stock.noneComing') : t('dispatcher.stock.coming', { count: trucksComing })}
        </span>
        {aiPriority && (
          <Badge tone="brand" variant="solid" icon={<Sparkles aria-hidden="true" />} className="self-start">
            {t('dispatcher.stock.aiPriority')}
          </Badge>
        )}
      </button>
    </li>
  );
}

export function StockSection() {
  const t = useT();
  const { snapshot } = useDispatcherData();
  const watch = useMemo(() => stockWatch(snapshot.materials, snapshot.stock, snapshot.visits), [snapshot.materials, snapshot.stock, snapshot.visits]);
  const prioritized = useMemo(
    () => new Set(snapshot.visits.filter((v) => v.priorityReasons.includes('material_urgent')).map((v) => v.materialId)),
    [snapshot.visits],
  );

  return (
    <Section icon={Warehouse} title={t('dispatcher.stock.title')} meta={watch.atRisk.length > 0 && <Badge tone="danger" variant="solid">{watch.atRisk.length}</Badge>}>
      {watch.atRisk.length > 0 && (
        <ul className="divide-y divide-line">
          {watch.atRisk.map((line) => (
            <StockCard key={line.material.id} line={line} aiPriority={prioritized.has(line.material.id)} />
          ))}
        </ul>
      )}
      {(watch.atRisk.length === 0 || watch.calmCount > 0) && (
        <p className="flex items-center gap-1.5 px-3.5 py-2 text-sm text-success-ink">
          <CircleCheck aria-hidden="true" className="size-4" />
          {watch.atRisk.length === 0 ? t('dispatcher.stock.calm') : t('dispatcher.stock.calmRest', { count: watch.calmCount })}
        </p>
      )}
    </Section>
  );
}
