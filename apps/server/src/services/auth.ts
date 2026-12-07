/**
 * Вход: водитель — по телефону и коду из SMS (без паролей и e-mail, иностранные номера тоже),
 * персонал — по роли и PIN (в демо — без PIN). Ограничения частоты защищают от перебора.
 *
 * Сроки кода, токенов и все лимиты считаются по реальному времени: при ускорении демо-часов
 * пятиминутный код иначе истекал бы за 30 секунд.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DriverDTO, Lang, StaffRole, StaffUserDTO } from '@tz/shared';
import { DAY, HOUR, MINUTE, formatPhone, normalizePhone } from '@tz/shared';
import { AppError } from '../core/errors';
import { newId, newOtp } from '../core/ids';
import type { RootDb } from '../db/client';
import { toDriverDTO, toStaffUserDTO } from '../db/mappers';
import { generatePin, isValidPin, savePin, verifyPin } from '../db/pin';
import { driversRepo, kvRepo, otpRepo, staffUsersRepo } from '../db/repos';
import { demoPinOf } from '../db/seed/world';
import type { OtpRow } from '../db/types';
import { BackoffLimiter, SlidingWindowLimiter } from './auth-limits';
import { demoShortcuts, staffPinRequired, type ServiceContext } from './context';
import { renderReply } from './notification-texts';
import type { NotificationService } from './notifications';
import type { SmsService } from './sms';
import { issueToken, readToken } from './tokens';

export type Principal =
  | { readonly kind: 'driver'; readonly driverId: string }
  | { readonly kind: 'staff'; readonly userId: string; readonly role: StaffRole };

const OTP_TTL_MS = 5 * MINUTE;
const OTP_RESEND_MS = 60_000;
const OTP_MAX_ATTEMPTS = 5;
/** Кодов на номер за сутки: защита от SMS-флуда и перебора «запросил — 5 попыток — запросил снова». */
const OTP_DAILY_LIMIT = 10;
const DRIVER_TOKEN_TTL_MS = 30 * DAY;
const STAFF_TOKEN_TTL_MS = 12 * HOUR;
/**
 * Пауза после неверных PIN — по роли и адресу клиента: три опечатки бесплатно, дальше 5 с, 10 с, 20 с…
 * до 5 минут. Роль целиком не блокируется никогда, иначе чужой телефон в Wi-Fi завода
 * мог бы держать весовщика за дверью.
 */
const PIN_BACKOFF = { freeFailures: 3, baseMs: 5_000, maxMs: 5 * MINUTE, forgetMs: 15 * MINUTE } as const;
/** Вне демо — случайный PIN этой длины, если администратор не задал свой. */
const GENERATED_PIN_DIGITS = 6;
/** Адрес для вызовов не из HTTP (тесты, скрипты). */
const LOCAL_CLIENT = 'local';
const TOKEN_SECRET_KEY = 'auth.tokenSecret';

/** Секрет подписи: из конфигурации, иначе сгенерированный и сохранённый в БД (переживает перезапуск). */
export function resolveTokenSecret(db: RootDb, configured: string): string {
  if (configured !== '') return configured;
  const stored = kvRepo.get(db, TOKEN_SECRET_KEY);
  if (typeof stored === 'string' && stored.length >= 32) return stored;
  const secret = randomBytes(32).toString('hex');
  kvRepo.set(db, TOKEN_SECRET_KEY, secret);
  return secret;
}

export interface RequestCodeResult {
  sent: boolean;
  isNew: boolean;
  /** Только в демо: код на экране вместо SMS. */
  demoCode: string | null;
}

export interface VerifyCodeInput {
  phone: string;
  code: string;
  name?: string;
  lang?: Lang;
}

/** Переменная окружения с PIN роли вне демо: STAFF_PIN_DISPATCHER, STAFF_PIN_GATE, … */
function staffPinEnvVar(role: StaffRole): string {
  return `STAFF_PIN_${role.toUpperCase()}`;
}

export type Env = Readonly<Record<string, string | undefined>>;

export class AuthService {
  private readonly codesPerPhone = new SlidingWindowLimiter(OTP_DAILY_LIMIT, DAY);
  private readonly pinFailures = new BackoffLimiter(PIN_BACKOFF);

  constructor(
    private readonly ctx: ServiceContext,
    private readonly sms: SmsService,
    private readonly notifications: NotificationService,
    private readonly secret: string,
  ) {}

  requestCode(phoneInput: string): RequestCodeResult {
    const phone = requirePhone(phoneInput);
    const realNow = this.ctx.realNow();
    // Строка кода живёт и после исчерпания попыток — интервал повтора действует и тогда.
    const existing = otpRepo.get(this.ctx.db, phone);
    if (existing && realNow - existing.sentAt < OTP_RESEND_MS) {
      throw new AppError('rate_limited', 'Code was requested less than a minute ago', {
        retryInSec: secondsUntil(existing.sentAt + OTP_RESEND_MS, realNow),
      });
    }
    const dailyWait = this.codesPerPhone.waitMs(phone, realNow);
    if (dailyWait > 0) {
      throw new AppError('rate_limited', 'Too many codes for this number today', {
        retryInSec: secondsUntil(realNow + dailyWait, realNow),
      });
    }
    const driver = driversRepo.getByPhone(this.ctx.db, phone);
    const code = newOtp(4);
    this.ctx.uow.run(() => {
      otpRepo.upsert(this.ctx.db, {
        phone,
        codeHash: this.hashCode(phone, code),
        expiresAt: realNow + OTP_TTL_MS,
        sentAt: realNow,
        attempts: 0,
      });
      const text = renderReply('otp', { code }, this.notifications.textFormat(driver?.lang ?? 'ru'));
      // Код уходит в шлюз, но не в журнал SMS: журнал видят диспетчер, КПП и весовая.
      this.sms.send({ phone, text, visitId: null, secret: code });
    });
    this.codesPerPhone.record(phone, realNow);
    // Режим показа без подключённого SMS-провайдера: код иначе не дойти, поэтому он на экране, как в демо.
    const showCode = demoShortcuts(this.ctx) || (this.ctx.demo && !this.sms.deliversForReal(phone));
    return { sent: true, isNew: driver === null, demoCode: showCode ? code : null };
  }

  verifyCode(input: VerifyCodeInput): { token: string; driver: DriverDTO } {
    const phone = requirePhone(input.phone);
    const realNow = this.ctx.realNow();
    const otp = otpRepo.get(this.ctx.db, phone);
    if (!otp) throw new AppError('invalid_code', 'Code expired or not requested');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw codeBurned(otp, realNow);
    if (otp.expiresAt <= realNow) throw new AppError('invalid_code', 'Code expired or not requested');
    const attempts = otpRepo.incrementAttempts(this.ctx.db, phone);
    if (attempts === null) throw new AppError('invalid_code', 'Code expired or not requested');
    // Параллельные запросы могли исчерпать попытки между чтением и увеличением счётчика.
    if (attempts > OTP_MAX_ATTEMPTS) throw codeBurned(otp, realNow);
    if (!safeEqual(otp.codeHash, this.hashCode(phone, input.code.trim()))) {
      // Пятая ошибка сжигает код: строка остаётся с моментом отправки, новый код — не раньше интервала повтора.
      throw new AppError('invalid_code', 'Wrong code', { attemptsLeft: OTP_MAX_ATTEMPTS - attempts });
    }
    const driver = this.ctx.uow.run(() => {
      otpRepo.remove(this.ctx.db, phone);
      return this.upsertDriver(phone, input.name?.trim(), input.lang);
    });
    const token = issueToken(
      { sub: driver.id, role: 'driver', exp: this.ctx.realNow() + DRIVER_TOKEN_TTL_MS },
      this.secret,
    );
    return { token, driver: toDriverDTO(driver) };
  }

  /** clientIp — адрес клиента: пауза после неверных PIN считается по паре (роль, адрес). */
  staffLogin(
    role: StaffRole,
    pin: string | undefined,
    clientIp: string = LOCAL_CLIENT,
  ): { token: string; user: StaffUserDTO } {
    const user = staffUsersRepo.findByRole(this.ctx.db, role);
    if (!user) throw new AppError('not_found', `No staff user with role ${role}`);
    if (staffPinRequired(this.ctx, role)) this.checkPin(`${role}|${clientIp}`, user.id, user.pinHash, pin);
    const token = issueToken({ sub: user.id, role, exp: this.ctx.realNow() + STAFF_TOKEN_TTL_MS }, this.secret);
    return { token, user: toStaffUserDTO(user) };
  }

  /**
   * Вне демо PIN персонала не может оставаться демо-PIN из документации (1111, 0000…).
   * STAFF_PIN_<РОЛЬ> задаёт PIN явно (применяется при каждом старте); иначе демо-PIN заменяется
   * случайным из 6 цифр, который печатается в лог один раз. В демо вход без PIN — ничего не делаем.
   */
  provisionStaffPins(env: Env = process.env): void {
    if (demoShortcuts(this.ctx)) return;
    const generated: string[] = [];
    this.ctx.uow.run(() => {
      for (const user of staffUsersRepo.list(this.ctx.db)) {
        const envVar = staffPinEnvVar(user.role);
        const fromEnv = env[envVar];
        if (fromEnv !== undefined && fromEnv !== '') {
          if (!isValidPin(fromEnv)) throw new Error(`${envVar} must be 4 to 12 digits`);
          if (!verifyPin(fromEnv, user.id, user.pinHash)) savePin(this.ctx.db, user.id, fromEnv);
          continue;
        }
        const demoPin = demoPinOf(user.id);
        if (demoPin === null || !verifyPin(demoPin, user.id, user.pinHash)) continue;
        const pin = generatePin(GENERATED_PIN_DIGITS);
        savePin(this.ctx.db, user.id, pin);
        generated.push(`${user.role} (${user.name}): ${pin}`);
      }
    });
    if (generated.length === 0) return;
    this.ctx.log.warn(
      { roles: generated.length },
      `Демо-PIN персонала заменены случайными. ЗАПИШИТЕ ИХ — больше они не будут показаны: ${generated.join('; ')}. ` +
        'Свой PIN: переменная окружения STAFF_PIN_<РОЛЬ> (DISPATCHER, GATE, SCALE, MANAGER, ADMIN) и перезапуск.',
    );
  }

  /** null — токен недействителен или его владелец больше не существует. */
  authenticate(token: string): Principal | null {
    const payload = readToken(token, this.secret, this.ctx.realNow());
    if (!payload) return null;
    if (payload.role === 'driver') {
      return driversRepo.getById(this.ctx.db, payload.sub) ? { kind: 'driver', driverId: payload.sub } : null;
    }
    const user = staffUsersRepo.getById(this.ctx.db, payload.sub);
    return user && user.role === payload.role ? { kind: 'staff', userId: user.id, role: user.role } : null;
  }

  me(principal: Principal): { kind: 'driver'; driver: DriverDTO } | { kind: 'staff'; user: StaffUserDTO } {
    if (principal.kind === 'driver') {
      const driver = driversRepo.getById(this.ctx.db, principal.driverId);
      if (!driver) throw new AppError('unauthorized', 'Driver not found');
      return { kind: 'driver', driver: toDriverDTO(driver) };
    }
    const user = staffUsersRepo.getById(this.ctx.db, principal.userId);
    if (!user) throw new AppError('unauthorized', 'Staff user not found');
    return { kind: 'staff', user: toStaffUserDTO(user) };
  }

  private upsertDriver(phone: string, name: string | undefined, lang: Lang | undefined) {
    const existing = driversRepo.getByPhone(this.ctx.db, phone);
    if (existing) {
      const patch = { ...(name ? { name } : {}), ...(lang ? { lang } : {}) };
      return Object.keys(patch).length > 0 ? driversRepo.update(this.ctx.db, existing.id, patch) : existing;
    }
    // Имя спросим на следующем экране; до того диспетчер видит хотя бы телефон.
    return driversRepo.insert(this.ctx.db, {
      id: newId('drv'),
      phone,
      name: name || formatPhone(phone),
      lang: lang ?? 'ru',
      simulated: false,
      createdAt: this.ctx.clock.now(),
    });
  }

  private checkPin(key: string, userId: string, pinHash: string, pin: string | undefined): void {
    const now = this.ctx.realNow();
    const wait = this.pinFailures.waitMs(key, now);
    if (wait > 0) {
      throw new AppError('rate_limited', 'Too many wrong PINs, try again later', {
        retryInSec: secondsUntil(now + wait, now),
      });
    }
    if (pin === undefined || pin === '' || !verifyPin(pin, userId, pinHash)) {
      this.pinFailures.fail(key, now);
      throw new AppError('unauthorized', 'Wrong PIN');
    }
    this.pinFailures.succeed(key);
  }

  private hashCode(phone: string, code: string): string {
    return createHash('sha256').update(`${code}:${phone}:${this.secret}`).digest('hex');
  }
}

/** Попытки исчерпаны: код сожжён, новый — после интервала повтора от момента отправки. */
function codeBurned(otp: OtpRow, realNow: number): AppError {
  return new AppError('rate_limited', 'Too many attempts, request a new code', {
    retryInSec: secondsUntil(otp.sentAt + OTP_RESEND_MS, realNow),
  });
}

function secondsUntil(at: number, now: number): number {
  return Math.max(0, Math.ceil((at - now) / 1000));
}

function requirePhone(input: string): string {
  const phone = normalizePhone(input);
  if (!phone) throw new AppError('invalid_phone', 'Not a phone number');
  return phone;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
