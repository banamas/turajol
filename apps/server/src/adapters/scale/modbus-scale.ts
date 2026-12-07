/**
 * Весовой терминал по Modbus TCP (напрямую или через шлюз RS-485 → TCP): опрос 10 Гц.
 *
 * Опрос — цепочкой setTimeout, а не setInterval: следующий запрос уходит только после ответа
 * на предыдущий, поэтому медленный шлюз не копит очередь из устаревших запросов.
 * «Не в сети» — после нескольких неудачных опросов подряд (единичный сбой на шине RS-485 —
 * норма, мигать статусом на экране весовщика из-за него не нужно).
 */
import type { Clock } from '../../core/clock';
import { describeError } from '../errors';
import type { AdapterLogger, ScaleReading, ScaleTerminal, Unsubscribe } from '../types';
import { Emitter } from '../util/emitter';
import {
  decodePlatform,
  decodeWeight,
  planRegisterBlocks,
  type PlatformRegisterLayout,
  type RegisterBlock,
  type WeightRegisterLayout,
} from './weight-registers';

export interface RegisterReader {
  readHoldingRegisters(unitId: number, address: number, quantity: number): Promise<number[]>;
  readInputRegisters(unitId: number, address: number, quantity: number): Promise<number[]>;
}

export type RegisterType = 'holding' | 'input';

export interface ModbusScaleOptions {
  id: string;
  reader: RegisterReader;
  unitId: number;
  registerType: RegisterType;
  layout: WeightRegisterLayout;
  /** Регистры тензодатчиков и ИК-лучей; null — терминал их не отдаёт (датчики платформы = null). */
  platform?: PlatformRegisterLayout | null;
  clock: Clock;
  log: AdapterLogger;
  pollMs?: number;
  offlineAfterFailures?: number;
  realNow?: () => number;
}

export class ModbusTcpScaleTerminal implements ScaleTerminal {
  readonly kind = 'modbus_tcp';
  readonly id: string;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private online = false;
  private consecutiveFailures = 0;
  private lastReading: ScaleReading | null = null;
  private readonly blocks: RegisterBlock[];
  private readonly readings: Emitter<ScaleReading>;
  private readonly onlineChanges: Emitter<boolean>;
  private readonly pollMs: number;
  private readonly offlineAfterFailures: number;
  private readonly realNow: () => number;

  constructor(private readonly options: ModbusScaleOptions) {
    this.id = options.id;
    this.blocks = planRegisterBlocks(options.layout, options.platform ?? null);
    this.pollMs = options.pollMs ?? 100;
    this.offlineAfterFailures = options.offlineAfterFailures ?? 3;
    this.realNow = options.realNow ?? Date.now;
    this.readings = new Emitter(options.log, `scale.${options.id}.reading`);
    this.onlineChanges = new Emitter(options.log, `scale.${options.id}.online`);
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

  isOnline(): boolean {
    return this.online;
  }

  latest(): ScaleReading | null {
    return this.lastReading;
  }

  onReading(listener: (reading: ScaleReading) => void): Unsubscribe {
    return this.readings.on(listener);
  }

  onOnlineChange(listener: (online: boolean) => void): Unsubscribe {
    return this.onlineChanges.on(listener);
  }

  /** Один опрос терминала; публичный для тестов. Не бросает — сбой учитывается в статусе. */
  async poll(): Promise<void> {
    try {
      const registers = await this.readBlocks();
      const registerAt = (address: number) => {
        const value = registers.get(address);
        if (value === undefined) throw new Error(`Register ${address} was not read`);
        return value;
      };
      const weight = decodeWeight(this.options.layout, registerAt);
      const platform = decodePlatform(this.options.platform ?? null, registerAt);
      this.consecutiveFailures = 0;
      this.setOnline(true);
      this.lastReading = {
        scaleId: this.id,
        kg: weight.kg,
        terminalStable: weight.terminalStable,
        at: this.options.clock.now(),
        platform,
      };
      this.readings.emit(this.lastReading);
    } catch (err) {
      this.consecutiveFailures++;
      if (this.consecutiveFailures === this.offlineAfterFailures) {
        this.options.log.warn({ scaleId: this.id, reason: describeError(err) }, 'scale terminal is not responding');
        this.setOnline(false);
      }
    }
  }

  private async readBlocks(): Promise<Map<number, number>> {
    const registers = new Map<number, number>();
    for (const block of this.blocks) {
      const values = await this.readBlock(block);
      values.forEach((value, i) => registers.set(block.start + i, value));
    }
    return registers;
  }

  private readBlock(block: RegisterBlock): Promise<number[]> {
    const { reader, unitId, registerType } = this.options;
    return registerType === 'holding'
      ? reader.readHoldingRegisters(unitId, block.start, block.count)
      : reader.readInputRegisters(unitId, block.start, block.count);
  }

  private schedule(delayMs: number): void {
    this.timer = setTimeout(() => void this.tick(), delayMs);
  }

  private async tick(): Promise<void> {
    const startedAt = this.realNow();
    await this.poll();
    if (this.running) this.schedule(Math.max(0, this.pollMs - (this.realNow() - startedAt)));
  }

  private setOnline(online: boolean): void {
    if (this.online === online) return;
    this.online = online;
    if (online) this.options.log.info({ scaleId: this.id }, 'scale terminal online');
    this.onlineChanges.emit(online);
  }
}
