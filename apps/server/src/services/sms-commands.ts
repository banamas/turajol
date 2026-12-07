/**
 * SMS-команды для кнопочных телефонов: «1 — еду, 2 40 — опаздываю, 3 — поломка», статус,
 * отмена и запись «ЗАПИСЬ 245KZA02 ГЛИНА» с выбором одного из трёх окон цифрой.
 * Ответ — одно SMS на языке водителя: уведомления, которые вызвало действие, не уходят
 * отдельными сообщениями, а становятся текстом ответа.
 */
import type { Lang } from '@tz/shared';
import { HOUR, MINUTE, formatPhone, isPreGateStatus, localDateKey, normalizePhone, parseHm } from '@tz/shared';
import { AppError } from '../core/errors';
import { newId } from '../core/ids';
import { driversRepo, materialsRepo, vehiclesRepo, visitsRepo, waybillsRepo } from '../db/repos';
import type { DriverRow, VisitRow } from '../db/types';
import { parseSmsCommand, type MaterialVocabulary, type SmsCommand } from '../domain/sms-commands';
import type { BookingService } from './booking';
import type { Actor, ServiceContext } from './context';
import type { DriverService } from './driver';
import { renderReply, type ReplyKey, type ReplyParamsMap, type TextFormat } from './notification-texts';
import type { NotificationService } from './notifications';
import type { SettingsService } from './settings';
import type { SmsService } from './sms';
import type { VisitStore } from './visit-store';

/** Меню выбора окна живёт столько реального времени. */
const MENU_TTL_MS = 15 * MINUTE;
/** «1» за 3 ч до окна и ближе — это «выехал», раньше — подтверждение «приеду». */
const DEPART_WINDOW_MS = 3 * HOUR;
const MENU_SIZE = 3;
const KAZAKH_LETTERS = /[әғқңөұүһі]/i;

interface BookingMenu {
  readonly options: readonly number[];
  readonly plate: string;
  readonly materialId: string;
  readonly expiresAtReal: number;
}

/** Ответ: готовый шаблон или тексты уведомлений, которые вызвало действие. */
type Reply = { readonly render: (f: TextFormat) => string } | { readonly texts: string[] };

function reply<K extends ReplyKey>(key: K, params: ReplyParamsMap[K]): Reply {
  return { render: (f) => renderReply(key, params, f) };
}

export class SmsCommandService {
  private readonly menus = new Map<string, BookingMenu>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly settings: SettingsService,
    private readonly sms: SmsService,
    private readonly notifications: NotificationService,
    private readonly visits: VisitStore,
    private readonly booking: BookingService,
    private readonly drivers: DriverService,
  ) {
    ctx.bus.on('demo.reset', () => this.menus.clear());
  }

  /** Входящее SMS → действие → ответ (отправляется SMS и возвращается вызывающему). */
  inbound(phoneInput: string, text: string): { reply: string | null } {
    const phone = normalizePhone(phoneInput);
    if (!phone) throw new AppError('invalid_phone', 'Not a phone number');
    const existing = driversRepo.getByPhone(this.ctx.db, phone);
    const visit = existing ? this.currentVisit(existing.id) : null;
    this.sms.logInbound(phone, text, visit?.id ?? null);

    const menu = this.openMenu(phone);
    const command = parseSmsCommand(text, { menuOpen: menu !== null, materials: this.vocabulary() });
    const lang: Lang = existing?.lang ?? (KAZAKH_LETTERS.test(text) ? 'kk' : 'ru');
    const answer = this.safeExecute(command, phone, existing, visit, menu, lang);
    const format = this.notifications.textFormat(existing?.lang ?? lang);
    const replyText = 'texts' in answer ? answer.texts.join(' ') : answer.render(format);
    const finalText = replyText === '' ? renderReply('done', {}, format) : replyText;
    this.sms.send({ phone, text: finalText, visitId: visit?.id ?? null });
    return { reply: finalText };
  }

  /** Водитель с кнопочного телефона не увидит код ошибки — в ответ уходит подсказка с командами. */
  private safeExecute(...args: Parameters<SmsCommandService['execute']>): Reply {
    try {
      return this.execute(...args);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      this.ctx.log.warn({ err: err.message, code: err.code, command: args[0].kind }, 'sms command rejected');
      return reply('help', {});
    }
  }

  private execute(
    command: SmsCommand,
    phone: string,
    driver: DriverRow | null,
    visit: VisitRow | null,
    menu: BookingMenu | null,
    lang: Lang,
  ): Reply {
    switch (command.kind) {
      case 'help':
      case 'unknown':
        return reply('help', {});
      case 'book':
        return this.startBooking(command, phone, driver ?? this.register(phone, lang));
      case 'choose':
        return driver && menu ? this.choose(phone, driver, menu, command.option) : reply('help', {});
      default:
        break;
    }
    if (!driver) return reply('not_registered', {});
    if (!visit) return reply('no_visit', {});
    const actor: Actor = { kind: 'driver', driverId: driver.id };
    try {
      return this.onVisit(command, driver, visit, actor);
    } catch (err) {
      if (err instanceof AppError && (err.code === 'invalid_transition' || err.code === 'conflict')) {
        return reply('not_now', { status: this.visits.get(visit.id).status });
      }
      throw err;
    }
  }

  private onVisit(command: SmsCommand, driver: DriverRow, visit: VisitRow, actor: Actor): Reply {
    const captured = (fn: () => void): Reply => ({ texts: this.notifications.captureSms(driver.id, fn).texts });
    switch (command.kind) {
      case 'confirm':
        return captured(() => this.confirm(visit, actor));
      case 'late':
        return captured(() => this.drivers.delay(visit.id, command.minutes, actor));
      case 'breakdown':
        return captured(() => this.drivers.breakdown(visit.id, actor));
      case 'resting':
        return captured(() => this.drivers.stopCheck(visit.id, 'resting', actor));
      case 'cancel':
        return captured(() => this.drivers.cancel(visit.id, 'sms', actor));
      case 'status': {
        const dto = this.visits.dto(visit.id);
        return reply('status', {
          number: dto.number,
          status: dto.status,
          slotStart: dto.slotStart,
          slotEnd: dto.slotEnd,
          position: dto.queuePosition,
        });
      }
      default:
        return reply('help', {});
    }
  }

  /** «1»: после поломки — снова в пути; вызванный — «понял»; скоро окно — «выехал»; иначе — «приеду». */
  private confirm(visit: VisitRow, actor: Actor): void {
    const now = this.ctx.clock.now();
    if (visit.breakdownAt !== null) this.drivers.resume(visit.id, actor);
    else if (visit.status === 'called') this.drivers.ackCall(visit.id, actor);
    else if (visit.status === 'booked' && visit.slotStart !== null && visit.slotStart - now <= DEPART_WINDOW_MS) {
      this.drivers.depart(visit.id, actor);
    } else this.drivers.confirm(visit.id, actor);
  }

  private startBooking(command: Extract<SmsCommand, { kind: 'book' }>, phone: string, driver: DriverRow): Reply {
    const vehicles = vehiclesRepo.listByDriver(this.ctx.db, driver.id);
    const plate = command.plate ?? (vehicles.length === 1 ? vehicles[0]!.plate : null);
    if (plate === null) return reply('book_need_plate', {});
    const waybill = waybillsRepo.findOpenByPlate(this.ctx.db, plate);
    const lastVisit = visitsRepo.listByDriver(this.ctx.db, driver.id, { limit: 1 })[0];
    const materialId = command.materialId ?? waybill?.materialId ?? lastVisit?.materialId ?? null;
    if (materialId === null) return reply('book_need_material', {});
    const vehicle = vehiclesRepo.get(this.ctx.db, plate);
    if (!vehicle || vehicle.driverId !== driver.id) {
      this.drivers.addVehicle(driver.id, { plate, type: vehicle?.type ?? defaultVehicleType(materialId) });
    }
    const options = this.slotOptions(driver.id, materialId, command.day, command.time);
    if (options.length === 0) return reply('book_no_slots', {});
    this.menus.set(phone, { options, plate, materialId, expiresAtReal: this.ctx.realNow() + MENU_TTL_MS });
    return reply('book_options', { options });
  }

  private choose(phone: string, driver: DriverRow, menu: BookingMenu, option: 1 | 2 | 3): Reply {
    const slotStart = menu.options[option - 1];
    if (slotStart === undefined) return reply('book_options', { options: menu.options });
    const actor: Actor = { kind: 'driver', driverId: driver.id };
    try {
      const { texts } = this.notifications.captureSms(driver.id, () =>
        this.booking.book(
          driver.id,
          { plate: menu.plate, materialId: menu.materialId, supplierId: null, waybillId: null, slotStart },
          actor,
          'sms',
        ),
      );
      this.menus.delete(phone);
      return { texts };
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'slot_full') throw err;
      // Пока водитель выбирал, окно заняли — предлагаем свежие варианты.
      const options = this.slotOptions(driver.id, menu.materialId, null, null);
      if (options.length === 0) return reply('book_no_slots', {});
      this.menus.set(phone, { ...menu, options, expiresAtReal: this.ctx.realNow() + MENU_TTL_MS });
      return reply('book_options', { options });
    }
  }

  /** Три варианта: ближайшие к желаемому времени, иначе — рекомендованные ИИ. */
  private slotOptions(driverId: string, materialId: string, day: 'today' | 'tomorrow' | null, time: string | null): number[] {
    const now = this.ctx.clock.now();
    const offset = this.settings.get().utcOffsetMin;
    const date = localDateKey(day === 'tomorrow' ? now + 24 * HOUR : now, offset);
    const { slots } = this.booking.slots({ date, materialId }, driverId);
    const available = slots.filter((s) => s.available);
    if (time !== null) {
      const wanted = parseHm(time);
      const byTime = available
        .map((s) => s.start)
        .filter((start) => localMinutes(start, offset) >= wanted)
        .sort((a, b) => a - b);
      if (byTime.length > 0) return byTime.slice(0, MENU_SIZE);
    }
    return available.slice(0, MENU_SIZE).map((s) => s.start);
  }

  private register(phone: string, lang: Lang): DriverRow {
    return driversRepo.insert(this.ctx.db, {
      id: newId('drv'),
      phone,
      name: formatPhone(phone),
      lang,
      simulated: false,
      createdAt: this.ctx.clock.now(),
    });
  }

  private openMenu(phone: string): BookingMenu | null {
    const menu = this.menus.get(phone);
    if (!menu) return null;
    if (menu.expiresAtReal <= this.ctx.realNow()) {
      this.menus.delete(phone);
      return null;
    }
    return menu;
  }

  /** Рейс, о котором пишет водитель: уже на заводе, иначе ближайший по окну. */
  private currentVisit(driverId: string): VisitRow | null {
    const active = visitsRepo
      .listByDriver(this.ctx.db, driverId, { limit: 10 })
      .filter((v) => v.status !== 'completed' && v.status !== 'cancelled' && v.status !== 'no_show');
    active.sort(
      (a, b) =>
        Number(isPreGateStatus(a.status)) - Number(isPreGateStatus(b.status)) ||
        (a.slotStart ?? a.createdAt) - (b.slotStart ?? b.createdAt),
    );
    return active[0] ?? null;
  }

  private vocabulary(): MaterialVocabulary[] {
    return materialsRepo.list(this.ctx.db).map((m) => ({ id: m.id, names: [m.nameRu, m.nameKk, m.nameEn, m.code] }));
  }
}

function localMinutes(ms: number, utcOffsetMin: number): number {
  const local = (ms / MINUTE + utcOffsetMin) % (24 * 60);
  return local < 0 ? local + 24 * 60 : local;
}

function defaultVehicleType(materialId: string) {
  if (materialId === 'cement_bulk') return 'cement_tanker' as const;
  if (materialId === 'cement_bag') return 'flatbed' as const;
  return 'tipper_trailer' as const;
}
