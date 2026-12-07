/**
 * Конфигурация из переменных окружения (.env не обязателен — всё имеет разумные значения
 * по умолчанию для демо на ноутбуке). Читается один раз при старте.
 */
import { join, resolve } from 'node:path';

function str(name: string, def: string): string {
  const v = process.env[name];
  return v === undefined || v === '' ? def : v;
}
function num(name: string, def: number): number {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Env ${name} must be a number, got "${v}"`);
  return n;
}
function bool(name: string, def: boolean): boolean {
  const v = process.env[name];
  if (v === undefined || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
}
function oneOf<T extends string>(name: string, values: readonly T[], def: T): T {
  const v = str(name, def);
  if (!(values as readonly string[]).includes(v)) throw new Error(`Env ${name} must be one of ${values.join('|')}`);
  return v as T;
}

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  dbFile: string;
  /** Путь к собранному веб-клиенту (apps/web/dist) — сервер раздаёт его сам. */
  webDist: string;
  /** ГИС-слой площадки завода (GeoJSON по контракту SiteDTO); пусто — демо-площадка. Вне демо. */
  siteFile: string;
  logLevel: string;
  /** Демо-режим: виртуальное время, симулятор, демо-пульт, вход без PIN. */
  demo: boolean;
  /**
   * Режим показа (SHOWCASE=true, вместе с DEMO_MODE): модель завода работает фоном, но система ведёт себя
   * как настоящая — реальное время, вход персонала по PIN, настоящие SMS живым водителям, без демо-элементов
   * в интерфейсе. Пульт управления моделью остаётся только по прямому адресу.
   */
  showcase?: boolean;
  /**
   * STAFF_PIN=false — рабочие места персонала открываются по роли без PIN (для показа проверяющим).
   * Остальное поведение режима не меняется. По умолчанию PIN нужен (вне демо-упрощений).
   */
  staffPin?: boolean;
  /** Ускорение времени при старте демо. */
  demoSpeed: number;
  /** С какого местного времени начинается демо-день: «ЧЧ:ММ» или «now» — текущее время завода. */
  demoStart: string;
  /** Секрет подписи токенов; если пуст — генерируется и хранится в БД. */
  tokenSecret: string;
  /** Ключ для вебхуков оборудования (ANPR-камеры, SMS-шлюз). В демо не требуется. */
  hardwareKey: string;
  sms: { driver: 'sim' | 'http' | 'gsm'; httpUrl: string; apiKey: string; sender: string };
  traffic: { driver: 'sim' | '2gis'; apiKey: string };
  onec: { mode: 'mock' | 'http' | 'file'; url: string; user: string; password: string; dir: string };
  scale: { driver: 'sim' | 'modbus'; host: string; port: number; unitId: number; register: number };
}

/**
 * Папка данных по умолчанию. На Windows — вне OneDrive/Рабочего стола (%LOCALAPPDATA%\TuraZhol):
 * синхронизация облака блокирует файл SQLite во время записи и может сорвать демо.
 */
function defaultDataDir(): string {
  const localAppData = process.env.LOCALAPPDATA;
  return process.platform === 'win32' && localAppData ? join(localAppData, 'TuraZhol', 'data') : './data';
}

export function loadConfig(): Config {
  const dataDir = resolve(str('DATA_DIR', defaultDataDir()));
  const showcase = bool('SHOWCASE', false);
  return {
    port: num('PORT', 8080),
    host: str('HOST', '0.0.0.0'),
    dataDir,
    dbFile: resolve(dataDir, str('DB_FILE', 'tura-zhol.db')),
    webDist: resolve(str('WEB_DIST', '../web/dist')),
    siteFile: str('SITE_FILE', '') === '' ? '' : resolve(str('SITE_FILE', '')),
    logLevel: str('LOG_LEVEL', 'info'),
    // Режим показа держится на модели завода, поэтому включает и демо-движок.
    demo: showcase || bool('DEMO_MODE', true),
    showcase,
    staffPin: bool('STAFF_PIN', true),
    demoSpeed: num('DEMO_SPEED', showcase ? 1 : 10),
    demoStart: str('DEMO_START', showcase ? 'now' : '07:40'),
    tokenSecret: str('TOKEN_SECRET', ''),
    hardwareKey: str('HARDWARE_KEY', ''),
    sms: {
      driver: oneOf('SMS_DRIVER', ['sim', 'http', 'gsm'] as const, 'sim'),
      httpUrl: str('SMS_HTTP_URL', ''),
      apiKey: str('SMS_API_KEY', ''),
      sender: str('SMS_SENDER', 'TuraJol'),
    },
    traffic: {
      driver: oneOf('TRAFFIC_DRIVER', ['sim', '2gis'] as const, 'sim'),
      apiKey: str('TWOGIS_API_KEY', ''),
    },
    onec: {
      mode: oneOf('ONEC_MODE', ['mock', 'http', 'file'] as const, 'mock'),
      url: str('ONEC_URL', ''),
      user: str('ONEC_USER', ''),
      password: str('ONEC_PASSWORD', ''),
      dir: resolve(dataDir, str('ONEC_DIR', 'onec-exchange')),
    },
    scale: {
      driver: oneOf('SCALE_DRIVER', ['sim', 'modbus'] as const, 'sim'),
      host: str('MODBUS_HOST', '127.0.0.1'),
      port: num('MODBUS_PORT', 502),
      unitId: num('MODBUS_UNIT_ID', 1),
      register: num('MODBUS_WEIGHT_REGISTER', 0),
    },
  };
}
