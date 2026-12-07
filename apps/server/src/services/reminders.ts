/**
 * Напоминания перед окном (research: цифровые напоминания снижают неявки на ~25 %):
 *   T−12 ч — напоминание; T−2 ч — «подтвердите „Еду“, чтобы сохранить место»;
 *   «пора выезжать» — по времени в пути маршрута; T−30 мин — напоминание.
 * Не больше одного напоминания за проход и не больше четырёх за рейс: если после прыжка
 * времени «просрочено» сразу несколько, уходит только самое свежее, остальные помечаются.
 */
import { HOUR, MINUTE } from '@tz/shared';
import { driversRepo, visitsRepo } from '../db/repos';
import type { VisitRow } from '../db/types';
import { leaveByAt } from '../domain/eta';
import { SYSTEM_ACTOR, type ServiceContext } from './context';
import type { EtaModels } from './eta-models';
import type { NotificationService } from './notifications';
import type { VisitStore } from './visit-store';

type Stage = 'T12h' | 'T2h' | 'leave' | 'T30m';

/** «Пора выезжать» и T−30 мин рядом — второе не шлём, если первое ушло недавно. */
const LEAVE_SUPPRESSES_T30_MS = 20 * MINUTE;

interface DueStage {
  stage: Stage;
  at: number;
}

export class ReminderService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly visits: VisitStore,
    private readonly notifications: NotificationService,
    private readonly eta: EtaModels,
  ) {}

  run(now: number): void {
    for (const visit of visitsRepo.listActive(this.ctx.db)) {
      if (visit.status !== 'booked' || visit.slotStart === null || visit.slotEnd === null || visit.slotStart <= now) continue;
      try {
        this.remind(visit, now);
      } catch (err) {
        this.ctx.log.error({ err, visitId: visit.id }, 'reminder failed');
      }
    }
  }

  private remind(visit: VisitRow, now: number): void {
    const stages = this.stages(visit);
    const due = stages
      .filter((s) => !visit.remindersSent.includes(s.stage) && s.at <= now && s.at >= visit.bookedAt)
      .sort((a, b) => a.at - b.at);
    const latest = due[due.length - 1];
    if (!latest) return;
    const leave = stages.find((s) => s.stage === 'leave');
    const skip =
      latest.stage === 'T30m' &&
      leave !== undefined &&
      visit.remindersSent.includes('leave') &&
      leave.at >= latest.at - LEAVE_SUPPRESSES_T30_MS;
    const sent = [...visit.remindersSent, ...due.map((d) => d.stage)];
    this.ctx.uow.run(() => {
      this.visits.update(
        visit.id,
        { remindersSent: sent },
        { actor: SYSTEM_ACTOR, cause: 'reminder', data: { stage: latest.stage } },
        skip ? null : 'reminder',
      );
      if (!skip) this.send(visit, latest.stage, now);
    });
  }

  private stages(visit: VisitRow): DueStage[] {
    const slotStart = visit.slotStart!;
    const stages: DueStage[] = [
      { stage: 'T12h', at: slotStart - 12 * HOUR },
      { stage: 'T30m', at: slotStart - 30 * MINUTE },
    ];
    if (visit.confirmedAt === null) stages.push({ stage: 'T2h', at: slotStart - 2 * HOUR });
    const driver = driversRepo.getById(this.ctx.db, visit.driverId);
    const travel = this.eta.travel(visit.supplierId, this.ctx.clock.now(), null, driver);
    if (travel) stages.push({ stage: 'leave', at: leaveByAt(slotStart, travel) });
    return stages;
  }

  private send(visit: VisitRow, stage: Stage, now: number): void {
    const slotStart = visit.slotStart!;
    const slotEnd = visit.slotEnd!;
    switch (stage) {
      case 'T12h':
      case 'T30m':
        this.notifications.notify(visit.driverId, visit.id, 'reminder', {
          slotStart,
          slotEnd,
          minutesLeft: Math.round((slotStart - now) / MINUTE),
        });
        return;
      case 'T2h':
        this.notifications.notify(visit.driverId, visit.id, 'confirm_request', { slotStart, slotEnd });
        return;
      case 'leave':
        this.notifications.notify(visit.driverId, visit.id, 'leave_now', { slotStart, leaveAt: now });
        return;
    }
  }
}
