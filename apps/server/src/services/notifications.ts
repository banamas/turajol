/**
 * Уведомления водителю: строка в приложении (SSE 'notification') и, для важных видов, SMS
 * на языке водителя — для кнопочных телефонов и тех, кто не открыл приложение.
 */
import type { DriverNotificationDTO, I18nText, Lang, NotificationKind } from '@tz/shared';
import { toNotificationDTO, pointName } from '../db/mappers';
import { driversRepo, notificationsRepo, pointsRepo } from '../db/repos';
import type { ServiceContext } from './context';
import type { NotificationParams } from './notification-params';
import { createTextFormat, renderNotificationSms, type TextFormat } from './notification-texts';
import type { SettingsService } from './settings';
import type { SmsService } from './sms';

export class NotificationService {
  private placeNames: Map<string, I18nText> | null = null;
  /** Водители, чьи SMS сейчас не отправляются, а собираются (ответ на SMS-команду — одним сообщением). */
  private readonly captures = new Map<string, string[]>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly sms: SmsService,
    private readonly settings: SettingsService,
  ) {}

  notify<K extends NotificationKind>(
    driverId: string,
    visitId: string | null,
    kind: K,
    params: NotificationParams<K>,
  ): DriverNotificationDTO | null {
    const driver = driversRepo.getById(this.ctx.db, driverId);
    if (!driver) {
      this.ctx.log.warn({ driverId, kind }, 'notification for unknown driver skipped');
      return null;
    }
    return this.ctx.uow.run(() => {
      const row = notificationsRepo.insert(this.ctx.db, {
        at: this.ctx.clock.now(),
        driverId,
        visitId,
        kind,
        params,
        read: false,
      });
      const dto = toNotificationDTO(row);
      this.ctx.uow.afterCommit(() => this.ctx.bus.publish('notification', dto));
      const text = renderNotificationSms(kind, params, this.textFormat(driver.lang));
      if (text !== null) this.deliverSms(driverId, driver.phone, text, visitId);
      return dto;
    });
  }

  list(driverId: string): DriverNotificationDTO[] {
    return notificationsRepo.listByDriver(this.ctx.db, driverId, { limit: 50 }).map(toNotificationDTO);
  }

  markRead(driverId: string, ids: readonly string[]): void {
    this.ctx.uow.run(() => notificationsRepo.markRead(this.ctx.db, driverId, ids));
  }

  /** Прочитаны уведомления вида kind о решениях decisionIds (решение закрыто без ответа водителя). */
  markDecisionsRead(driverId: string, kind: NotificationKind, decisionIds: readonly string[]): void {
    const wanted = new Set(decisionIds);
    const ids = notificationsRepo
      .listByDriver(this.ctx.db, driverId, { limit: 50 })
      .filter((n) => !n.read && n.kind === kind && wanted.has(String(n.params['decisionId'])))
      .map((n) => n.id);
    if (ids.length > 0) this.markRead(driverId, ids);
  }

  /**
   * Выполнить fn, собрав SMS этого водителя вместо отправки. Нужен SMS-командам:
   * водитель с кнопочного телефона получает один ответ, а не ответ плюс уведомление.
   */
  captureSms<T>(driverId: string, fn: () => T): { result: T; texts: string[] } {
    const texts: string[] = [];
    const previous = this.captures.get(driverId);
    this.captures.set(driverId, texts);
    try {
      return { result: fn(), texts };
    } finally {
      if (previous) this.captures.set(driverId, previous);
      else this.captures.delete(driverId);
    }
  }

  textFormat(lang: Lang): TextFormat {
    const names = this.places();
    return createTextFormat(lang, this.settings.get().utcOffsetMin, this.ctx.clock.now(), (id) => names.get(id) ?? null);
  }

  private deliverSms(driverId: string, phone: string, text: string, visitId: string | null): void {
    const capture = this.captures.get(driverId);
    if (capture) capture.push(text);
    else this.sms.send({ phone, text, visitId });
  }

  private places(): Map<string, I18nText> {
    if (this.placeNames === null) {
      this.placeNames = new Map(pointsRepo.list(this.ctx.db).map((p) => [p.id, pointName(p)]));
    }
    return this.placeNames;
  }
}
