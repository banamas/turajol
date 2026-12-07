/**
 * Хранение токенов по «зонам авторизации»: у каждой роли свой ключ tz.token.<роль>.
 * Вкладки водителя и диспетчера (и окна экрана для жюри) живут рядом в одном браузере
 * и не выкидывают друг друга.
 *
 * Токен сервера: base64url(JSON { sub, role, exp }).подпись. Клиент читает только срок действия,
 * чтобы не слать заведомо истёкший токен; подлинность проверяет сервер.
 */
import { ROLES, StaffUserDTO, type Role, type StaffRole } from '@tz/shared';
import { z } from 'zod';
import { onStorageKeyChange, readStorage, removeStorage, writeStorage } from '../storage';

export type Audience = Role;
export type StaffAudience = StaffRole;
export const AUDIENCES: readonly Audience[] = ROLES;

const TOKEN_PREFIX = 'tz.token.';
const USER_PREFIX = 'tz.user.';

const TokenPayload = z.object({ sub: z.string(), role: z.enum(ROLES), exp: z.number() });
export type TokenPayload = z.infer<typeof TokenPayload>;

export function isStaffAudience(audience: Audience): audience is StaffAudience {
  return audience !== 'driver';
}

function base64UrlDecode(input: string): string {
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const bytes = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const payloadCache = new Map<string, TokenPayload | null>();

export function decodeToken(token: string): TokenPayload | null {
  const cached = payloadCache.get(token);
  if (cached !== undefined) return cached;
  let payload: TokenPayload | null = null;
  const [encoded] = token.split('.');
  if (encoded) {
    try {
      const parsed = TokenPayload.safeParse(JSON.parse(base64UrlDecode(encoded)));
      payload = parsed.success ? parsed.data : null;
    } catch {
      payload = null;
    }
  }
  payloadCache.set(token, payload);
  return payload;
}

/** exp понимаем и в секундах (как в JWT), и в миллисекундах. */
export function tokenExpiresAt(payload: TokenPayload): number {
  return payload.exp < 1e12 ? payload.exp * 1000 : payload.exp;
}

/**
 * Можно ли отправлять токен. Если формат не распознан — отправляем: решает сервер
 * (а при 401 зона авторизации сама сотрёт токен).
 */
export function isUsableToken(token: string, now: number = Date.now()): boolean {
  const payload = decodeToken(token);
  return payload === null || tokenExpiresAt(payload) > now;
}

// ───────────────────────── Хранилище с подпиской ─────────────────────────

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

let stopStorageSync: (() => void) | null = null;

/** Подписка на изменения токенов — в этой вкладке и в соседних. */
export function subscribeTokens(listener: () => void): () => void {
  listeners.add(listener);
  stopStorageSync ??= onStorageKeyChange('tz.', notify);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      stopStorageSync?.();
      stopStorageSync = null;
    }
  };
}

/** Токен как есть (без проверки срока) — стабильный снимок для useSyncExternalStore. */
export function readRawToken(audience: Audience): string | null {
  return readStorage(TOKEN_PREFIX + audience);
}

export function readUsableToken(audience: Audience): string | null {
  const token = readRawToken(audience);
  return token !== null && isUsableToken(token) ? token : null;
}

export function readStaffUser(audience: Audience): StaffUserDTO | null {
  const raw = readStorage(USER_PREFIX + audience);
  if (raw === null) return null;
  try {
    const parsed = StaffUserDTO.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveToken(audience: Audience, token: string, user?: StaffUserDTO | null): void {
  writeStorage(TOKEN_PREFIX + audience, token);
  if (user) writeStorage(USER_PREFIX + audience, JSON.stringify(user));
  else removeStorage(USER_PREFIX + audience);
  notify();
}

export function clearToken(audience: Audience): void {
  removeStorage(TOKEN_PREFIX + audience);
  removeStorage(USER_PREFIX + audience);
  notify();
}
