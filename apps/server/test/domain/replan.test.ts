import type { AiMode, VisitStatus } from '@tz/shared';
import { MINUTE } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import {
  applyChangesToPlan,
  assertFair,
  FairnessError,
  fairnessViolations,
  isCallExpiry,
  planOf,
  replan,
  type PlannerChange,
  type PlannerInput,
  type PlannerSlot,
  type PlannerVisit,
} from '../../src/domain/replan';
import { buildSlotGrid } from '../../src/domain/slots';
import { createRng, type Rng } from '../../src/domain/stats';
import { at, DAY_START, SETTINGS } from './fixtures';

const GRID = buildSlotGrid(DAY_START, SETTINGS);

function slots(used: ReadonlyMap<number, number> = new Map(), bookable = 5, capacity = 6): PlannerSlot[] {
  return GRID.map((w) => ({ ...w, bookable, capacity, used: used.get(w.start) ?? 0 }));
}

function visit(id: string, overrides: Partial<PlannerVisit> = {}): PlannerVisit {
  const slotStart = overrides.slotStart === undefined ? at('10:00') : overrides.slotStart;
  return {
    id,
    status: 'booked',
    slotStart,
    slotEnd: slotStart === null ? null : slotStart + 30 * MINUTE,
    standby: false,
    etaSource: 'none',
    etaAt: null,
    etaP90At: null,
    pLate: null,
    lateStreak: 0,
    lastSignalAt: null,
    delayReportedMin: null,
    earlyReport: false,
    breakdownAt: null,
    autoMoves: 0,
    arrivedAt: null,
    calledAt: null,
    callCount: 0,
    materialUrgency: 0,
    reliability: 0.9,
    priorityReasons: [],
    openOfferSlotStart: null,
    lastOfferAt: null,
    movedLaterAt: null,
    ...overrides,
  };
}

function plannerInput(overrides: Partial<PlannerInput> & { aiMode?: AiMode } = {}): PlannerInput {
  const { aiMode, ...rest } = overrides;
  return {
    now: at('09:00'),
    settings: {
      aiMode: aiMode ?? 'auto_safe',
      maxAutoMoves: 2,
      graceMin: 15,
      callExpiryMin: 10,
      callAheadMin: 20,
      pLateThreshold: 0.8,
    },
    slots: slots(),
    visits: [],
    // Весовые заняты — вызовов не будет, если тест не про них.
    weighbridgeQueues: [2, 2],
    ...rest,
  };
}

const only = (changes: readonly PlannerChange[], kind: PlannerChange['kind']) =>
  changes.filter((c) => c.kind === kind);

describe('перенос опаздывающих', () => {
  it('сообщил об опоздании на час — ближайшее окно не раньше P80 − 15 мин, место сохраняется', () => {
    const v = visit('v1', { delayReportedMin: 60, lastSignalAt: at('09:00') });
    const [change] = replan(plannerInput({ visits: [v] }));
    expect(change).toMatchObject({
      kind: 'move_later',
      visitId: 'v1',
      fromSlotStart: at('10:00'),
      toSlotStart: at('11:00'),
      reason: 'delay_reported',
      applyMode: 'apply',
    });
  });

  it('честно предупредил заранее — причина early_report', () => {
    const v = visit('v1', { delayReportedMin: 60, earlyReport: true });
    expect(replan(plannerInput({ visits: [v] }))[0]!.reason).toBe('early_report');
  });

  it('небольшое опоздание в пределах льготы — без переноса', () => {
    const v = visit('v1', { delayReportedMin: 20 });
    expect(replan(plannerInput({ visits: [v] }))).toEqual([]);
  });

  it('по GPS: перенос только при подтверждённом гистерезисом опоздании', () => {
    const late = { etaSource: 'gps' as const, etaAt: at('11:20'), etaP90At: at('11:40'), pLate: 0.95 };
    expect(replan(plannerInput({ visits: [visit('v1', { ...late, lateStreak: 1 })] }))).toEqual([]);
    const [change] = replan(plannerInput({ visits: [visit('v1', { ...late, lateStreak: 2 })] }));
    expect(change).toMatchObject({ kind: 'move_later', reason: 'late_predicted' });
    expect(change!.toSlotStart!).toBeGreaterThanOrEqual(at('11:00'));
  });

  it('прогноз «по расписанию» не переносит — сначала спрашиваем водителя', () => {
    const v = visit('v1', { etaSource: 'schedule', etaAt: at('12:00'), pLate: 0.99, lateStreak: 5 });
    expect(replan(plannerInput({ visits: [v] }))).toEqual([]);
  });

  it('после двух автопереносов — только предложение диспетчеру', () => {
    const v = visit('v1', { delayReportedMin: 60, autoMoves: 2 });
    expect(replan(plannerInput({ visits: [v] }))[0]!.applyMode).toBe('suggest');
  });

  it('нет свободных окон до конца дня — режим ожидания', () => {
    const full = new Map(GRID.map((w) => [w.start, 5]));
    const v = visit('v1', { slotStart: at('20:00'), delayReportedMin: 60 });
    const [change] = replan(plannerInput({ now: at('19:30'), slots: slots(full), visits: [v] }));
    expect(change).toMatchObject({ kind: 'move_later', toSlotStart: null, params: { standby: true } });
  });

  it('окно за горизонтом планирования не трогаем — дождёмся его дня', () => {
    const v = visit('v1', { slotStart: at('10:00') + 2 * 24 * 60 * MINUTE, delayReportedMin: 60, earlyReport: true });
    expect(replan(plannerInput({ visits: [v] }))).toEqual([]);
  });

  it('F2: честно предупредивший первым занимает единственное место', () => {
    const used = new Map(GRID.map((w) => [w.start, w.start === at('11:00') ? 4 : 5]));
    const silent = visit('a-silent', {
      slotStart: at('09:30'),
      etaSource: 'gps',
      etaAt: at('10:50'),
      etaP90At: at('11:05'),
      pLate: 0.97,
      lateStreak: 3,
    });
    const honest = visit('b-honest', { slotStart: at('10:00'), delayReportedMin: 60, earlyReport: true });
    const changes = replan(plannerInput({ slots: slots(used), visits: [silent, honest] }));
    const honestMove = changes.find((c) => c.visitId === 'b-honest')!;
    const silentMove = changes.find((c) => c.visitId === 'a-silent')!;
    expect(honestMove.toSlotStart).toBe(at('11:00'));
    expect(silentMove.toSlotStart).not.toBe(at('11:00'));
  });
});

describe('поломка и режим ожидания', () => {
  it('поломка — окно освобождается, приоритет держится сутки', () => {
    const v = visit('v1', { status: 'en_route', breakdownAt: at('08:50') });
    const [change] = replan(plannerInput({ visits: [v] }));
    expect(change).toMatchObject({
      kind: 'release',
      reason: 'breakdown',
      toSlotStart: null,
      applyMode: 'apply',
    });
    expect(change!.params['priorityUntil']).toBe(at('08:50') + 24 * 60 * MINUTE);
  });

  it('после ремонта — новое окно с приоритетом, можно взять резерв', () => {
    const almostFull = new Map(GRID.map((w) => [w.start, 5]));
    const v = visit('v1', {
      status: 'en_route',
      slotStart: null,
      priorityReasons: ['breakdown'],
      etaSource: 'gps',
      etaAt: at('09:50'),
      etaP90At: at('10:05'),
    });
    const [change] = replan(plannerInput({ slots: slots(almostFull), visits: [v] }));
    expect(change).toMatchObject({ kind: 'priority', reason: 'breakdown_resolved', fromSlotStart: null });
    expect(change!.toSlotStart).toBe(at('10:00'));
  });

  it('F3: приехал позже окна + льготы — режим ожидания', () => {
    const v = visit('v1', { status: 'arrived', slotStart: at('08:00'), arrivedAt: at('08:50') });
    const [change] = replan(plannerInput({ visits: [v] }));
    expect(change).toMatchObject({ kind: 'release', reason: 'standby', fromSlotStart: at('08:00') });
  });

  it('свободное место текущего окна отдаётся ожидающему: в auto_safe — сразу', () => {
    const v = visit('v1', { status: 'arrived', slotStart: null, standby: true, arrivedAt: at('08:30') });
    const changes = replan(plannerInput({ visits: [v] }));
    expect(changes[0]).toMatchObject({
      kind: 'offer_earlier',
      toSlotStart: at('09:00'),
      reason: 'standby',
      applyMode: 'apply',
    });
  });

  it('раннему на стоянке «заехать раньше»: в auto_safe — диспетчеру, в auto — водителю', () => {
    const v = visit('v1', { status: 'arrived', slotStart: at('11:00'), arrivedAt: at('08:40') });
    expect(replan(plannerInput({ visits: [v] }))[0]).toMatchObject({
      kind: 'offer_earlier',
      applyMode: 'suggest',
    });
    expect(replan(plannerInput({ visits: [v], aiMode: 'auto' }))[0]).toMatchObject({ applyMode: 'offer' });
  });

  it('F4: прождавший 120 мин обслуживается раньше более «ценного» по π', () => {
    const full = new Map(GRID.map((w) => [w.start, w.start === at('09:00') ? 4 : 5]));
    const aged = visit('aged', { status: 'arrived', slotStart: null, standby: true, arrivedAt: at('06:55') });
    const urgent = visit('urgent', {
      status: 'arrived',
      slotStart: null,
      standby: true,
      arrivedAt: at('08:00'),
      materialUrgency: 1,
      earlyReport: true,
    });
    const fills = only(replan(plannerInput({ slots: slots(full), visits: [urgent, aged] })), 'offer_earlier');
    expect(fills).toHaveLength(1);
    expect(fills[0]).toMatchObject({ visitId: 'aged', reason: 'aging' });
  });

  it('в пути и успевает — предложение заехать в освободившееся окно (только в auto)', () => {
    const v = visit('v1', {
      status: 'en_route',
      slotStart: at('11:00'),
      etaSource: 'gps',
      etaAt: at('09:05'),
      etaP90At: at('09:10'),
      pLate: 0,
    });
    const changes = replan(plannerInput({ visits: [v], aiMode: 'auto' }));
    expect(changes[0]).toMatchObject({ kind: 'offer_earlier', reason: 'slot_freed', applyMode: 'offer' });
    expect(changes[0]!.toSlotStart).toBe(at('09:00'));
  });

  it('после переноса «позже» машине в пути полчаса не предлагают «раньше»; на стоянке — можно', () => {
    const enRoute = {
      status: 'en_route' as const,
      slotStart: at('11:00'),
      etaSource: 'gps' as const,
      etaAt: at('09:05'),
      etaP90At: at('09:10'),
      pLate: 0,
    };
    // Водитель только что сказал «опаздываю» — тут же звать его в освободившееся окно нельзя.
    const fresh = visit('v1', { ...enRoute, movedLaterAt: at('08:50') });
    expect(only(replan(plannerInput({ visits: [fresh], aiMode: 'auto' })), 'offer_earlier')).toEqual([]);
    // Прошло полчаса — прогноз снова может предложить окно раньше.
    const later = visit('v1', { ...enRoute, movedLaterAt: at('08:25') });
    expect(only(replan(plannerInput({ visits: [later], aiMode: 'auto' })), 'offer_earlier')).toHaveLength(1);
    // Доехал до стоянки — это факт, а не прогноз: «раньше» предлагается сразу.
    const parked = visit('v1', { status: 'arrived', slotStart: at('11:00'), arrivedAt: at('08:58'), movedLaterAt: at('08:50') });
    expect(only(replan(plannerInput({ visits: [parked], aiMode: 'auto' })), 'offer_earlier')).toHaveLength(1);
  });

  it('открытое предложение и недавний отказ не порождают нового', () => {
    const base = { status: 'arrived' as const, slotStart: at('11:00'), arrivedAt: at('08:40') };
    expect(
      replan(plannerInput({ visits: [visit('v1', { ...base, openOfferSlotStart: at('09:00') })] })),
    ).toEqual([]);
    expect(replan(plannerInput({ visits: [visit('v1', { ...base, lastOfferAt: at('08:50') })] }))).toEqual(
      [],
    );
  });
});

describe('вызов на КПП, неявка, режимы', () => {
  it('вызывает по порядку окон и не вызывает ранних с поздним окном', () => {
    const visits = [
      visit('late-slot', { status: 'arrived', slotStart: at('12:00'), arrivedAt: at('08:00') }),
      visit('second', { status: 'arrived', slotStart: at('09:00'), arrivedAt: at('08:10') }),
      visit('first', { status: 'arrived', slotStart: at('08:30'), arrivedAt: at('08:20') }),
      visit('in-transit', { status: 'called', slotStart: at('08:30'), calledAt: at('08:58') }),
    ];
    const calls = only(replan(plannerInput({ visits, weighbridgeQueues: [1, 1] })), 'call');
    expect(calls.map((c) => c.visitId)).toEqual(['first']);
    const more = only(replan(plannerInput({ visits, weighbridgeQueues: [0, 0] })), 'call');
    expect(more.map((c) => c.visitId)).toEqual(['first', 'second']);
    expect(more.every((c) => c.reason === 'gate_free' && c.applyMode === 'apply')).toBe(true);
  });

  it('вызов важнее «заехать раньше»: вызванной машине в том же прогоне ничего не предлагают', () => {
    const v = visit('v1', { status: 'arrived', slotStart: at('09:30'), arrivedAt: at('08:40') });
    // Весовые заняты — вызова нет, и машине на стоянке предлагают свободное окно 09:00.
    const busy = replan(plannerInput({ now: at('09:10'), visits: [v], aiMode: 'auto' }));
    expect(only(busy, 'offer_earlier')).toMatchObject([{ visitId: 'v1', toSlotStart: at('09:00'), applyMode: 'offer' }]);
    expect(only(busy, 'call')).toEqual([]);
    // Весовые свободны — её вызывают, и предложение того же прогона снято.
    const free = replan(plannerInput({ now: at('09:10'), visits: [v], aiMode: 'auto', weighbridgeQueues: [0, 0] }));
    expect(only(free, 'call')).toMatchObject([{ visitId: 'v1', reason: 'gate_free' }]);
    expect(only(free, 'offer_earlier')).toEqual([]);
  });

  it('снимается только предложение вызванной машины — остальным оно остаётся', () => {
    const called = visit('a-called', { status: 'arrived', slotStart: at('09:30'), arrivedAt: at('08:40') });
    const other = visit('b-other', { status: 'arrived', slotStart: at('10:00'), arrivedAt: at('08:50') });
    // Одна весовая почти занята — вызов один, по окну: машина с окном 09:30.
    const changes = replan(
      plannerInput({ now: at('09:10'), visits: [called, other], aiMode: 'auto', weighbridgeQueues: [1, 2] }),
    );
    expect(only(changes, 'call').map((c) => c.visitId)).toEqual(['a-called']);
    expect(only(changes, 'offer_earlier').map((c) => c.visitId)).toEqual(['b-other']);
  });

  it('вызывает за callAheadMin до окна (настройка диспетчера), раньше — нет', () => {
    const v = visit('v1', { status: 'arrived', slotStart: at('09:30'), arrivedAt: at('08:30') });
    const input = (callAheadMin: number) =>
      plannerInput({ visits: [v], weighbridgeQueues: [0, 0], settings: { ...plannerInput().settings, callAheadMin } });
    expect(only(replan(input(20)), 'call')).toEqual([]);
    expect(only(replan(input(30)), 'call').map((c) => c.visitId)).toEqual(['v1']);
  });

  it('сломавшаяся в пути машина, доехавшая до стоянки, ждёт вызова как все (F4 не теряется)', () => {
    const v = visit('v1', {
      status: 'arrived',
      slotStart: null,
      breakdownAt: at('06:30'),
      priorityReasons: ['breakdown'],
      arrivedAt: at('06:50'),
    });
    const calls = only(replan(plannerInput({ visits: [v], weighbridgeQueues: [0, 0] })), 'call');
    expect(calls).toMatchObject([{ visitId: 'v1', reason: 'aging' }]);
  });

  it('истёкший вызов возвращает в ожидание даже в режиме off и не вызывается тут же снова', () => {
    const v = visit('v1', {
      status: 'called',
      slotStart: at('09:00'),
      calledAt: at('08:45'),
      arrivedAt: at('08:30'),
    });
    const changes = replan(plannerInput({ visits: [v], aiMode: 'off', weighbridgeQueues: [0, 0] }));
    expect(changes).toHaveLength(1);
    expect(isCallExpiry(changes[0]!)).toBe(true);
    expect(changes[0]!.applyMode).toBe('apply');
    const auto = replan(plannerInput({ visits: [v], weighbridgeQueues: [0, 0] }));
    expect(only(auto, 'call').filter((c) => !isCallExpiry(c))).toEqual([]);
  });

  it('неявка: окно + льгота прошли и машина молчит; живой сигнал — перенос, а не неявка', () => {
    const silent = visit('silent', { slotStart: at('08:00') });
    const alive = visit('alive', { status: 'en_route', slotStart: at('08:00'), lastSignalAt: at('08:55') });
    const changes = replan(plannerInput({ visits: [silent, alive] }));
    expect(changes.find((c) => c.visitId === 'silent')).toMatchObject({
      kind: 'no_show',
      applyMode: 'apply',
    });
    expect(changes.find((c) => c.visitId === 'alive')).toMatchObject({ kind: 'move_later' });
  });

  it('режим off: ИИ не меняет план, неявку только подсказывает', () => {
    const visits = [
      visit('silent', { slotStart: at('08:00') }),
      visit('late', { delayReportedMin: 90 }),
      visit('waiting', { status: 'arrived', slotStart: at('09:00'), arrivedAt: at('08:40') }),
    ];
    const changes = replan(plannerInput({ visits, aiMode: 'off', weighbridgeQueues: [0, 0] }));
    expect(changes).toEqual([expect.objectContaining({ kind: 'no_show', applyMode: 'suggest' })]);
  });

  it('режим suggest: всё через диспетчера', () => {
    const visits = [
      visit('late', { delayReportedMin: 90 }),
      visit('waiting', { status: 'arrived', slotStart: at('09:00'), arrivedAt: at('08:40') }),
    ];
    const changes = replan(plannerInput({ visits, aiMode: 'suggest', weighbridgeQueues: [0, 0] }));
    expect(changes.length).toBeGreaterThan(0);
    expect(changes.every((c) => c.applyMode === 'suggest')).toBe(true);
  });

  it('дефицит сырья — приоритет без изменения окна', () => {
    const v = visit('v1', { materialUrgency: 0.8 });
    const [change] = replan(plannerInput({ visits: [v] }));
    expect(change).toMatchObject({
      kind: 'priority',
      reason: 'material_urgent',
      fromSlotStart: at('10:00'),
      toSlotStart: at('10:00'),
    });
    expect(
      replan(
        plannerInput({
          visits: [visit('v1', { materialUrgency: 0.8, priorityReasons: ['material_urgent'] })],
        }),
      ),
    ).toEqual([]);
  });
});

describe('справедливость F1', () => {
  it('assertFair ловит перенос позже без причины и пропускает перенос раньше', () => {
    const before = [
      { visitId: 'a', slotStart: at('10:00'), mayMoveLater: false },
      { visitId: 'b', slotStart: at('10:00'), mayMoveLater: true },
    ];
    expect(() => assertFair(before, [{ ...before[0]!, slotStart: at('09:30') }, before[1]!])).not.toThrow();
    expect(() => assertFair(before, [before[0]!, { ...before[1]!, slotStart: at('11:00') }])).not.toThrow();
    expect(() => assertFair(before, [{ ...before[0]!, slotStart: at('10:30') }, before[1]!])).toThrow(
      FairnessError,
    );
    expect(fairnessViolations(before, [before[1]!])).toEqual([
      { visitId: 'a', before: at('10:00'), after: null },
    ]);
  });

  it('предложения водителю (offer) не входят в проверку — они требуют согласия', () => {
    const plan = [{ visitId: 'a', slotStart: at('10:00'), mayMoveLater: false }];
    const offer: PlannerChange = {
      kind: 'offer_earlier',
      visitId: 'a',
      fromSlotStart: at('10:00'),
      toSlotStart: at('09:00'),
      reason: 'slot_freed',
      params: {},
      applyMode: 'offer',
    };
    expect(applyChangesToPlan(plan, [offer])[0]!.slotStart).toBe(at('10:00'));
  });

  it('детерминированность', () => {
    const rng = createRng(99);
    const input = randomInput(rng, 'auto');
    expect(replan(input)).toEqual(replan(input));
  });

  it('свойство: на 400 случайных планах во всех режимах F1, ёмкость и лимиты соблюдены', () => {
    const modes: AiMode[] = ['suggest', 'auto_safe', 'auto', 'off'];
    const seen = new Set<string>();
    for (let seed = 1; seed <= 400; seed++) {
      const rng = createRng(seed);
      const mode = modes[seed % modes.length]!;
      const input = randomInput(rng, mode);
      const changes = replan(input);
      const before = planOf(input);
      expect(fairnessViolations(before, applyChangesToPlan(before, changes))).toEqual([]);
      checkInvariants(input, changes);
      for (const c of changes) seen.add(`${c.kind}/${c.applyMode}`);
    }
    // Генератор действительно проверяет все виды решений, а не пустые планы.
    for (const kind of ['move_later', 'offer_earlier', 'release', 'call', 'no_show', 'priority']) {
      expect([...seen].some((k) => k.startsWith(`${kind}/`))).toBe(true);
    }
    expect(seen.has('offer_earlier/offer')).toBe(true);
  });
});

// ───────────────────────────── Генератор случайных планов ─────────────────────────────

const STATUSES: readonly VisitStatus[] = ['booked', 'en_route', 'arrived', 'called', 'at_gate', 'weigh_in'];

function randomInput(rng: Rng, aiMode: AiMode): PlannerInput {
  const now = at('08:00') + rng.int(0, 10 * 60) * MINUTE;
  const count = new Map<number, number>();
  const visits: PlannerVisit[] = [];
  const n = rng.int(0, 30);
  for (let i = 0; i < n; i++) {
    const status = rng.pick(STATUSES);
    const window = rng.pick(GRID);
    const hasSlot = (count.get(window.start) ?? 0) < 5 && rng.chance(0.85);
    if (hasSlot) count.set(window.start, (count.get(window.start) ?? 0) + 1);
    const slotStart = hasSlot ? window.start : null;
    const etaSource = rng.pick(['gps', 'depart_tap', 'schedule', 'none'] as const);
    const etaAt = etaSource === 'none' ? null : now + rng.int(-30, 240) * MINUTE;
    visits.push(
      visit(`v${String(i).padStart(2, '0')}`, {
        status,
        slotStart,
        standby: !hasSlot && status === 'arrived' && rng.chance(0.7),
        etaSource,
        etaAt,
        etaP90At: etaAt === null ? null : etaAt + rng.int(0, 40) * MINUTE,
        pLate: etaAt === null ? null : rng.next(),
        lateStreak: rng.int(0, 3),
        lastSignalAt: rng.chance(0.6) ? now - rng.int(0, 60) * MINUTE : null,
        delayReportedMin: rng.chance(0.15) ? rng.int(5, 120) : null,
        earlyReport: rng.chance(0.1),
        breakdownAt: rng.chance(0.05) ? now - rng.int(0, 60) * MINUTE : null,
        autoMoves: rng.int(0, 2),
        arrivedAt: ['arrived', 'called', 'at_gate', 'weigh_in'].includes(status)
          ? now - rng.int(0, 180) * MINUTE
          : null,
        calledAt: status === 'called' ? now - rng.int(0, 20) * MINUTE : null,
        callCount: rng.int(0, 3),
        materialUrgency: rng.chance(0.2) ? rng.next() : 0,
        priorityReasons: rng.chance(0.1) ? ['breakdown'] : [],
        openOfferSlotStart: rng.chance(0.1) ? rng.pick(GRID).start : null,
        lastOfferAt: rng.chance(0.1) ? now - rng.int(0, 60) * MINUTE : null,
      }),
    );
  }
  const used = new Map(GRID.map((w) => [w.start, (count.get(w.start) ?? 0) + (rng.chance(0.3) ? 1 : 0)]));
  return plannerInput({
    now,
    aiMode,
    slots: slots(used),
    visits,
    weighbridgeQueues: [rng.int(0, 3), rng.int(0, 3)],
  });
}

function checkInvariants(input: PlannerInput, changes: readonly PlannerChange[]): void {
  const byId = new Map(input.visits.map((v) => [v.id, v]));
  const slotMoves = changes.filter((c) => c.kind !== 'call' && c.fromSlotStart !== c.toSlotStart);

  // Не больше одного изменения окна на визит за прогон.
  const ids = slotMoves.map((c) => c.visitId);
  expect(new Set(ids).size).toBe(ids.length);

  // Ёмкость: целевое окно резервируется, исходное освобождается только при apply.
  const used = new Map(input.slots.map((s) => [s.start, s.used]));
  for (const c of slotMoves) {
    if (c.toSlotStart !== null && used.has(c.toSlotStart))
      used.set(c.toSlotStart, used.get(c.toSlotStart)! + 1);
    if (c.applyMode === 'apply' && c.fromSlotStart !== null && used.has(c.fromSlotStart)) {
      used.set(c.fromSlotStart, used.get(c.fromSlotStart)! - 1);
    }
  }
  for (const s of input.slots) {
    const targeted = slotMoves.some((c) => c.toSlotStart === s.start);
    if (targeted) expect(used.get(s.start)!).toBeLessThanOrEqual(s.capacity);
  }

  for (const c of changes) {
    const v = byId.get(c.visitId)!;
    // «Раньше» без согласия — только тем, кто уже на стоянке, или самому виновнику после ремонта.
    const earlier = c.toSlotStart !== null && (c.fromSlotStart === null || c.toSlotStart < c.fromSlotStart);
    if (earlier && c.applyMode === 'apply') {
      expect(v.status === 'arrived' || c.reason === 'breakdown_resolved').toBe(true);
    }
    if (c.kind === 'move_later' && c.applyMode === 'apply') {
      expect(v.autoMoves).toBeLessThan(input.settings.maxAutoMoves);
    }
    if (input.settings.aiMode === 'off') {
      expect(isCallExpiry(c) || (c.kind === 'no_show' && c.applyMode === 'suggest')).toBe(true);
    }
    if (input.settings.aiMode === 'suggest') {
      expect(isCallExpiry(c) || c.applyMode === 'suggest').toBe(true);
    }
  }
}
