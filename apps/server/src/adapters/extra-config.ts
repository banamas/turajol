/**
 * Настройки оборудования, которых пока нет в общем Config: шлагбаум, GSM-модем, раскладка
 * регистров весового терминала, вторая весовая, пояс завода. Читаются из окружения здесь,
 * чтобы не трогать config.ts (чужая зона); при расширении Config этот файл переезжает туда.
 *
 * BARRIER_DRIVER          sim | http | modbus             (sim — виртуальный шлагбаум)
 * BARRIER_RELAY_URL       URL реле, можно с {action} и {gateId}
 * BARRIER_MODBUS_HOST/PORT/UNIT_ID/COIL                  катушка модуля реле
 * GATE_LOOP_INPUT         дискретный вход индукционной петли (FC02); пусто — петли нет
 * GATE_IR_INPUT           дискретный вход ИК-луча под стрелой; пусто — луча нет
 * GATE_LOOP_INVERT / GATE_IR_INVERT  1 — нормально замкнутый контакт (вход разомкнут = активен)
 * GATE_INPUTS_HOST/PORT/UNIT_ID                         модуль входов (по умолчанию — модуль реле шлагбаума)
 * GSM_MODEM_HOST/PORT     TCP-мост к модему (ser2net); пусто — модема нет
 * MODBUS_REGISTER_TYPE    holding | input
 * MODBUS_WORD_ORDER       high_first | low_first
 * MODBUS_SIGNED           1/0
 * MODBUS_SCALE_FACTOR     кг на единицу регистра
 * MODBUS_STATUS_OFFSET    смещение регистра состояния от регистра веса; пусто — признака покоя нет
 * MODBUS_STABLE_BIT       номер бита «стабильно» в регистре состояния
 * MODBUS_CELLS_OFFSET     смещение первого регистра тензодатчиков от регистра веса; пусто — терминал их не отдаёт
 * MODBUS_CELLS_COUNT      сколько датчиков (по регистру на датчик, знаковое 16-битное), по умолчанию 6
 * MODBUS_CELL_FACTOR      кг на единицу регистра датчика
 * MODBUS_BEAMS_OFFSET     смещение регистра ИК-лучей платформы; пусто — лучей нет
 * MODBUS_BEAM_ENTRY_BIT / MODBUS_BEAM_EXIT_BIT           биты лучей въезда и выезда (1 — перекрыт)
 * MODBUS2_HOST/PORT/UNIT_ID/WEIGHT_REGISTER              весовая №2 (по умолчанию — тот же шлюз, unit id + 1)
 * PLANT_UTC_OFFSET_MIN    пояс завода для профиля пробок (Казахстан — 300)
 */
import type { PhysicsClock } from '../core/clock';
import type { Config } from '../config';
import type { LaneInputsLayout } from './barrier/modbus-lane-detectors';
import type { PlatformRegisterLayout, WordOrder } from './scale/weight-registers';
import type { RegisterType } from './scale/modbus-scale';

export interface ModbusUnitEnv {
  host: string;
  port: number;
  unitId: number;
}

export interface AdapterEnv {
  barrier: {
    driver: 'sim' | 'http' | 'modbus';
    relayUrl: string;
    modbus: ModbusUnitEnv & { coil: number };
    /** Петля и ИК-луч на дискретных входах; null — датчиков полосы нет. */
    inputs: (LaneInputsLayout & { host: string; port: number }) | null;
  };
  gsm: { host: string; port: number } | null;
  scale: {
    registerType: RegisterType;
    wordOrder: WordOrder;
    signed: boolean;
    scaleFactor: number;
    /** Регистр состояния относительно регистра веса; null — терминал не отдаёт признак покоя. */
    stableFlag: { offset: number; bit: number } | null;
    /** Датчики платформы со смещениями от регистра веса; null — терминал их не отдаёт. */
    platform: PlatformOffsets | null;
    wb2: ModbusUnitEnv & { register: number };
  };
  utcOffsetMin: number;
  /** Физическое время демо-оборудования (весы); null/нет — реальное. */
  physics?: PhysicsClock;
}

/** Раскладка датчиков платформы относительно регистра веса (одинакова у обеих весовых). */
export interface PlatformOffsets {
  cells: { offset: number; count: number; scaleFactor: number } | null;
  beams: { offset: number; entryBit: number; exitBit: number } | null;
}

/** Абсолютные адреса датчиков платформы для весов с регистром веса weightRegister. */
export function platformLayout(offsets: PlatformOffsets | null, weightRegister: number): PlatformRegisterLayout | null {
  if (offsets === null) return null;
  return {
    cells: offsets.cells && { register: weightRegister + offsets.cells.offset, count: offsets.cells.count, scaleFactor: offsets.cells.scaleFactor },
    beams: offsets.beams && { register: weightRegister + offsets.beams.offset, entryBit: offsets.beams.entryBit, exitBit: offsets.beams.exitBit },
  };
}

type Env = Readonly<Record<string, string | undefined>>;

export function readAdapterEnv(config: Config, env: Env = process.env): AdapterEnv {
  const read = envReader(env);
  const gsmHost = read.str('GSM_MODEM_HOST', '');
  const statusOffset = read.str('MODBUS_STATUS_OFFSET', '');
  const barrierModbus = {
    host: read.str('BARRIER_MODBUS_HOST', config.scale.host),
    port: read.int('BARRIER_MODBUS_PORT', 502),
    unitId: read.int('BARRIER_MODBUS_UNIT_ID', 1),
    coil: read.int('BARRIER_MODBUS_COIL', 0),
  };
  return {
    barrier: {
      driver: read.oneOf('BARRIER_DRIVER', ['sim', 'http', 'modbus'] as const, 'sim'),
      relayUrl: read.str('BARRIER_RELAY_URL', ''),
      modbus: barrierModbus,
      inputs: readLaneInputs(read, barrierModbus),
    },
    gsm: gsmHost === '' ? null : { host: gsmHost, port: read.int('GSM_MODEM_PORT', 2000) },
    scale: {
      registerType: read.oneOf('MODBUS_REGISTER_TYPE', ['holding', 'input'] as const, 'holding'),
      wordOrder: read.oneOf('MODBUS_WORD_ORDER', ['high_first', 'low_first'] as const, 'high_first'),
      signed: read.bool('MODBUS_SIGNED', true),
      scaleFactor: read.num('MODBUS_SCALE_FACTOR', 1),
      stableFlag: statusOffset === '' ? null : { offset: parseIntStrict('MODBUS_STATUS_OFFSET', statusOffset), bit: read.int('MODBUS_STABLE_BIT', 0) },
      platform: readPlatformOffsets(read),
      wb2: {
        host: read.str('MODBUS2_HOST', config.scale.host),
        port: read.int('MODBUS2_PORT', config.scale.port),
        unitId: read.int('MODBUS2_UNIT_ID', config.scale.unitId + 1),
        register: read.int('MODBUS2_WEIGHT_REGISTER', config.scale.register),
      },
    },
    utcOffsetMin: read.int('PLANT_UTC_OFFSET_MIN', 300),
  };
}

type EnvReader = ReturnType<typeof envReader>;

function readLaneInputs(read: EnvReader, relay: ModbusUnitEnv): AdapterEnv['barrier']['inputs'] {
  const loop = read.optionalInt('GATE_LOOP_INPUT');
  const ir = read.optionalInt('GATE_IR_INPUT');
  if (loop === null && ir === null) return null;
  return {
    host: read.str('GATE_INPUTS_HOST', relay.host),
    port: read.int('GATE_INPUTS_PORT', relay.port),
    unitId: read.int('GATE_INPUTS_UNIT_ID', relay.unitId),
    loop: loop === null ? null : { address: loop, invert: read.bool('GATE_LOOP_INVERT', false) },
    irBeam: ir === null ? null : { address: ir, invert: read.bool('GATE_IR_INVERT', false) },
  };
}

function readPlatformOffsets(read: EnvReader): PlatformOffsets | null {
  const cells = read.optionalInt('MODBUS_CELLS_OFFSET');
  const beams = read.optionalInt('MODBUS_BEAMS_OFFSET');
  if (cells === null && beams === null) return null;
  return {
    cells:
      cells === null
        ? null
        : { offset: cells, count: read.int('MODBUS_CELLS_COUNT', 6), scaleFactor: read.num('MODBUS_CELL_FACTOR', 1) },
    beams:
      beams === null
        ? null
        : { offset: beams, entryBit: read.int('MODBUS_BEAM_ENTRY_BIT', 0), exitBit: read.int('MODBUS_BEAM_EXIT_BIT', 1) },
  };
}

function envReader(env: Env) {
  const str = (name: string, fallback: string): string => {
    const value = env[name];
    return value === undefined || value === '' ? fallback : value;
  };
  return {
    str,
    num(name: string, fallback: number): number {
      const value = str(name, '');
      if (value === '') return fallback;
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error(`Env ${name} must be a number, got "${value}"`);
      return n;
    },
    int(name: string, fallback: number): number {
      const value = str(name, '');
      return value === '' ? fallback : parseIntStrict(name, value);
    },
    /** Целое или null, если переменная не задана (необязательное оборудование). */
    optionalInt(name: string): number | null {
      const value = str(name, '');
      return value === '' ? null : parseIntStrict(name, value);
    },
    bool(name: string, fallback: boolean): boolean {
      const value = str(name, '');
      return value === '' ? fallback : ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
    },
    oneOf<T extends string>(name: string, values: readonly T[], fallback: T): T {
      const value = str(name, fallback);
      const match = values.find((v) => v === value);
      if (match === undefined) throw new Error(`Env ${name} must be one of ${values.join('|')}, got "${value}"`);
      return match;
    },
  };
}

function parseIntStrict(name: string, value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n)) throw new Error(`Env ${name} must be an integer, got "${value}"`);
  return n;
}
