/**
 * Ключ общего потока событий: участники с одинаковым ключом делят одно соединение SSE.
 * Весь персонал получает от сервера одинаковые события (всё, кроме уведомлений водителей),
 * поэтому поток персонала один на все роли; у каждого водителя — свой.
 */
import { decodeToken, isStaffAudience, type Audience } from '../auth/tokens';

export const STAFF_STREAM_KEY = 'staff';

export function streamKeyFor(audience: Audience, token: string): string {
  if (isStaffAudience(audience)) return STAFF_STREAM_KEY;
  return `driver:${decodeToken(token)?.sub ?? fingerprint(token)}`;
}

/** FNV-1a: короткий стабильный отпечаток, чтобы не класть сам токен в имя канала и замка. */
export function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
