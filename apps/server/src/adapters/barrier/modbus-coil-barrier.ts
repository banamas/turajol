/**
 * Шлагбаум через модуль дискретных выходов Modbus TCP (реле на DIN-рейке).
 * Режим «уровень»: катушка включена — вход «открыть» контроллера шлагбаума замкнут и стрела
 * держится открытой; выключена — контроллер закрывает. Так система, а не таймер контроллера,
 * решает, когда закрывать (после проезда машины).
 */
import type { Clock } from '../../core/clock';
import type { AdapterLogger, LaneDetectors } from '../types';
import { TimedBarrier, type BarrierActuator, type BarrierTimings } from './timed-barrier';

export interface CoilWriter {
  writeSingleCoil(unitId: number, address: number, value: boolean): Promise<void>;
}

export interface CoilTarget {
  unitId: number;
  coil: number;
}

export class ModbusCoilActuator implements BarrierActuator {
  constructor(
    private readonly writer: CoilWriter,
    private readonly target: CoilTarget,
  ) {}

  open(): Promise<void> {
    return this.writer.writeSingleCoil(this.target.unitId, this.target.coil, true);
  }

  close(): Promise<void> {
    return this.writer.writeSingleCoil(this.target.unitId, this.target.coil, false);
  }
}

export interface ModbusCoilBarrierOptions {
  id: string;
  writer: CoilWriter;
  target: CoilTarget;
  clock: Clock;
  log: AdapterLogger;
  timings?: Partial<BarrierTimings>;
  /** Петля и ИК-луч полосы (дискретные входы); null — датчиков нет. */
  detectors?: LaneDetectors | null;
}

export class ModbusCoilBarrier extends TimedBarrier {
  constructor(options: ModbusCoilBarrierOptions) {
    super({
      id: options.id,
      kind: 'modbus_coil',
      clock: options.clock,
      log: options.log,
      timings: options.timings,
      detectors: options.detectors ?? null,
      actuator: new ModbusCoilActuator(options.writer, options.target),
    });
  }
}
