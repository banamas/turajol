/**
 * Ключи запросов TanStack Query — общие для всех фич (docs/ARCHITECTURE.md §8).
 * RealtimeProvider инвалидирует их по событиям сервера, поэтому свои ключи не придумываем.
 */
export const qk = {
  bootstrap: ['bootstrap'] as const,
  me: ['me'] as const,
  snapshot: ['snapshot'] as const,
  driver: {
    all: ['driver'] as const,
    current: ['driver', 'current'] as const,
    history: ['driver', 'history'] as const,
    notifications: ['driver', 'notifications'] as const,
    vehicles: ['driver', 'vehicles'] as const,
  },
  slots: (date: string, materialId: string) => ['slots', date, materialId] as const,
  gateAll: ['gate'] as const,
  gate: (gateId: string) => ['gate', gateId] as const,
  scaleAll: ['scale'] as const,
  scale: (scaleId: string) => ['scale', scaleId] as const,
  report: (date: string, shiftId: string | null) => ['report', date, shiftId] as const,
  alerts: ['alerts'] as const,
  decisions: ['decisions'] as const,
  sms: ['sms'] as const,
  visit: (visitId: string) => ['visit', visitId] as const,
  integration: ['integration'] as const,
};
