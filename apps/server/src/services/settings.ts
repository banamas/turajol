/**
 * Настройки завода: чтение с кешем в памяти (их читают на каждом шаге планировщика),
 * изменение с проверкой и оповещением клиентов.
 */
import type { SettingsDTO } from '@tz/shared';
import { parseHm } from '@tz/shared';
import { AppError } from '../core/errors';
import { getSettings, saveSettings } from '../db/settings';
import { demoShortcuts, staffPinRequired, type ServiceContext } from './context';

export class SettingsService {
  private cached: SettingsDTO | null = null;

  constructor(private readonly ctx: ServiceContext) {
    ctx.bus.on('demo.reset', () => this.invalidate());
  }

  get(): SettingsDTO {
    if (this.cached === null) {
      // Признак демо-режима задаёт конфигурация сервера, а не сохранённые настройки. В режиме показа он\n      // выключен: интерфейс прячет демо-элементы, хотя модель завода работает.
      this.cached = { ...getSettings(this.ctx.db), ...this.serverFlags() };
    }
    return this.cached;
  }

  patch(patch: Partial<SettingsDTO>): SettingsDTO {
    const { demoMode: _ignored, staffPinRequired: _ignoredPin, ...rest } = patch;
    validateSemantics({ ...this.get(), ...rest });
    const saved = this.ctx.uow.run(() => saveSettings(this.ctx.db, rest));
    this.invalidate();
    const now = this.ctx.clock.now();
    this.ctx.uow.afterCommit(() => {
      this.ctx.bus.emit('settings.changed', {});
      this.ctx.bus.publish('settings', { changedAt: now });
    });
    return { ...saved, ...this.serverFlags() };
  }

  /** Признаки из конфигурации сервера, а не из сохранённых настроек. */
  private serverFlags(): Pick<SettingsDTO, 'demoMode' | 'staffPinRequired'> {
    return { demoMode: demoShortcuts(this.ctx), staffPinRequired: staffPinRequired(this.ctx) };
  }

  invalidate(): void {
    this.cached = null;
  }
}

/** Проверки, которых нет в zod-схеме: формат времени, кратность окна, разумные пределы. */
function validateSemantics(s: SettingsDTO): void {
  const issues: string[] = [];
  const hm = (name: string, value: string) => {
    try {
      const minutes = parseHm(value);
      if (minutes >= 24 * 60) issues.push(`${name}: время больше 24:00`);
    } catch {
      issues.push(`${name}: ожидается ЧЧ:ММ`);
    }
  };
  hm('workdayStart', s.workdayStart);
  hm('workdayEnd', s.workdayEnd);
  for (const shift of s.shifts) {
    hm(`shifts.${shift.id}.start`, shift.start);
    hm(`shifts.${shift.id}.end`, shift.end);
  }
  if (s.slotMinutes < 10 || s.slotMinutes > 240 || (24 * 60) % s.slotMinutes !== 0) {
    issues.push('slotMinutes: от 10 до 240 и делит сутки нацело');
  }
  if (s.weighbridgeCount < 1) issues.push('weighbridgeCount: хотя бы одна весовая');
  if (s.weighMinutes <= 0) issues.push('weighMinutes: больше нуля');
  if (s.slotCapacity < 0) issues.push('slotCapacity: не меньше нуля');
  if (s.walkInReservePct < 0 || s.walkInReservePct > 0.9) issues.push('walkInReservePct: от 0 до 0.9');
  if (s.pLateThreshold <= 0 || s.pLateThreshold >= 1) issues.push('pLateThreshold: строго между 0 и 1');
  if (s.maxAutoMoves < 0) issues.push('maxAutoMoves: не меньше нуля');
  for (const [name, value] of [
    ['earlyToleranceMin', s.earlyToleranceMin],
    ['graceMin', s.graceMin],
    ['callAheadMin', s.callAheadMin],
    ['callExpiryMin', s.callExpiryMin],
  ] as const) {
    if (value < 0 || value > 240) issues.push(`${name}: от 0 до 240 минут`);
  }
  if (issues.length > 0) throw new AppError('validation', 'Invalid settings', issues);
}
