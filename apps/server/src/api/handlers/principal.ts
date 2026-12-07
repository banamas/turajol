/** Извлечение исполнителя в обработчиках (доступ к маршруту уже проверен). */
import { AppError } from '../../core/errors';
import type { Principal } from '../../services';

export function requirePrincipal(principal: Principal | null): Principal {
  if (principal === null) throw new AppError('unauthorized', 'Sign in required');
  return principal;
}

export function driverIdOf(principal: Principal | null): string {
  const p = requirePrincipal(principal);
  if (p.kind !== 'driver') throw new AppError('forbidden', 'Drivers only');
  return p.driverId;
}
