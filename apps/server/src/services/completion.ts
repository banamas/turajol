/**
 * Завершение рейса (выезд с территории): статистика водителя (пунктуальность — только поощрение),
 * документ в 1С, «сильный финал» для водителя — время на заводе и чек взвешивания.
 */
import { MINUTE } from '@tz/shared';
import { driversRepo, visitsRepo, weighingsRepo } from '../db/repos';
import type { VisitRow } from '../db/types';
import { arrivedBySlot } from '../domain/kpi';
import { SYSTEM_ACTOR, type Actor, type ServiceContext } from './context';
import type { IntegrationService } from './integration';
import type { NotificationService } from './notifications';
import type { SettingsService } from './settings';
import type { VisitStore } from './visit-store';

/**
 * Если выезд не отметили (камеры на выезде нет), рейс закрывается сам через это время
 * после второго взвешивания. До этого водитель ещё может нажать «Не согласен с весом».
 */
const AUTO_EXIT_AFTER_MS = 10 * MINUTE;

export class CompletionService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly visits: VisitStore,
    private readonly notifications: NotificationService,
    private readonly integration: IntegrationService,
  ) {}

  complete(visitId: string, actor: Actor, cause = 'exit'): VisitRow {
    return this.ctx.uow.run(() => {
      const now = this.ctx.clock.now();
      // Закрытому рейсу весовая больше не назначена; в поле остаются весы последнего взвешивания —
      // их показывает чек водителя (как у рейсов из истории).
      const row = this.visits.transition(
        visitId,
        'completed',
        { gateOutAt: now, weighbridgeId: this.lastScaleOf(visitId), pointId: 'exit1' },
        { actor, cause },
      );
      this.updateDriverStats(row);
      this.integration.enqueueWeighing(visitId);
      this.notifications.notify(row.driverId, visitId, 'completed', {
        minutesOnSite: row.gateInAt === null ? 0 : Math.round((now - row.gateInAt) / MINUTE),
        baselineMin: this.settings.get().baselineGateWaitMin,
        netKg: row.netKg,
      });
      return row;
    });
  }

  /** Фоновая задача: закрыть рейсы, выезд которых не отметили. */
  autoCompleteExits(now: number): void {
    for (const v of visitsRepo.listActive(this.ctx.db)) {
      if (v.status !== 'weigh_out' || v.weigh2At === null || now - v.weigh2At < AUTO_EXIT_AFTER_MS) continue;
      try {
        this.complete(v.id, SYSTEM_ACTOR, 'auto_exit');
      } catch (err) {
        this.ctx.log.error({ err, visitId: v.id }, 'auto exit failed');
      }
    }
  }

  private lastScaleOf(visitId: string): string | null {
    const weighings = weighingsRepo.listByVisit(this.ctx.db, visitId);
    return weighings[weighings.length - 1]?.scaleId ?? null;
  }

  /** Рейтинг 0..5 — сглаженная доля рейсов вовремя (априори 9 из 10), серия — подряд вовремя. */
  private updateDriverStats(visit: VisitRow): void {
    const driver = driversRepo.getById(this.ctx.db, visit.driverId);
    if (!driver) return;
    const onTime = arrivedBySlot(visit, this.ctx.params.kpi);
    const trips = driver.trips + 1;
    const onTimeTrips = driver.onTimeTrips + (onTime ? 1 : 0);
    driversRepo.update(this.ctx.db, driver.id, {
      trips,
      onTimeTrips,
      streak: onTime ? driver.streak + 1 : 0,
      rating: Math.round((50 * (onTimeTrips + 9)) / (trips + 10)) / 10,
    });
  }
}
