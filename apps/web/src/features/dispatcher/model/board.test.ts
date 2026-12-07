import type { AiDecisionDTO, AlertDTO, KpiDTO, MaterialDTO, ScaleStateDTO, StockForecastDTO } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { callOrder, decisionItems, hoursLeft, minutesLate, onTheWay, recentAiActions, stockWatch, topLine } from './board';
import { DEMO_NOW, makeVisit } from './fixtures';
import { tripStory } from './tripStory';

const settings = { pLateThreshold: 0.8, graceMin: 15 };

const alert = (id: string, overrides: Partial<AlertDTO>): AlertDTO => ({
  id,
  at: DEMO_NOW,
  type: 'weight_discrepancy',
  severity: 'warning',
  status: 'open',
  visitId: null,
  plate: null,
  materialId: null,
  supplierId: null,
  params: {},
  ackBy: null,
  ackAt: null,
  ...overrides,
});

const decision = (id: string, overrides: Partial<AiDecisionDTO>): AiDecisionDTO => ({
  id,
  at: DEMO_NOW,
  kind: 'move_later',
  status: 'applied',
  visitId: 'v',
  visitNumber: 'ТЖ-1',
  plate: '245KZA02',
  fromSlotStart: null,
  toSlotStart: null,
  reason: 'late_predicted',
  params: {},
  by: 'ai',
  ...overrides,
});

const times = makeVisit({ id: 'x' }).times;
const eta = makeVisit({ id: 'x' }).eta;

describe('что требует решения', () => {
  it('критичные сверху, справочные и решённые не показываем, принятые — ниже новых', () => {
    const items = decisionItems(
      [
        alert('w', { severity: 'warning', at: DEMO_NOW + 2 }),
        alert('c', { severity: 'critical', at: DEMO_NOW }),
        alert('i', { severity: 'info' }),
        alert('r', { status: 'resolved' }),
        alert('a', { severity: 'critical', status: 'ack', at: DEMO_NOW + 5 }),
      ],
      [decision('s', { status: 'suggested', at: DEMO_NOW + 1 }), decision('done', { status: 'applied' })],
    );
    expect(items.map((i) => i.id)).toEqual(['c', 'w', 's', 'a']);
  });

  it('ИИ сам за последний час — без вызовов на КПП', () => {
    const list = recentAiActions(
      [decision('old', { at: DEMO_NOW - 2 * 60 * MINUTE }), decision('call', { kind: 'call' }), decision('new', { at: DEMO_NOW - MINUTE })],
      DEMO_NOW,
    );
    expect(list.map((d) => d.id)).toEqual(['new']);
  });
});

describe('кто следующий', () => {
  it('вызванные первыми, потом стоянка по очереди сервера', () => {
    const order = callOrder(
      [
        makeVisit({ id: 'p2', status: 'arrived', queuePosition: 2, times: { ...times, arrivedAt: DEMO_NOW - 30 * MINUTE } }),
        makeVisit({ id: 'p1', status: 'arrived', queuePosition: 1, times: { ...times, arrivedAt: DEMO_NOW - 10 * MINUTE } }),
        makeVisit({ id: 'c', status: 'called', times: { ...times, calledAt: DEMO_NOW - MINUTE } }),
        makeVisit({ id: 'road', status: 'en_route' }),
      ],
      DEMO_NOW,
    );
    expect(order.map((e) => [e.visit.id, e.position])).toEqual([
      ['c', 1],
      ['p1', 2],
      ['p2', 3],
    ]);
    expect(order[2]!.waitedMin).toBe(30);
  });
});

describe('в пути', () => {
  const window = { slotStart: DEMO_NOW, slotEnd: DEMO_NOW + 30 * MINUTE };

  it('делит машины на «опоздают», «риск», «успевают»', () => {
    const groups = onTheWay(
      [
        makeVisit({ id: 'ok', status: 'en_route', ...window, eta: { ...eta, at: DEMO_NOW + 5 * MINUTE, pLate: 0.02 } }),
        makeVisit({ id: 'risk', status: 'en_route', ...window, eta: { ...eta, at: DEMO_NOW + 25 * MINUTE, pLate: 0.5 } }),
        makeVisit({ id: 'late', status: 'en_route', ...window, eta: { ...eta, at: DEMO_NOW + 70 * MINUTE, pLate: 0.97 } }),
        makeVisit({ id: 'broken', status: 'en_route', breakdownAt: DEMO_NOW }),
        makeVisit({ id: 'free', status: 'en_route' }),
      ],
      settings,
    );
    expect(groups.late.map((v) => v.id).sort()).toEqual(['broken', 'late']);
    expect(groups.atRisk.map((v) => v.id)).toEqual(['risk']);
    expect(groups.onTime.map((v) => v.id).sort()).toEqual(['free', 'ok']);
  });

  it('приедет после окна, но в пределах допуска — «могут опоздать», а не «успевают»', () => {
    const groups = onTheWay(
      [makeVisit({ id: 'grace', status: 'en_route', ...window, eta: { ...eta, at: window.slotEnd + 10 * MINUTE, pLate: 0.05 } })],
      settings,
    );
    expect(groups.atRisk.map((v) => v.id)).toEqual(['grace']);
    expect(groups.onTime).toEqual([]);
    expect(groups.late).toEqual([]);
  });

  it('считает опоздание к концу окна в минутах', () => {
    expect(minutesLate(makeVisit({ id: 'l', ...window, eta: { ...eta, at: DEMO_NOW + 50 * MINUTE } }))).toBe(20);
    expect(minutesLate(makeVisit({ id: 'o', ...window, eta: { ...eta, at: DEMO_NOW + 10 * MINUTE } }))).toBeNull();
  });
});

describe('склад', () => {
  const material = (id: string, direction: MaterialDTO['direction']): MaterialDTO => ({
    id,
    code: id,
    name: { ru: id, kk: id, en: id },
    direction,
    color: '#000',
    stockT: 100,
    capacityT: 1000,
    minStockT: 50,
    ratePerDayT: 100,
    tolerancePct: 1,
    toleranceKg: 100,
    priceKztPerT: 1000,
    pointId: 'p',
  });
  const forecast = (materialId: string, status: StockForecastDTO['status'], overrides: Partial<StockForecastDTO> = {}): StockForecastDTO => ({
    materialId,
    points: [],
    expectedDeliveriesT: 0,
    hoursToMin: null,
    hoursToFull: null,
    coverDays: 3,
    urgency: 0,
    status,
    ...overrides,
  });

  it('крупно — только риск и критично, остальное — одной строкой', () => {
    const watch = stockWatch(
      [material('a', 'inbound'), material('b', 'inbound'), material('c', 'outbound')],
      [forecast('a', 'ok'), forecast('b', 'critical', { hoursToMin: 5 }), forecast('c', 'risk', { hoursToFull: 9 })],
      [makeVisit({ id: '1', status: 'en_route', materialId: 'b' })],
    );
    expect(watch.atRisk.map((l) => l.material.id)).toEqual(['b', 'c']);
    expect(watch.atRisk[0]!.trucksComing).toBe(1);
    expect(watch.calmCount).toBe(1);
  });

  it('«хватит на»: сырьё — до минимума, продукция — до заполнения', () => {
    expect(hoursLeft(material('a', 'inbound'), forecast('a', 'risk', { hoursToMin: 14 }))).toBe(14);
    expect(hoursLeft(material('a', 'inbound'), forecast('a', 'ok', { coverDays: 2 }))).toBe(48);
    expect(hoursLeft(material('c', 'outbound'), forecast('c', 'risk', { hoursToFull: 9 }))).toBe(9);
  });
});

describe('верхняя строка', () => {
  it('пять чисел: решить, ждут, в пути, ожидание у ворот, обслужено', () => {
    const kpi = { arrivals: 3, avgGateWaitMin: 12, baselineGateWaitMin: 95, completed: 2 } as KpiDTO;
    const line = topLine(
      {
        kpi,
        alerts: [alert('c', { severity: 'critical' })],
        decisions: [decision('s', { status: 'suggested' })],
        visits: [
          makeVisit({ id: 'w', status: 'arrived', times: { ...times, arrivedAt: DEMO_NOW - 40 * MINUTE } }),
          makeVisit({ id: 'r', status: 'en_route', breakdownAt: DEMO_NOW }),
          makeVisit({ id: 'd', status: 'completed', weights: { ...makeVisit({ id: 'x' }).weights, netKg: 24_900 } }),
        ],
      },
      settings,
      DEMO_NOW,
    );
    expect(line).toMatchObject({ decide: 2, critical: 1, waiting: 1, longestWaitMin: 40, enRoute: 1, troubled: 1, gateWaitMin: 12, completed: 2 });
    expect(line.completedTonnes).toBeCloseTo(24.9, 5);
  });
});

describe('рейс простыми словами', () => {
  const scale = (overrides: Partial<ScaleStateDTO>): ScaleStateDTO => ({
    id: 'wb1',
    name: { ru: 'В', kk: 'В', en: 'W' },
    kg: 0,
    stable: true,
    online: true,
    visitId: null,
    plate: null,
    step: 'idle',
    updatedAt: DEMO_NOW,
    ...overrides,
    sensors: overrides.sensors ?? null,
    captureBlock: overrides.captureBlock ?? null,
  });

  it('на стоянке — номер места и очередь', () => {
    const story = tripStory(makeVisit({ id: 'p', status: 'arrived', queuePosition: 3 }), { key: 'stall:stall_14', kind: 'parking', stall: 14, at: [0, 0], headingDeg: 0, node: 'n' }, {}, null);
    expect(story).toEqual({ where: { kind: 'parking', stall: 14 }, next: { kind: 'wait_call', position: 3 } });
  });

  it('на весах по живым показаниям, дальше — разгрузка у своей точки', () => {
    const story = tripStory(makeVisit({ id: 'v', status: 'weigh_in' }), null, { wb1: scale({ visitId: 'v', kg: 31_000 }) }, 'u_limestone');
    expect(story.where).toEqual({ kind: 'on_scale', scaleId: 'wb1', second: false });
    expect(story.next).toEqual({ kind: 'process', direction: 'inbound', pointId: 'u_limestone' });
  });

  it('pointId рейса — весы: место разгрузки берём по материалу, а не «Разгрузка: Весовая №1»', () => {
    const story = tripStory(makeVisit({ id: 'u', status: 'processing', pointId: 'wb1' }), null, { wb1: scale({}) }, 'u_limestone');
    expect(story.where).toEqual({ kind: 'at_point', pointId: 'u_limestone', queued: false });
  });

  it('задержанная машина ждёт решения диспетчера', () => {
    expect(tripStory(makeVisit({ id: 'h', status: 'hold', holdReason: 'weight_discrepancy' }), null, {}, null)).toEqual({
      where: { kind: 'hold', reason: 'weight_discrepancy' },
      next: { kind: 'decide' },
    });
  });
});

describe('кнопка действия у тревоги', () => {
  it('вес — задержать или выпустить, опоздание — перенести, поломка — позвонить', async () => {
    const { alertAction, isWeightAlert } = await import('./alertActions');
    expect(alertAction({ type: 'weight_discrepancy' }, makeVisit({ id: 'v', status: 'weigh_out' }))).toBe('hold');
    expect(alertAction({ type: 'weight_discrepancy' }, makeVisit({ id: 'v', status: 'hold' }))).toBe('release');
    expect(alertAction({ type: 'weight_discrepancy' }, makeVisit({ id: 'v', status: 'completed' }))).toBeNull();
    expect(alertAction({ type: 'late_risk' }, makeVisit({ id: 'v', status: 'en_route' }))).toBe('move');
    expect(alertAction({ type: 'breakdown' }, makeVisit({ id: 'v', status: 'en_route' }))).toBe('callDriver');
    expect(alertAction({ type: 'unknown_plate' }, undefined)).toBe('gate');
    expect(alertAction({ type: 'stock_low' }, undefined)).toBe('stock');
    expect(alertAction({ type: 'supplier_bias' }, undefined)).toBe('report');
    expect(isWeightAlert({ type: 'overload' })).toBe(true);
    expect(isWeightAlert({ type: 'late_risk' })).toBe(false);
  });
});
