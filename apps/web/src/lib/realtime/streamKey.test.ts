import { describe, expect, it } from 'vitest';
import { fingerprint, STAFF_STREAM_KEY, streamKeyFor } from './streamKey';

function tokenFor(payload: object): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.signature`;
}

describe('streamKeyFor', () => {
  it('все роли персонала делят один поток', () => {
    const keys = (['dispatcher', 'gate', 'scale', 'manager', 'admin'] as const).map((role) =>
      streamKeyFor(role, tokenFor({ sub: `u_${role}`, role, exp: Date.now() + 60_000 })),
    );
    expect(new Set(keys)).toEqual(new Set([STAFF_STREAM_KEY]));
  });

  it('у водителя поток свой — по id из токена', () => {
    const token = tokenFor({ sub: 'drv_1', role: 'driver', exp: Date.now() + 60_000 });
    expect(streamKeyFor('driver', token)).toBe('driver:drv_1');
  });

  it('нераспознанный токен водителя — по отпечатку, сам токен в ключ не попадает', () => {
    const key = streamKeyFor('driver', 'opaque-token');
    expect(key).toBe(`driver:${fingerprint('opaque-token')}`);
    expect(key).not.toContain('opaque-token');
    expect(fingerprint('opaque-token')).not.toBe(fingerprint('opaque-token2'));
  });
});
