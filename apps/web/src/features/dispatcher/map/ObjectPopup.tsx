/**
 * Карточки объектов на карте — живой смысл, а не паспорт объекта:
 *   весы — кто на платформе, вес, очередь; КПП — шлагбаум, последний номер, кто у шлагбаума;
 *   стоянка — занято N из 60 и кто ждёт дольше всех; место разгрузки и склад — запас и «хватит на»;
 *   площадка проверки — кто и почему; маршрут — откуда, сколько ехать, кто сейчас на нём.
 */
import { MINUTE, type VisitDTO } from '@tz/shared';
import type { ReactNode } from 'react';
import type { MapObjectRef } from '@/features/map';
import { gateLook, type GateLook } from '@/features/map/engine/liveData';
import { ON_PLATFORM_KG } from '@/features/map/site/stations';
import { useBootstrap } from '@/lib/bootstrap';
import { isTKey, useT } from '@/lib/i18n';
import { usePlantNow } from '@/lib/store';
import { useFormat } from '@/lib/useFormat';
import { cn, PlateBadge, StatusPill, TONE_TEXT, type Tone } from '@/ui';
import { STOCK_VIEW } from '../components/stockView';
import { useHorizon } from '../components/useHorizon';
import { useDispatcherData } from '../data/snapshot';
import { callOrder, hoursLeft } from '../model/board';
import { useMapFocus } from './mapFocus';
import { useScales } from './useMapData';


function Card({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="flex min-w-60 flex-col gap-2 px-3.5 py-3 pr-9 text-sm">
      <div>
        <h3 className="text-[0.9375rem] font-bold leading-tight">{title}</h3>
        {subtitle && <p className="text-xs text-ink-muted">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

/** Строка «номер · подпись», щелчок — карточка машины. */
function TruckLine({ visit, note }: { visit: VisitDTO; note?: string }) {
  const { showVisit } = useMapFocus();
  return (
    <button type="button" onClick={() => showVisit(visit.id)} className="-mx-1 flex items-center gap-2 rounded-lg px-1 py-0.5 text-left hover:bg-surface-2">
      <PlateBadge plate={visit.plate} size="sm" />
      {note && <span className="text-xs text-ink-muted">{note}</span>}
    </button>
  );
}

// ───────────────────────────── Весы ─────────────────────────────

function ScalePopup({ scaleId, name }: { scaleId: string; name: string }) {
  const t = useT();
  const f = useFormat();
  const scales = useScales();
  const { snapshot, visitById } = useDispatcherData();
  const scale = scales[scaleId];
  const onPlatform = scale && scale.visitId !== null && scale.kg >= ON_PLATFORM_KG ? visitById(scale.visitId) : undefined;
  const waiting = snapshot.visits.filter((v) => v.status === 'at_gate' && v.weighbridgeId === scaleId && v.id !== onPlatform?.id);

  // Название — как на остальных экранах («Весовая №1»), а не подпись объекта генплана.
  const title = scale ? f.text(scale.name) : name;
  if (!scale || !scale.online) {
    return (
      <Card title={title}>
        <p className="font-semibold text-danger-ink">{t('dispatcher.popup.scale.offline')}</p>
      </Card>
    );
  }
  return (
    <Card title={title}>
      {onPlatform ? (
        <div className="flex flex-col gap-1">
          <TruckLine visit={onPlatform} note={t(scale.step === 'second' ? 'dispatcher.popup.scale.second' : 'dispatcher.popup.scale.first')} />
          <p className="font-mono text-2xl font-bold tabular-nums">{f.kg(scale.kg)}</p>
          <p className={cn('text-xs font-semibold', scale.stable ? 'text-success-ink' : 'text-ink-muted')}>
            {t(scale.stable ? 'dispatcher.popup.scale.stable' : 'dispatcher.popup.scale.settling')}
          </p>
        </div>
      ) : (
        <p className="font-semibold text-success-ink">{t('dispatcher.popup.scale.free')}</p>
      )}
      {waiting.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <p className="text-xs text-ink-muted">{t('dispatcher.popup.scale.waiting', { count: waiting.length })}</p>
          {waiting.slice(0, 4).map((v) => (
            <TruckLine key={v.id} visit={v} />
          ))}
        </div>
      ) : (
        <p className="text-xs text-ink-muted">{t('dispatcher.popup.scale.noQueue')}</p>
      )}
    </Card>
  );
}

// ───────────────────────────── КПП ─────────────────────────────

/** Те же смыслы, что на карте: закрыт — обычное состояние, красный — только неисправность (нужно действие). */
const GATE_TONE: Readonly<Record<GateLook, Tone>> = { closed: 'neutral', opening: 'info', open: 'success', closing: 'info', offline: 'danger', obstacle: 'danger' };

function GatePopup({ name }: { name: string }) {
  const t = useT();
  const f = useFormat();
  const { snapshot } = useDispatcherData();
  const scales = useScales();
  const gate = snapshot.gates[0];
  const onPlatform = new Set(Object.values(scales).flatMap((s) => (s && s.visitId && s.kg >= ON_PLATFORM_KG ? [s.visitId] : [])));
  const atBarrier = snapshot.visits.filter((v) => v.status === 'at_gate' && !onPlatform.has(v.id));
  const called = snapshot.visits.filter((v) => v.status === 'called').length;
  const read = gate?.lastRead ?? null;
  const look = gateLook(gate);
  return (
    <Card title={gate ? f.text(gate.name) : name}>
      {look && <p className={cn('font-semibold', TONE_TEXT[GATE_TONE[look]])}>{t(`dispatcher.popup.gate.barrier.${look}`)}</p>}
      {read ? (
        <p>
          {t('dispatcher.popup.gate.lastRead', { plate: f.plate(read.plate), time: f.time(read.at) })}
          <span className="block text-xs text-ink-muted">{t(`dispatcher.drawer.plateReads.decision.${read.decision}`)}</span>
        </p>
      ) : (
        <p className="text-ink-muted">{t('dispatcher.popup.gate.noReads')}</p>
      )}
      {atBarrier.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <p className="text-xs text-ink-muted">{t('dispatcher.popup.gate.atBarrier')}</p>
          {atBarrier.slice(0, 4).map((v) => (
            <TruckLine key={v.id} visit={v} note={t(`dispatcher.lanes.${v.channel === 'walk_in' ? 'walk_in' : 'booked'}`)} />
          ))}
        </div>
      ) : (
        <p className="text-xs text-ink-muted">{t('dispatcher.popup.gate.nobody')}</p>
      )}
      {called > 0 && <p className="text-xs font-semibold text-amber-ink">{t('dispatcher.popup.gate.called', { count: called })}</p>}
    </Card>
  );
}

// ───────────────────────────── Стоянка ─────────────────────────────

function ParkingPopup({ name }: { name: string }) {
  const t = useT();
  const f = useFormat();
  const now = usePlantNow(30_000);
  const { snapshot } = useDispatcherData();
  const total = useBootstrap().data.site.slots.parking.length;
  const queue = callOrder(snapshot.visits, now).filter((e) => e.visit.status === 'arrived');
  const longest = [...queue].sort((a, b) => (b.waitedMin ?? 0) - (a.waitedMin ?? 0))[0];
  return (
    <Card title={name}>
      <p className="font-semibold">{t('dispatcher.popup.parking.occupied', { occupied: queue.length, total })}</p>
      {longest ? (
        <div className="flex flex-col gap-0.5">
          <p className="text-xs text-ink-muted">{t('dispatcher.popup.parking.longest')}</p>
          <TruckLine visit={longest.visit} note={longest.waitedMin !== null ? t('dispatcher.next.waited', { duration: f.minutes(longest.waitedMin) }) : undefined} />
        </div>
      ) : (
        <p className="text-ink-muted">{t('dispatcher.popup.parking.empty')}</p>
      )}
    </Card>
  );
}

// ───────────────────────────── Склад и места разгрузки ─────────────────────────────

function StockFacts({ materialId }: { materialId: string }) {
  const t = useT();
  const f = useFormat();
  const { snapshot, forecastOf } = useDispatcherData();
  const horizonText = useHorizon();
  const material = snapshot.materials.find((m) => m.id === materialId);
  if (!material) return null;
  const forecast = forecastOf(materialId);
  const hours = hoursLeft(material, forecast);
  const status = forecast?.status ?? 'ok';
  const view = STOCK_VIEW[status];
  const inbound = material.direction === 'inbound';
  const horizon =
    hours !== null
      ? t(inbound ? 'dispatcher.stock.lastsFor' : 'dispatcher.stock.fullIn', { duration: horizonText(hours) })
      : t(inbound ? 'dispatcher.stock.safe' : 'dispatcher.stock.safeOut');
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-surface-2 px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{f.text(material.name)}</span>
        <StatusPill tone={view.tone} icon={view.icon} label={t(`dispatcher.stock.status.${status}`)} size="sm" />
      </div>
      <p>{t('dispatcher.stock.inStock', { stock: f.tonnes(material.stockT), capacity: f.tonnes(material.capacityT) })}</p>
      <p className={cn('font-semibold', status === 'risk' || status === 'critical' ? TONE_TEXT[view.tone] : 'text-ink')}>{horizon}</p>
    </div>
  );
}

function PointPopup({ pointId, name }: { pointId: string; name: string }) {
  const t = useT();
  const { snapshot } = useDispatcherData();
  const { point } = useBootstrap();
  const materialId = point(pointId)?.materialIds[0] ?? snapshot.materials.find((m) => m.pointId === pointId)?.id ?? null;
  const here = snapshot.visits.filter((v) => (v.status === 'processing' || v.status === 'weigh_in') && (v.pointId === pointId || (v.pointId === null && v.materialId === materialId)));
  const working = here.filter((v) => v.status === 'processing').sort((a, b) => (a.times.processingAt ?? 0) - (b.times.processingAt ?? 0));
  const current = working[0];
  const waiting = here.length - (current ? 1 : 0);
  const loading = pointId.startsWith('l_');
  return (
    <Card title={name}>
      {current ? (
        <div className="flex flex-col gap-0.5">
          <p className="text-xs text-ink-muted">{t(loading ? 'dispatcher.popup.point.loading' : 'dispatcher.popup.point.unloading')}</p>
          <TruckLine visit={current} />
        </div>
      ) : (
        <p className="font-semibold text-success-ink">{t('dispatcher.popup.point.free')}</p>
      )}
      {waiting > 0 && <p className="text-xs font-semibold text-ink-muted">{t('dispatcher.popup.point.waiting', { count: waiting })}</p>}
      {materialId && <StockFacts materialId={materialId} />}
    </Card>
  );
}

// ───────────────────────────── Площадка проверки ─────────────────────────────

function HoldPopup({ name }: { name: string }) {
  const t = useT();
  const { snapshot } = useDispatcherData();
  const held = snapshot.visits.filter((v) => v.status === 'hold');
  return (
    <Card title={name}>
      {held.length === 0 ? (
        <p className="text-ink-muted">{t('dispatcher.popup.hold.empty')}</p>
      ) : (
        held.slice(0, 6).map((v) => {
          const key = v.holdReason ? `alerts.${v.holdReason}.title` : null;
          return <TruckLine key={v.id} visit={v} note={key && isTKey(key) ? t(key) : (v.holdReason ?? undefined)} />;
        })
      )}
    </Card>
  );
}

// ───────────────────────────── Маршрут ─────────────────────────────

export function RoutePopup({ routeId }: { routeId: string }) {
  const t = useT();
  const f = useFormat();
  const { routes, suppliers, materialName } = useBootstrap();
  const { snapshot } = useDispatcherData();
  const route = routes.find((r) => r.id === routeId);
  const supplier = suppliers.find((s) => s.routeId === routeId);
  if (!route) return null;
  const onRoute = snapshot.visits.filter((v) => v.status === 'en_route' && v.supplierId === supplier?.id);
  const kind = supplier?.kind === 'customer' ? 'customer' : 'supplier';
  const materials = supplier?.materialIds.map((id) => materialName(id)).join(', ');
  return (
    <Card title={supplier?.name ?? route.name} subtitle={[t(`dispatcher.popup.route.${kind}`), materials].filter(Boolean).join(' · ')}>
      <p>{t('dispatcher.popup.route.facts', { km: f.number(route.lengthKm), duration: f.duration(route.typicalMinutes * MINUTE) })}</p>
      {onRoute.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <p className="text-xs text-ink-muted">{t('dispatcher.popup.route.trucks', { count: onRoute.length })}</p>
          {onRoute.slice(0, 5).map((v) => (
            <TruckLine
              key={v.id}
              visit={v}
              note={
                v.eta.p10At !== null && v.eta.p90At !== null
                  ? t('dispatcher.road.arrives', { range: f.window(v.eta.p10At, v.eta.p90At) })
                  : v.eta.at !== null
                    ? t('dispatcher.road.arrivesAt', { time: f.time(v.eta.at) })
                    : undefined
              }
            />
          ))}
        </div>
      ) : (
        <p className="text-xs text-ink-muted">{t('dispatcher.popup.route.none')}</p>
      )}
    </Card>
  );
}

// ───────────────────────────── Выбор карточки ─────────────────────────────

export function ObjectPopup({ target }: { target: MapObjectRef }) {
  const t = useT();
  const name = target.name || t('dispatcher.popup.building');
  switch (target.kind) {
    case 'weighbridge':
      return target.pointId ? <ScalePopup scaleId={target.pointId} name={name} /> : <Card title={name} />;
    case 'barrier':
    case 'camera':
    case 'gatehouse':
    case 'lane':
      return <GatePopup name={name} />;
    case 'parking':
    case 'stall':
      return <ParkingPopup name={name} />;
    case 'bay':
      return target.pointId ? <PointPopup pointId={target.pointId} name={name} /> : <Card title={name} />;
    case 'hold_area':
      return <HoldPopup name={name} />;
    default:
      return (
        <Card title={name}>{target.materialId && <StockFacts materialId={target.materialId} />}</Card>
      );
  }
}
