import { describe, expect, it } from 'vitest';
import { makeVisit, T0 } from './fixtures';
import { buildTimeline, type Timeline, type TimelineStepId, type TimelineState } from './timeline';

function states(timeline: Timeline): Partial<Record<TimelineStepId, TimelineState>> {
  return Object.fromEntries(timeline.items.map((item) => [item.id, item.state]));
}

describe('buildTimeline', () => {
  it('записан: первый этап текущий, остальные впереди', () => {
    const timeline = states(buildTimeline(makeVisit()));
    expect(timeline.booked).toBe('current');
    expect(timeline.on_the_way).toBe('pending');
  });

  it('шлагбаум открыт — текущий этап «взвешивание», КПП пройден', () => {
    const timeline = states(buildTimeline(makeVisit({ status: 'at_gate' })));
    expect(timeline.go_to_gate).toBe('done');
    expect(timeline.weigh_in).toBe('current');
  });

  it('задержан — лента стоит на том этапе, где остановили, с плашкой проверки', () => {
    const times = makeVisit().times;
    const atWeighing = buildTimeline(makeVisit({ status: 'hold', times: { ...times, weigh1At: T0 } }));
    expect(atWeighing.held).toBe(true);
    expect(states(atWeighing).weigh_in).toBe('current');
    const atUnloading = buildTimeline(
      makeVisit({ status: 'hold', times: { ...times, weigh1At: T0, processingAt: T0 } }),
    );
    expect(states(atUnloading).processing).toBe('current');
  });

  it('вес записан — следующий этап текущий, не дожидаясь, пока машина съедет с весов', () => {
    const times = makeVisit().times;
    const weighed = states(buildTimeline(makeVisit({ status: 'weigh_in', times: { ...times, weigh1At: T0 } })));
    expect(weighed.weigh_in).toBe('done');
    expect(weighed.processing).toBe('current');
    const second = states(
      buildTimeline(makeVisit({ status: 'weigh_out', times: { ...times, weigh1At: T0, weigh2At: T0 } })),
    );
    expect(second.weigh_out).toBe('done');
    expect(second.done).toBe('current');
  });

  it('завершён — все этапы выполнены, текущего нет', () => {
    const timeline = buildTimeline(makeVisit({ status: 'completed' }));
    expect(timeline.items.every((item) => item.state === 'done')).toBe(true);
  });

  it('отменён — лента закрыта', () => {
    expect(buildTimeline(makeVisit({ status: 'cancelled' })).closed).toBe(true);
  });
});
