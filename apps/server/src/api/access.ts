/**
 * Кто вызывает: токен (заголовок Authorization: Bearer … или ?token= для SSE и скачиваний)
 * → Principal → проверка уровня доступа эндпоинта (ARCHITECTURE §7).
 */
import { timingSafeEqual } from 'node:crypto';
import type { Access, StaffRole } from '@tz/shared';
import type { FastifyRequest } from 'fastify';
import { AppError } from '../core/errors';
import { SYSTEM_ACTOR, type Actor, type Principal, type Services } from '../services';

export interface AccessConfig {
  readonly demo: boolean;
  /** Ключ вебхуков оборудования; в демо не требуется. */
  readonly hardwareKey: string;
  /** Пульт модели завода (доступ 'demo') — только администратору: так в режиме показа. */
  readonly demoAdminOnly?: boolean;
}

const STAFF_ROLES: readonly StaffRole[] = ['dispatcher', 'manager', 'admin'];
const GATE_ROLES: readonly StaffRole[] = ['gate', 'dispatcher', 'admin'];
const SCALE_ROLES: readonly StaffRole[] = ['scale', 'dispatcher', 'admin'];
const HARDWARE_KEY_HEADER = 'x-hardware-key';

/** Токен из заголовка; из строки запроса — только если разрешено (EventSource и ссылки на скачивание не умеют заголовки). */
export function readBearer(request: FastifyRequest, allowQuery: boolean): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice('Bearer '.length).trim() || null;
  if (!allowQuery) return null;
  const query = request.query;
  if (typeof query === 'object' && query !== null && 'token' in query && typeof query.token === 'string') {
    return query.token || null;
  }
  return null;
}

/** Principal по токену; недействительный токен — 401 (клиент перелогинится), отсутствие — null. */
export function authenticate(services: Services, request: FastifyRequest, allowQuery: boolean): Principal | null {
  const token = readBearer(request, allowQuery);
  if (token === null) return null;
  const principal = services.auth.authenticate(token);
  if (!principal) throw new AppError('unauthorized', 'Invalid or expired token');
  return principal;
}

export function authorize(access: Access, principal: Principal | null, request: FastifyRequest, config: AccessConfig): void {
  switch (access) {
    case 'public':
      return;
    case 'demo':
      if (!config.demo) throw new AppError('demo_only', 'Available only in demo mode');
      // Пульт — экран персонала: телефон из зала (без токена или с токеном водителя) не сбросит день и не остановит часы.
      if (config.demoAdminOnly) requireRole(principal, ['admin']);
      else requireStaff(principal);
      return;
    case 'hardware':
      checkHardwareKey(request, config);
      return;
    case 'any':
      requirePrincipal(principal);
      return;
    case 'driver':
      if (requirePrincipal(principal).kind !== 'driver') throw new AppError('forbidden', 'Drivers only');
      return;
    case 'staff':
      requireRole(principal, STAFF_ROLES);
      return;
    case 'gate':
      requireRole(principal, GATE_ROLES);
      return;
    case 'scale':
      requireRole(principal, SCALE_ROLES);
      return;
  }
}

/** Исполнитель действия для журнала: водитель, сотрудник или система (оборудование, демо-пульт). */
export function actorOf(principal: Principal | null): Actor {
  if (principal === null) return SYSTEM_ACTOR;
  return principal.kind === 'driver'
    ? { kind: 'driver', driverId: principal.driverId }
    : { kind: 'staff', userId: principal.userId, role: principal.role };
}

function requirePrincipal(principal: Principal | null): Principal {
  if (principal === null) throw new AppError('unauthorized', 'Sign in required');
  return principal;
}

function requireStaff(principal: Principal | null): void {
  if (requirePrincipal(principal).kind !== 'staff') throw new AppError('forbidden', 'Staff only');
}

function requireRole(principal: Principal | null, roles: readonly StaffRole[]): void {
  const p = requirePrincipal(principal);
  if (p.kind !== 'staff' || !roles.includes(p.role)) throw new AppError('forbidden', 'Not allowed for this role');
}

/** Вне демо вебхуки оборудования принимаются только с ключом; ключ не настроен — вход закрыт. */
function checkHardwareKey(request: FastifyRequest, config: AccessConfig): void {
  if (config.demo) return;
  const key = request.headers[HARDWARE_KEY_HEADER];
  if (config.hardwareKey === '' || typeof key !== 'string' || !sameSecret(key, config.hardwareKey)) {
    throw new AppError('unauthorized', 'Hardware key required');
  }
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
