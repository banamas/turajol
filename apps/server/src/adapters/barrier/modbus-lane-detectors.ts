/**
 * Петля и ИК-луч полосы КПП через дискретные входы модуля Modbus TCP (тот же модуль реле, что
 * управляет шлагбаумом, или отдельный модуль входов). Опрос 10 Гц цепочкой setTimeout: следующий
 * запрос — только после ответа. ИК-луч — датчик безопасности, поэтому опрос частый.
 *
 * Многие фотоэлементы подключаются нормально замкнутым контактом (вход замкнут, пока луч цел),
 * поэтому у каждого входа есть инверсия. «Нет связи» — после трёх неудачных опросов подряд.
 */
import { describeError } from '../errors';
import type { AdapterLogger, LaneDetectorState, LaneDetectors, Unsubscribe } from '../types';
import { Emitter } from '../util/emitter';

export interface DiscreteInputReader {
  readDiscreteInputs(unitId: number, address: number, quantity: number): Promise<boolean[]>;
}

export interface LaneInput {
  /** Адрес дискретного входа (с нуля). */
  address: number;
  /** true — активный уровень «вход разомкнут» (нормально замкнутый контакт). */
  invert: boolean;
}

export interface LaneInputsLayout {
  unitId: number;
  /** null — петли нет: считается свободной. */
  loop: LaneInput | null;
  /** null — ИК-луча нет: считается свободным. */
  irBeam: LaneInput | null;
}

export interface ModbusLaneDetectorsOptions {
  reader: DiscreteInputReader;
  layout: LaneInputsLayout;
  log: AdapterLogger;
  pollMs?: number;
  offlineAfterFailures?: number;
}

export class ModbusLaneDetectors implements LaneDetectors {
  readonly hasIrBeam: boolean;
  private state: LaneDetectorState | null = null;
  private failures = 0;
  private running = false;
  private timer: NodeJS.Timeout | null = null;
  private readonly changes: Emitter<LaneDetectorState | null>;
  private readonly pollMs: number;
  private readonly offlineAfterFailures: number;
  private readonly range: { start: number; count: number };

  constructor(private readonly options: ModbusLaneDetectorsOptions) {
    const inputs = [options.layout.loop, options.layout.irBeam].filter((i): i is LaneInput => i !== null);
    if (inputs.length === 0) throw new Error('Lane detectors need at least one input (loop or IR beam)');
    const addresses = inputs.map((i) => i.address);
    const start = Math.min(...addresses);
    this.range = { start, count: Math.max(...addresses) - start + 1 };
    this.pollMs = options.pollMs ?? 100;
    this.offlineAfterFailures = options.offlineAfterFailures ?? 3;
    this.changes = new Emitter(options.log, 'lane.detectors');
    this.hasIrBeam = options.layout.irBeam !== null;
  }

  read(): LaneDetectorState | null {
    return this.state;
  }

  onChange(listener: (state: LaneDetectorState | null) => void): Unsubscribe {
    return this.changes.on(listener);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.schedule(0);
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Один опрос; публичный для тестов. Не бросает — сбой учитывается в статусе связи. */
  async poll(): Promise<void> {
    const { reader, layout, log } = this.options;
    try {
      const bits = await reader.readDiscreteInputs(layout.unitId, this.range.start, this.range.count);
      this.failures = 0;
      this.set({ loopOccupied: this.level(bits, layout.loop), irBeamBlocked: this.level(bits, layout.irBeam) });
    } catch (err) {
      this.failures += 1;
      if (this.failures === this.offlineAfterFailures) {
        log.warn({ reason: describeError(err) }, 'lane detectors are not responding');
        this.set(null);
      }
    }
  }

  private level(bits: readonly boolean[], input: LaneInput | null): boolean {
    if (input === null) return false;
    const raw = bits[input.address - this.range.start] ?? false;
    return input.invert ? !raw : raw;
  }

  private set(next: LaneDetectorState | null): void {
    const prev = this.state;
    const same =
      prev === next ||
      (prev !== null &&
        next !== null &&
        prev.loopOccupied === next.loopOccupied &&
        prev.irBeamBlocked === next.irBeamBlocked);
    this.state = next;
    if (!same) this.changes.emit(next);
  }

  private schedule(delayMs: number): void {
    this.timer = setTimeout(() => void this.tick(), delayMs);
  }

  private async tick(): Promise<void> {
    await this.poll();
    if (this.running) this.schedule(this.pollMs);
  }
}
