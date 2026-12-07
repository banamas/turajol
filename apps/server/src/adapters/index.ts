/**
 * Сборка адаптеров по конфигурации. Единственное место, где выбираются драйверы.
 *
 * Демо (DEMO_MODE): камера, шлагбаум и пробки — симуляторы (мир демо вымышленный, время
 * виртуальное — живые пробки 2GIS к нему неприменимы); весы, SMS и 1С — по конфигурации,
 * так что на стенде можно показать настоящий терминал или настоящую SMS на телефон жюри.
 * Прод: камера — ANPR-вебхук, шлагбаум/весы/SMS/1С/пробки — по конфигурации.
 *
 * Сначала все адаптеры создаются (ошибки конфигурации всплывают здесь, пока не открыто
 * ни одного соединения), затем запускаются. Возвращаются запущенными; stop() останавливает всё.
 */
import type { Config } from '../config';
import type { Clock } from '../core/clock';
import { HttpRelayBarrier } from './barrier/http-relay-barrier';
import { ModbusCoilBarrier } from './barrier/modbus-coil-barrier';
import { ModbusLaneDetectors } from './barrier/modbus-lane-detectors';
import { SimBarrier } from './barrier/sim-barrier';
import { HttpAnprCamera } from './camera/http-anpr-camera';
import { SimPlateCamera } from './camera/sim-camera';
import { ConnectivityMonitor, httpReachabilityProbe } from './connectivity';
import { platformLayout, readAdapterEnv, type AdapterEnv } from './extra-config';
import { ModbusClientPool } from './modbus/modbus-pool';
import { FileOneCClient, HttpOneCClient, MockOneCClient } from './onec/clients';
import { ModbusTcpScaleTerminal } from './scale/modbus-scale';
import { SimScaleTerminal } from './scale/sim-scale';
import type { WeightRegisterLayout } from './scale/weight-registers';
import { FailoverSmsGateway } from './sms/failover-sms';
import { GsmModemSmsGateway } from './sms/gsm-modem-sms';
import { HttpSmsGateway } from './sms/http-sms';
import { SimSmsGateway } from './sms/sim-sms';
import { NoTrafficProvider } from './traffic/no-traffic';
import { SimTrafficProvider } from './traffic/sim-traffic';
import { TwoGisTrafficProvider } from './traffic/twogis-traffic';
import type {
  AdapterLogger,
  Barrier,
  Connectivity,
  LaneDetectors,
  OneCClient,
  PlateCamera,
  ScaleTerminal,
  SmsGateway,
  TrafficProvider,
} from './types';

export type * from './types';
export { AdapterError, isRetryableAdapterError } from './errors';
export type { CaptureLighting, CaptureQuality } from './camera/ocr-noise';
export { SimPlateCamera } from './camera/sim-camera';
export { SimBarrier } from './barrier/sim-barrier';
export { boomDerivedSensors, sameLaneSensors } from './barrier/lane-sensors';
export { SimScaleTerminal, type ScaleFault } from './scale/sim-scale';
export { axleLayoutFor, UNIFORM_LOAD, type AxleLayout } from './scale/axle-loads';
export { demoFrame, frameLighting, isPlantNight } from './camera/demo-frame';
export { SimTrafficProvider, type TrafficIncident } from './traffic/sim-traffic';
export { SimSmsGateway, type SimSmsRecord } from './sms/sim-sms';
export { countSmsSegments } from './sms/sms-text';
export { MockOneCClient } from './onec/clients';
export { OneCWeighingDocSchema, parseOneCWeighingDoc } from './onec/weighing-doc';
export { toOneCJson, toOneCXml } from './onec/export';

export const ADAPTER_IDS = {
  gate: 'gate1',
  camera: 'cam_gate1',
  scales: ['wb1', 'wb2'],
} as const;

/** Ручки симулятора демо: «подвезти» машину к камере, поставить груз на весы, устроить аварию. */
export interface SimAdapters {
  camera: SimPlateCamera;
  barrier: SimBarrier;
  /** Только симулируемые весовые (настоящий терминал на стенде сюда не попадает). */
  scales: Map<string, SimScaleTerminal>;
  traffic: SimTrafficProvider;
}

export interface Adapters {
  connectivity: Connectivity;
  /** cameraId → камера. */
  cameras: Map<string, PlateCamera>;
  /** gateId → шлагбаум. */
  barriers: Map<string, Barrier>;
  /** scaleId → терминал. */
  scales: Map<string, ScaleTerminal>;
  sms: SmsGateway;
  traffic: TrafficProvider;
  onec: OneCClient;
  /** null вне демо-режима. */
  sim: SimAdapters | null;
  stop(): void;
}

const PROBE_INTERVAL_MS = 30_000;
const TWO_GIS_PROBE_URL = 'https://routing.api.2gis.com';

export function createAdapters(
  config: Config,
  clock: Clock,
  log: AdapterLogger,
  env: AdapterEnv = readAdapterEnv(config),
): Adapters {
  const connectivity = new ConnectivityMonitor(log);
  const modbus = new ModbusClientPool(log);
  const { scales, simScales } = createScales(config, env, clock, log, modbus);
  const { sms, modem } = createSms(config, env, connectivity, clock, log);
  const onec = createOneC(config);

  let camera: PlateCamera;
  let barrier: Barrier;
  let laneDetectors: LaneDetectors | null = null;
  let traffic: TrafficProvider;
  let sim: SimAdapters | null = null;
  if (config.demo) {
    const simCamera = new SimPlateCamera({
      id: ADAPTER_IDS.camera,
      gateId: ADAPTER_IDS.gate,
      clock,
      log,
      utcOffsetMin: env.utcOffsetMin,
    });
    // Проезд под стрелой — физическое время (как у весов), иначе при ×120 полоса «стоит» минутами.
    const physics = env.physics;
    const simBarrier = new SimBarrier({
      id: ADAPTER_IDS.gate,
      clock,
      log,
      ...(physics ? { lane: { timeScale: () => physics.timeScale() } } : {}),
    });
    const simTraffic = new SimTrafficProvider({ clock, connectivity, utcOffsetMin: env.utcOffsetMin });
    if (config.traffic.driver !== 'sim') log.warn({}, 'TRAFFIC_DRIVER ignored in demo mode: demo routes are fictional');
    camera = simCamera;
    barrier = simBarrier;
    traffic = simTraffic;
    sim = { camera: simCamera, barrier: simBarrier, scales: simScales, traffic: simTraffic };
  } else {
    camera = new HttpAnprCamera({ id: ADAPTER_IDS.camera, gateId: ADAPTER_IDS.gate, clock, log });
    laneDetectors = createLaneDetectors(env, log, modbus);
    barrier = createBarrier(env, clock, log, modbus, laneDetectors);
    traffic = createTraffic(config, env, connectivity, clock, log);
    warnAboutSimulatedDrivers(config, log);
  }

  modbus.startAll();
  laneDetectors?.start();
  modem?.start();
  for (const scale of scales.values()) scale.start();
  if (!config.demo) startInternetProbe(config, connectivity);

  log.info(
    {
      demo: config.demo,
      camera: camera.kind,
      barrier: barrier.kind,
      laneSensors: laneDetectors !== null,
      scales: [...scales.values()].map((s) => `${s.id}:${s.kind}`),
      sms: sms.kind,
      traffic: traffic.kind,
      onec: onec.mode,
    },
    'adapters ready',
  );

  return {
    connectivity,
    cameras: new Map([[camera.id, camera]]),
    barriers: new Map([[barrier.id, barrier]]),
    scales,
    sms,
    traffic,
    onec,
    sim,
    stop() {
      for (const scale of scales.values()) scale.stop();
      camera.stop();
      barrier.stop();
      sms.stop();
      modbus.stopAll();
      connectivity.stop();
    },
  };
}

function createScales(
  config: Config,
  env: AdapterEnv,
  clock: Clock,
  log: AdapterLogger,
  modbus: ModbusClientPool,
): { scales: Map<string, ScaleTerminal>; simScales: Map<string, SimScaleTerminal> } {
  const scales = new Map<string, ScaleTerminal>();
  const simScales = new Map<string, SimScaleTerminal>();
  if (config.scale.driver === 'sim') {
    for (const id of ADAPTER_IDS.scales) {
      const scale = new SimScaleTerminal({ id, clock, log, ...(env.physics ? { realNow: () => env.physics!.now() } : {}) });
      env.physics?.onTimeScale((k) => scale.setTimeScale(k));
      scales.set(id, scale);
      simScales.set(id, scale);
    }
    return { scales, simScales };
  }
  const [wb1, wb2] = ADAPTER_IDS.scales;
  const units = [
    { id: wb1, host: config.scale.host, port: config.scale.port, unitId: config.scale.unitId, register: config.scale.register },
    { id: wb2, ...env.scale.wb2 },
  ];
  for (const unit of units) {
    scales.set(
      unit.id,
      new ModbusTcpScaleTerminal({
        id: unit.id,
        reader: modbus.get(unit.host, unit.port),
        unitId: unit.unitId,
        registerType: env.scale.registerType,
        layout: weightLayout(env, unit.register),
        platform: platformLayout(env.scale.platform, unit.register),
        clock,
        log,
      }),
    );
  }
  return { scales, simScales };
}

function weightLayout(env: AdapterEnv, weightRegister: number): WeightRegisterLayout {
  const flag = env.scale.stableFlag;
  return {
    weightRegister,
    wordOrder: env.scale.wordOrder,
    signed: env.scale.signed,
    scaleFactor: env.scale.scaleFactor,
    stableFlag: flag ? { register: weightRegister + flag.offset, bit: flag.bit } : null,
  };
}

/** Петля и ИК-луч на дискретных входах Modbus; не настроены — null (показания по положению стрелы). */
function createLaneDetectors(env: AdapterEnv, log: AdapterLogger, modbus: ModbusClientPool): LaneDetectors | null {
  const inputs = env.barrier.inputs;
  if (inputs === null) return null;
  if (env.barrier.driver === 'sim') {
    log.warn({}, 'GATE_LOOP_INPUT/GATE_IR_INPUT are ignored with BARRIER_DRIVER=sim');
    return null;
  }
  const { host, port, ...layout } = inputs;
  return new ModbusLaneDetectors({ reader: modbus.get(host, port), layout, log });
}

function createBarrier(
  env: AdapterEnv,
  clock: Clock,
  log: AdapterLogger,
  modbus: ModbusClientPool,
  detectors: LaneDetectors | null,
): Barrier {
  const id = ADAPTER_IDS.gate;
  switch (env.barrier.driver) {
    case 'http':
      if (env.barrier.relayUrl === '') throw new Error('BARRIER_RELAY_URL is required for BARRIER_DRIVER=http');
      return new HttpRelayBarrier({ id, url: env.barrier.relayUrl, clock, log, detectors });
    case 'modbus': {
      const { host, port, unitId, coil } = env.barrier.modbus;
      return new ModbusCoilBarrier({ id, writer: modbus.get(host, port), target: { unitId, coil }, clock, log, detectors });
    }
    case 'sim':
      log.info({}, 'no barrier controller configured: barrier state is virtual, guard opens it by hand');
      return new SimBarrier({ id, clock, log });
  }
}

function createSms(
  config: Config,
  env: AdapterEnv,
  connectivity: Connectivity,
  clock: Clock,
  log: AdapterLogger,
): { sms: SmsGateway; modem: GsmModemSmsGateway | null } {
  const modem = config.sms.driver !== 'sim' && env.gsm ? new GsmModemSmsGateway({ ...env.gsm, log }) : null;
  switch (config.sms.driver) {
    case 'sim':
      return { sms: new SimSmsGateway(connectivity, clock), modem };
    case 'gsm':
      if (!modem) throw new Error('GSM_MODEM_HOST is required for SMS_DRIVER=gsm');
      return { sms: modem, modem };
    case 'http': {
      const provider = new HttpSmsGateway({
        urlTemplate: config.sms.httpUrl,
        apiKey: config.sms.apiKey,
        sender: config.sms.sender,
        log,
      });
      return { sms: new FailoverSmsGateway(provider, modem, connectivity, log), modem };
    }
  }
}

function createTraffic(
  config: Config,
  env: AdapterEnv,
  connectivity: Connectivity,
  clock: Clock,
  log: AdapterLogger,
): TrafficProvider {
  if (config.traffic.driver === '2gis' && config.traffic.apiKey !== '') {
    return new TwoGisTrafficProvider({ apiKey: config.traffic.apiKey, clock, connectivity, log, utcOffsetMin: env.utcOffsetMin });
  }
  if (config.traffic.driver === '2gis') log.warn({}, 'TWOGIS_API_KEY is empty: ETA works without traffic');
  return new NoTrafficProvider();
}

function createOneC(config: Config): OneCClient {
  switch (config.onec.mode) {
    case 'mock':
      return new MockOneCClient();
    case 'http':
      return new HttpOneCClient({ url: config.onec.url, user: config.onec.user, password: config.onec.password });
    case 'file':
      return new FileOneCClient(config.onec.dir);
  }
}

/** Вне демо интернет проверяется по-настоящему — по тому внешнему сервису, которым пользуемся. */
function startInternetProbe(config: Config, connectivity: ConnectivityMonitor): void {
  const target = config.sms.driver === 'http' ? originOf(config.sms.httpUrl) : null;
  const url = target ?? (config.traffic.driver === '2gis' ? TWO_GIS_PROBE_URL : null);
  if (url) connectivity.startProbe(httpReachabilityProbe(url), PROBE_INTERVAL_MS);
}

function originOf(url: string): string | null {
  return URL.canParse(url) ? new URL(url).origin : null;
}

function warnAboutSimulatedDrivers(config: Config, log: AdapterLogger): void {
  if (config.scale.driver === 'sim') log.warn({}, 'SCALE_DRIVER=sim outside demo mode: weights are simulated');
  if (config.sms.driver === 'sim') log.warn({}, 'SMS_DRIVER=sim outside demo mode: SMS are not delivered');
}
