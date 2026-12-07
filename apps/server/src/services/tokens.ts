/**
 * Токены доступа (ARCHITECTURE §7): base64url(JSON payload).base64url(HMAC-SHA256).
 * payload = { sub, role, exp }; exp — реальное время (мс): срок не должен «пролетать»
 * при ускорении демо-часов.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ROLES } from '@tz/shared';
import { z } from 'zod';

const TokenPayload = z.object({
  sub: z.string().min(1),
  role: z.enum(ROLES),
  exp: z.number().int(),
});
export type TokenPayload = z.infer<typeof TokenPayload>;

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function issueToken(payload: TokenPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${sign(body, secret)}`;
}

/** null — подпись неверна, формат битый или срок истёк. */
export function readToken(token: string, secret: string, nowMs: number): TokenPayload | null {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
  const body = token.slice(0, dot);
  const expected = Buffer.from(sign(body, secret));
  const actual = Buffer.from(token.slice(dot + 1));
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = TokenPayload.safeParse(json);
  if (!parsed.success || parsed.data.exp <= nowMs) return null;
  return parsed.data;
}
