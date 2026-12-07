/**
 * Рейс простыми словами (model/tripStory → текст на языке интерфейса).
 */
import { useCallback } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { isTKey, useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import type { NextStep, TripStory, Whereabouts } from '../model/tripStory';

export interface TripText {
  readonly where: string;
  /** Уточнение под «где сейчас»: нет GPS, стоит, поломка, причина проверки. */
  readonly whereNote: string | null;
  /** null — дальше ничего (рейс закрыт). */
  readonly next: string | null;
}

export function useTripText(): (story: TripStory) => TripText {
  const t = useT();
  const f = useFormat();
  const { pointName, scaleName } = useBootstrap();

  return useCallback(
    (story: TripStory): TripText => {
      const scale = (id: string | null) => (id ? scaleName(id) : t('dispatcher.truck.nextIs.weigh_plain'));
      const point = (id: string | null) => (id ? pointName(id) : '—');
      const lane = (id: 'booked' | 'walk_in') => t(`dispatcher.lanes.${id}`);

      const where = (w: Whereabouts): { text: string; note: string | null } => {
        switch (w.kind) {
          case 'not_departed':
            return { text: t('dispatcher.truck.whereIs.not_departed'), note: null };
          case 'on_road': {
            const text = w.km !== null ? t('dispatcher.truck.whereIs.on_road', { km: f.number(w.km) }) : t('dispatcher.truck.whereIs.on_road_plain');
            const notes = [
              w.breakdown ? t('dispatcher.truck.whereIs.breakdown') : null,
              w.stopped && !w.breakdown ? t('dispatcher.truck.whereIs.stopped') : null,
              w.gps ? null : t('dispatcher.truck.whereIs.no_gps'),
            ].filter((n): n is string => n !== null);
            return { text, note: notes.length ? notes.join(' · ') : null };
          }
          case 'parking':
            return {
              text: w.stall !== null ? t('dispatcher.truck.whereIs.parking', { stall: String(w.stall) }) : t('dispatcher.truck.whereIs.parking_plain'),
              note: null,
            };
          case 'to_gate':
            return { text: t('dispatcher.truck.whereIs.to_gate', { lane: lane(w.lane) }), note: null };
          case 'at_barrier':
            return { text: t('dispatcher.truck.whereIs.at_barrier', { lane: lane(w.lane) }), note: null };
          case 'to_scale':
            return { text: t('dispatcher.truck.whereIs.to_scale', { scale: scale(w.scaleId) }), note: null };
          case 'on_scale':
            return { text: t(w.second ? 'dispatcher.truck.whereIs.on_scale_second' : 'dispatcher.truck.whereIs.on_scale_first', { scale: scale(w.scaleId) }), note: null };
          case 'to_point':
            return { text: t('dispatcher.truck.whereIs.to_point', { point: point(w.pointId) }), note: null };
          case 'at_point':
            return {
              text: w.queued
                ? t('dispatcher.truck.whereIs.at_point_queued', { point: point(w.pointId) })
                : t(w.pointId?.startsWith('l_') ? 'dispatcher.truck.whereIs.at_point_out' : 'dispatcher.truck.whereIs.at_point_in', { point: point(w.pointId) }),
              note: null,
            };
          case 'leaving':
            return { text: t('dispatcher.truck.whereIs.leaving'), note: null };
          case 'hold': {
            const key = w.reason ? `alerts.${w.reason}.title` : null;
            const reason = key && isTKey(key) ? t(key) : w.reason;
            return { text: t('dispatcher.truck.whereIs.hold'), note: reason ? t('dispatcher.drawer.holdReason', { reason }) : null };
          }
          case 'closed':
            return { text: t(`dispatcher.truck.whereIs.${w.status}`), note: null };
        }
      };

      const next = (n: NextStep): string | null => {
        switch (n.kind) {
          case 'arrive':
            return t('dispatcher.truck.nextIs.arrive');
          case 'wait_call':
            return n.position !== null ? t('dispatcher.truck.nextIs.wait_call', { position: String(n.position) }) : t('dispatcher.truck.nextIs.wait_call_plain');
          case 'camera':
            return t('dispatcher.truck.nextIs.camera');
          case 'weigh':
            if (n.scaleId === null) return t('dispatcher.truck.nextIs.weigh_plain');
            return t(n.second ? 'dispatcher.truck.nextIs.weigh_second' : 'dispatcher.truck.nextIs.weigh_first', { scale: scaleName(n.scaleId) });
          case 'process':
            if (n.pointId === null) return t('dispatcher.truck.nextIs.process_plain');
            return t(n.direction === 'outbound' ? 'dispatcher.truck.nextIs.process_out' : 'dispatcher.truck.nextIs.process_in', { point: pointName(n.pointId) });
          case 'exit':
            return t('dispatcher.truck.nextIs.exit');
          case 'decide':
            return t('dispatcher.truck.nextIs.decide');
          case 'none':
            return null;
        }
      };

      const w = where(story.where);
      return { where: w.text, whereNote: w.note, next: next(story.next) };
    },
    [t, f, pointName, scaleName],
  );
}
