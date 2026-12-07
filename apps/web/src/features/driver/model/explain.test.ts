import { HOUR, MINUTE, type SlotDTO } from '@tz/shared';
import { describe, expect, it } from 'vitest';
import { makeNotification, makeVisit, T0 } from './fixtures';
import {
  formatNotificationParams,
  hasMissingParams,
  notificationBodyKey,
  type NotificationFormatDeps,
} from './notificationParams';
import { OFFER_FALLBACK_RESPONSE_MS, pickPrompt } from './prompts';
import { pickReasonLine } from './reasonLine';
import { defaultSlot, earliestAvailableStart, placesLeft, recommendedSlots } from './slots';

const deps: NotificationFormatDeps = {
  moment: (ms) => `t${ms}`,
  window: (a, b) => `${a}-${b}`,
  kg: (kg) => `${kg} кг`,
  minutes: (m) => `${m} мин`,
  plate: (p) => `[${p}]`,
  gateName: (id) => `gate:${id}`,
  scaleName: (id) => `scale:${id}`,
  materialName: (id) => `mat:${id}`,
  pointName: (id) => `point:${id}`,
  reasonText: (code) => `reason:${code}`,
  slotMinutes: 30,
};

describe('formatNotificationParams', () => {
  it('время, вес, минуты, названия и причина — по соглашению об именах ключей', () => {
    const params = formatNotificationParams(
      {
        toSlotStart: 1000,
        netKg: 24850,
        minutesOnSite: 47,
        stoppedMin: 12,
        gateId: 'gate1',
        weighbridgeId: 'wb1',
        plate: '347KTX02',
        reason: 'early_report',
        standby: true,
        etaAt: null,
      },
      deps,
    );
    expect(params).toMatchObject({
      toSlotStart: 't1000',
      toWindow: `1000-${1000 + 30 * MINUTE}`,
      netKg: '24850 кг',
      minutesOnSite: '47 мин',
      stoppedMin: '12 мин',
      scale: 'scale:wb1',
      gate: 'gate:gate1',
      plate: '[347KTX02]',
      reasonText: 'reason:early_report',
    });
    expect(params).not.toHaveProperty('standby');
    // «Нет данных» не превращается в пустое место в тексте.
    expect(params).not.toHaveProperty('etaAt');
  });

  it('сменились весы: и новые, и неработающие — названиями, а не кодами', () => {
    const params = formatNotificationParams({ weighbridgeId: 'wb2', previousId: 'wb1', reason: 'offline' }, deps);
    expect(params).toMatchObject({ scale: 'scale:wb2', previousScale: 'scale:wb1' });
  });

  it('показание весов «kg» — тоже с единицей, а не голым числом', () => {
    expect(formatNotificationParams({ kg: 24850 }, deps).kg).toBe('24850 кг');
  });

  it('окно — из начала и конца, если конец прислан', () => {
    expect(formatNotificationParams({ slotStart: 1, slotEnd: 2 }, deps).window).toBe('1-2');
  });

  it('неизвестный код причины не превращается в текст', () => {
    expect(formatNotificationParams({ reason: 'whatever' }, deps)).not.toHaveProperty('reasonText');
  });

  it('незаполненный шаблон распознаётся', () => {
    expect(hasMissingParams('Новое окно {toWindow}')).toBe(true);
    expect(hasMissingParams('Новое окно 10:40')).toBe(false);
  });
});

describe('notificationBodyKey', () => {
  it('смысл меняет флаг — свой текст', () => {
    expect(notificationBodyKey('delay_ack', { slotKept: true })).toBe('notifications.delay_ack.bodyKept');
    expect(notificationBodyKey('moved_later', { toSlotStart: null })).toBe(
      'notifications.moved_later.bodyStandby',
    );
    expect(notificationBodyKey('call_reminder', { expired: true })).toBe(
      'notifications.call_reminder.bodyExpired',
    );
    expect(notificationBodyKey('weighed', { step: 'second', netKg: 22_460 })).toBe(
      'notifications.weighed.bodyNet',
    );
    expect(notificationBodyKey('weighed', { step: 'control' })).toBe('notifications.weighed.bodyControl');
    expect(notificationBodyKey('weighed', { step: 'first' })).toBe('notifications.weighed.body');
    expect(notificationBodyKey('platform_beam', { move: 'back' })).toBe('notifications.platform_beam.bodyBack');
    expect(notificationBodyKey('platform_beam', { move: 'forward' })).toBe('notifications.platform_beam.body');
  });

  it('иначе — обычный текст вида', () => {
    expect(notificationBodyKey('delay_ack', { slotKept: false })).toBe('notifications.delay_ack.body');
    expect(notificationBodyKey('booked', {})).toBe('notifications.booked.body');
  });
});

describe('pickReasonLine', () => {
  const slot = T0 + 2 * HOUR;

  it('последнее объяснение по этому рейсу важнее признаков визита', () => {
    const visit = makeVisit({ originalSlotStart: T0, slotStart: slot });
    const older = makeNotification({
      id: 'a',
      kind: 'moved_later',
      at: T0,
      params: { fromSlotStart: T0, toSlotStart: slot, reason: 'late_predicted' },
    });
    const newer = makeNotification({
      id: 'b',
      kind: 'delay_ack',
      at: T0 + MINUTE,
      params: { minutes: 30, slotStart: slot, slotKept: true, pending: false },
    });
    const otherTrip = makeNotification({ id: 'c', kind: 'moved_later', at: T0 + HOUR, visitId: 'vis_2' });
    expect(pickReasonLine(visit, [older, newer, otherTrip])).toEqual({
      kind: 'delay_kept',
      minutes: 30,
      pending: false,
    });
  });

  it('перенос: было → стало, с причиной — пока окно то же, о котором уведомление', () => {
    const visit = makeVisit({ originalSlotStart: T0, slotStart: slot });
    const moved = makeNotification({
      kind: 'moved_later',
      params: { fromSlotStart: T0, toSlotStart: slot, reason: 'late_predicted' },
    });
    expect(pickReasonLine(visit, [moved])).toEqual({
      kind: 'moved_later',
      fromSlotStart: T0,
      toSlotStart: slot,
      reason: 'late_predicted',
    });
  });

  it('устаревшее объяснение (окно с тех пор сменилось) не показываем', () => {
    const visit = makeVisit({ originalSlotStart: T0, slotStart: slot + HOUR });
    const stale = makeNotification({ kind: 'moved_later', params: { fromSlotStart: T0, toSlotStart: slot } });
    expect(pickReasonLine(visit, [stale])).toEqual({ kind: 'changed', fromSlotStart: T0 });
  });

  it('«Опаздываю» с новым окном — подобрали новое окно', () => {
    const visit = makeVisit({ slotStart: slot });
    const ack = makeNotification({
      kind: 'delay_ack',
      params: { minutes: null, slotStart: slot, slotKept: false },
    });
    expect(pickReasonLine(visit, [ack])).toEqual({ kind: 'delay_moved', minutes: null });
  });

  it('приехал — объяснения про окно до прибытия больше не нужны', () => {
    const visit = makeVisit({ status: 'arrived', slotStart: slot });
    const ack = makeNotification({
      kind: 'delay_ack',
      params: { minutes: 30, slotStart: slot, slotKept: true },
    });
    expect(pickReasonLine(visit, [ack])).toBeNull();
  });

  it('на заводе — без строки причины', () => {
    const visit = makeVisit({ status: 'weigh_in' });
    expect(pickReasonLine(visit, [makeNotification({ kind: 'moved_later' })])).toBeNull();
  });

  it('поломка — до какого времени держится приоритет (из подтверждения сервера)', () => {
    const visit = makeVisit({ breakdownAt: T0, slotStart: null });
    expect(pickReasonLine(visit, [])).toEqual({ kind: 'breakdown', priorityUntil: null });
    const ack = makeNotification({ kind: 'breakdown_ack', params: { priorityUntil: T0 + 24 * HOUR } });
    expect(pickReasonLine(visit, [ack])).toEqual({ kind: 'breakdown', priorityUntil: T0 + 24 * HOUR });
  });

  it('после ремонта — новое окно с приоритетом', () => {
    const visit = makeVisit({ priorityReasons: ['breakdown'], originalSlotStart: T0, slotStart: slot });
    expect(pickReasonLine(visit, [])).toEqual({ kind: 'breakdown_resolved' });
  });

  it('без уведомлений: окно раньше — «сдвинули раньше», иначе нейтрально «изменено»', () => {
    expect(pickReasonLine(makeVisit({ originalSlotStart: slot, slotStart: T0 }), [])).toEqual({
      kind: 'moved_earlier',
      fromSlotStart: slot,
    });
    expect(pickReasonLine(makeVisit({ originalSlotStart: T0, slotStart: slot }), [])).toEqual({
      kind: 'changed',
      fromSlotStart: T0,
    });
    expect(pickReasonLine(makeVisit(), [])).toBeNull();
  });

  it('истёкшее предложение не объясняет окно, которое с тех пор сменилось', () => {
    const earlier = slot - HOUR;
    const visit = makeVisit({ status: 'en_route', originalSlotStart: slot, slotStart: earlier });
    const first = makeNotification({
      id: 'o1',
      kind: 'offer_earlier',
      at: T0,
      params: { decisionId: 'dec_1', fromSlotStart: slot, toSlotStart: earlier + 30 * MINUTE, expiresAt: T0 + 5 * MINUTE },
    });
    const expired = makeNotification({
      id: 'o2',
      kind: 'offer_expired',
      at: T0 + 5 * MINUTE,
      params: { decisionId: 'dec_1', toSlotStart: earlier + 30 * MINUTE },
    });
    const second = makeNotification({
      id: 'o3',
      kind: 'offer_earlier',
      at: T0 + 10 * MINUTE,
      params: { decisionId: 'dec_2', fromSlotStart: slot, toSlotStart: earlier, expiresAt: T0 + 15 * MINUTE },
    });
    // Второе предложение принято: окно стало раньше — об этом и строка.
    expect(pickReasonLine(visit, [first, expired, second])).toEqual({ kind: 'moved_earlier', fromSlotStart: slot });
    // Даже если «истекло» пришло последним, а окно уже другое — устаревшее объяснение не показываем.
    expect(pickReasonLine(visit, [first, second, { ...expired, at: T0 + HOUR }])).toEqual({
      kind: 'moved_earlier',
      fromSlotStart: slot,
    });
    // Окно то же, что до предложения, — «Предложение истекло, ваше окно за вами».
    const kept = makeVisit({ status: 'en_route', originalSlotStart: slot, slotStart: slot });
    expect(pickReasonLine(kept, [first, expired])).toEqual({ kind: 'offer_expired' });
  });

  it('вызов истёк — машина снова на стоянке: объясняем, почему вызов пропал', () => {
    const visit = makeVisit({ status: 'arrived' });
    const expired = makeNotification({ kind: 'call_reminder', params: { calledAt: T0, expired: true } });
    expect(pickReasonLine(visit, [expired])).toEqual({ kind: 'call_expired' });
    const reminder = makeNotification({ kind: 'call_reminder', params: { calledAt: T0, expired: false } });
    expect(pickReasonLine(visit, [reminder])).toBeNull();
  });

  it('на стоянке после окна — режим ожидания свободного окна', () => {
    expect(pickReasonLine(makeVisit({ status: 'arrived', standby: true }), [])).toEqual({ kind: 'standby' });
  });

  it('проверка: код причины сервера или текст сотрудника как есть', () => {
    expect(pickReasonLine(makeVisit({ status: 'hold', holdReason: 'weight_discrepancy' }), [])).toEqual({
      kind: 'hold',
      reason: 'weight_discrepancy',
      text: null,
    });
    expect(pickReasonLine(makeVisit({ status: 'hold', holdReason: 'Нет пломбы' }), [])).toEqual({
      kind: 'hold',
      reason: null,
      text: 'Нет пломбы',
    });
  });
});

describe('pickPrompt', () => {
  const visit = makeVisit({ status: 'en_route' });
  const offer = makeNotification({
    id: 'offer',
    kind: 'offer_earlier',
    params: { decisionId: 'dec_1', toSlotStart: T0 + HOUR, expiresAt: T0 + 5 * MINUTE },
  });

  it('открытое предложение «раньше» с обратным отсчётом', () => {
    expect(pickPrompt([offer], visit, T0)).toMatchObject({
      kind: 'offer',
      decisionId: 'dec_1',
      expiresAt: T0 + 5 * MINUTE,
    });
  });

  it('истёкшее или прочитанное предложение — не вопрос', () => {
    expect(pickPrompt([offer], visit, T0 + 6 * MINUTE)).toBeNull();
    expect(pickPrompt([{ ...offer, read: true }], visit, T0)).toBeNull();
  });

  it('без срока от сервера — запасной срок', () => {
    const noDeadline = { ...offer, params: { decisionId: 'dec_1', toSlotStart: T0 + HOUR } };
    expect(pickPrompt([noDeadline], visit, T0)).toMatchObject({ expiresAt: T0 + OFFER_FALLBACK_RESPONSE_MS });
  });

  it('«машина стоит?» — только в пути и пока вопрос свежий', () => {
    const stop = makeNotification({ id: 'stop', kind: 'stop_check' });
    expect(pickPrompt([stop], visit, T0)).toMatchObject({ kind: 'stop_check' });
    expect(pickPrompt([stop], visit, T0 + HOUR)).toBeNull();
    expect(pickPrompt([stop], makeVisit({ status: 'arrived' }), T0)).toBeNull();
  });

  it('на заводе и после вызова на КПП вопросов нет', () => {
    expect(pickPrompt([offer], makeVisit({ status: 'at_gate' }), T0)).toBeNull();
    expect(pickPrompt([offer], makeVisit({ status: 'called' }), T0)).toBeNull();
  });
});

describe('recommendedSlots', () => {
  const slot = (start: number, tag: SlotDTO['tag'], available = true, recommended = false): SlotDTO => ({
    start,
    end: start + 30 * MINUTE,
    capacity: 6,
    booked: 2,
    load: 2 / 6,
    available,
    recommended,
    predictedWaitMin: 10,
    hints: [],
    tag,
    leaveAt: null,
  });

  it('не больше двух карточек: «Без очереди» и «Нужен заводу» важнее «Ближайшего»; по времени', () => {
    const result = recommendedSlots([
      slot(3, 'plant_needs'),
      slot(1, 'earliest'),
      slot(2, 'no_queue'),
      slot(4, null),
    ]);
    expect(result.map((s) => s.tag)).toEqual(['no_queue', 'plant_needs']);
    expect(recommendedSlots([slot(5, 'no_queue'), slot(1, 'earliest')]).map((s) => s.start)).toEqual([1, 5]);
  });

  it('заранее выбрано самое важное окно, а не самое раннее; самое раннее доступное — по времени', () => {
    const slots = [slot(1, 'earliest'), slot(5, 'no_queue'), slot(0, null, false)];
    expect(defaultSlot(slots, () => true)?.start).toBe(5);
    expect(defaultSlot(slots, (s) => s.start !== 5)?.start).toBe(1);
    expect(earliestAvailableStart(slots)).toBe(1);
  });

  it('недоступные не рекомендуем; без ярлыков — рекомендованные сервером', () => {
    expect(recommendedSlots([slot(1, 'earliest', false)])).toEqual([]);
    expect(recommendedSlots([slot(1, null, true, true), slot(2, null)]).map((s) => s.start)).toEqual([1]);
  });
});

describe('placesLeft', () => {
  it('свободных мест — ёмкость минус записанные, не меньше нуля', () => {
    expect(placesLeft({ capacity: 5, booked: 3 })).toBe(2);
    expect(placesLeft({ capacity: 5, booked: 7 })).toBe(0);
  });
});
