/**
 * Контракты адаптеров оборудования и внешних систем.
 *
 * Адаптер ничего не знает о визитах и БД: получает и отдаёт примитивы.
 * Время событий (`at`) — время системы (clock.now(), в демо виртуальное), чтобы сервисы
 * сравнивали его с окнами записи. Физические процессы (ход шлагбаума, колебания весов,
 * тайм-ауты связи) идут в реальном времени: железо не ускоряется вместе с демо.
 */
import type { BarrierState, GateSensorsDTO, SmsDTO } from '@tz/shared';
import type { OneCWeighingDoc } from './onec/weighing-doc';

export type { OneCWeighingDoc };

export type Unsubscribe = () => void;

/** Минимальный логгер адаптеров; совместим с pino (`log.warn({ err }, 'msg')`). */
export interface AdapterLogger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

// ───────────────────────────── Интернет ─────────────────────────────

export interface Connectivity {
  /** Есть ли интернет у локального сервера (с учётом демо-переключателя). */
  isOnline(): boolean;
  /** Демо-переключатель «интернет выключен» (в проде — принудительный офлайн). */
  setOnline(online: boolean): void;
  onChange(listener: (online: boolean) => void): Unsubscribe;
}

// ───────────────────────────── Камеры номеров ─────────────────────────────

export type CameraKind = 'sim' | 'http_anpr';

/** Углы номера на кадре: TL, TR, BR, BL в пикселях изображения. */
export type PlateQuad = readonly [
  readonly [number, number],
  readonly [number, number],
  readonly [number, number],
  readonly [number, number],
];

/**
 * Кадр, по которому камера распознала номер:
 *  - demo  — демо-стенд: реальное фото из библиотеки (packages/shared camera-library), ночной ИК-режим;
 *  - image — снимок, присланный камерой (JPEG/PNG уже проверен): сервер сохранит его у себя;
 *  - url   — ссылка на снимок в памяти камеры/видеорегистратора (сервер хранит только ссылку).
 * width/height = 0 — размер неизвестен (камера не сообщила).
 */
export type CameraFrame =
  | { kind: 'demo'; photoId: string; night: boolean }
  | { kind: 'image'; bytes: Buffer; mime: 'image/jpeg' | 'image/png'; width: number; height: number; plateQuad: PlateQuad | null }
  | { kind: 'url'; url: string; width: number; height: number; plateQuad: PlateQuad | null };

/** Сырое распознавание: номер как его прочитала камера, без коррекции по формату. */
export interface PlateCameraRead {
  cameraId: string;
  gateId: string;
  raw: string;
  /** Уверенность распознавания 0..1. */
  confidence: number;
  at: number;
  /** От срабатывания триггера до результата, реальные мс; null — камера не сообщила. */
  recognitionMs: number | null;
  /** Кадр события; null — камера кадр не прислала. */
  frame: CameraFrame | null;
}

/** Распознавание, пришедшее извне: вебхук ANPR-камеры или браузерное OCR демо. */
export interface AnprInput {
  plate: string;
  confidence: number;
  recognitionMs?: number | null;
  frame?: CameraFrame | null;
}

export interface PlateCamera {
  readonly id: string;
  readonly gateId: string;
  readonly kind: CameraKind;
  isOnline(): boolean;
  onRead(listener: (read: PlateCameraRead) => void): Unsubscribe;
  /** Принять готовое распознавание (маршрут POST /api/hw/anpr). Бросает AdapterError на мусор. */
  ingest(input: AnprInput): PlateCameraRead;
  stop(): void;
}

// ───────────────────────────── Шлагбаумы ─────────────────────────────

export type BarrierKind = 'sim' | 'http_relay' | 'modbus_coil';

/**
 * command — команда оператора/системы; travel_done — стрела дошла до крайнего положения;
 * passage — машина проехала (датчик/симулятор); auto_close — никто не проехал за отведённое время;
 * safety — ИК-луч перекрыли во время закрытия: стрела разворачивается вверх.
 */
export type BarrierChangeCause = 'command' | 'travel_done' | 'passage' | 'auto_close' | 'safety';

/** Датчики полосы КПП в том виде, в каком их показывает экран: петля, ИК-луч, светофор, связь. */
export type LaneSensors = GateSensorsDTO;

/** Входы датчиков полосы (дискретные входы контроллера или симулятор). */
export interface LaneDetectorState {
  /** Индукционная петля перед стрелой занята. */
  loopOccupied: boolean;
  /** ИК-луч под стрелой перекрыт. */
  irBeamBlocked: boolean;
}

/** Источник состояния петли и ИК-луча. */
export interface LaneDetectors {
  /** Есть ли ИК-луч: с ним проездом считается только проезд под лучом, а не уход с петли. */
  readonly hasIrBeam: boolean;
  /** Текущее состояние; null — нет связи с модулем входов. */
  read(): LaneDetectorState | null;
  onChange(listener: (state: LaneDetectorState | null) => void): Unsubscribe;
  start(): void;
  stop(): void;
}

export interface BarrierStateChange {
  barrierId: string;
  prev: BarrierState;
  state: BarrierState;
  cause: BarrierChangeCause;
  at: number;
}

export interface Barrier {
  /** Совпадает с id КПП ('gate1'). */
  readonly id: string;
  readonly kind: BarrierKind;
  state(): BarrierState;
  /** false — последняя команда контроллеру не прошла. */
  isOnline(): boolean;
  /** Резолвится, когда стрела открыта; AdapterError — контроллер не ответил. */
  open(): Promise<void>;
  /** Резолвится, когда стрела закрыта. */
  close(): Promise<void>;
  /** Машина проехала — закрыть (если ещё открывается — сразу после открытия). */
  passage(): void;
  onStateChange(listener: (change: BarrierStateChange) => void): Unsubscribe;
  /**
   * Датчики полосы. Без петли и ИК-луча (их нет в конфигурации) — значения, выведенные из
   * положения стрелы: петля и луч свободны, светофор зелёный только при открытой стреле.
   */
  sensors(): LaneSensors;
  /** Вызывается только при изменении показаний. */
  onSensorsChange(listener: (sensors: LaneSensors) => void): Unsubscribe;
  stop(): void;
}

// ───────────────────────────── Весы ─────────────────────────────

export type ScaleKind = 'sim' | 'modbus_tcp';

/**
 * Датчики платформы, которые отдаёт терминал: нагрузка на тензодатчики (пары вдоль платформы
 * от въезда к выезду: левый, правый) и ИК-датчики положения на въезде и выезде.
 */
export interface PlatformSensors {
  cellsKg: number[];
  entryBeamBlocked: boolean;
  exitBeamBlocked: boolean;
}

export interface ScaleReading {
  scaleId: string;
  /** Показание терминала, кг (уже округлено терминалом до цены деления). */
  kg: number;
  /** Собственный признак «вес стабилен» терминала — не замена программному детектору. */
  terminalStable: boolean;
  at: number;
  /** Датчики платформы; null — терминал их не отдаёт (или регистры не настроены). */
  platform: PlatformSensors | null;
}

export interface ScaleTerminal {
  readonly id: string;
  readonly kind: ScaleKind;
  isOnline(): boolean;
  /** Последнее показание (при потере связи — последнее известное). */
  latest(): ScaleReading | null;
  /** Поток показаний ~10 Гц. */
  onReading(listener: (reading: ScaleReading) => void): Unsubscribe;
  onOnlineChange(listener: (online: boolean) => void): Unsubscribe;
  start(): void;
  stop(): void;
}

// ───────────────────────────── SMS ─────────────────────────────

export type SmsChannel = SmsDTO['channel'];
export type SmsGatewayKind = 'sim' | 'http' | 'gsm' | 'failover';

export interface SmsMessage {
  /** E.164: «+77011234567». */
  phone: string;
  text: string;
}

export interface SmsSendResult {
  channel: SmsChannel;
  /** Id у провайдера или номера ссылок модема (+CMGS) через запятую. */
  providerId: string | null;
  /** Сколько SMS ушло фактически (длинный текст режется на части). */
  parts: number;
}

export interface SmsGateway {
  readonly kind: SmsGatewayKind;
  /** Канал, которым уйдёт следующее сообщение (для статуса интеграций). */
  channel(): SmsChannel;
  /** AdapterError: `retryable` подсказывает сервису, стоит ли повторять позже. */
  send(message: SmsMessage): Promise<SmsSendResult>;
  stop(): void;
}

// ───────────────────────────── Пробки ─────────────────────────────

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface TrafficQuery {
  routeId: string;
  from: GeoPoint;
  to: GeoPoint;
}

/** none — источника пробок нет (прод без ключа 2GIS): ETA по истории маршрута. */
export type TrafficKind = 'sim' | '2gis' | 'none';

export interface TrafficEstimate {
  routeId: string;
  /** T_live / T_freeflow, обрезан до [0.8, 2.0]. */
  factor: number;
  at: number;
  source: Exclude<TrafficKind, 'none'>;
  /** Время в пути с пробками и без, с; null — источник их не даёт (симулятор). */
  liveSec: number | null;
  freeFlowSec: number | null;
}

export interface TrafficProvider {
  readonly kind: TrafficKind;
  /** Можно ли сейчас рассчитывать на данные о пробках. */
  isAvailable(): boolean;
  /** null — данных нет (офлайн, ошибка): ETA считается без пробок. Никогда не бросает. */
  getFactor(query: TrafficQuery): Promise<TrafficEstimate | null>;
}

// ───────────────────────────── 1С ─────────────────────────────

export type OneCMode = 'mock' | 'http' | 'file';

export interface OneCSendResult {
  /** Ссылка/номер документа в 1С или имя файла обмена; null — 1С не сообщила. */
  externalId: string | null;
}

export interface OneCClient {
  readonly mode: OneCMode;
  /**
   * Одна попытка доставки. Повторы делает исходящая очередь (integration_outbox), поэтому
   * отправка идемпотентна по doc.id: повтор не создаёт дубль документа в 1С.
   */
  send(doc: OneCWeighingDoc): Promise<OneCSendResult>;
}
