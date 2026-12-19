import { describe, expect, it, jest } from '@jest/globals';

import { log, redact } from '../log';
import { maskEmail } from '../maskEmail';

describe('redact', () => {
  it.each([
    ['an email address', 'sign-in failed for dana.k+exam@mail.example.com today', 'dana'],
    ['an access token', 'token eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl expired', 'eyJ'],
    ['a token that was cut short', 'got eyJhbGciOiJIUzI1', 'eyJ'],
    ['a secret key', 'key sb_secret_abc123', 'abc123'],
    ['a publishable key', 'key sb_publishable_abc123', 'abc123'],
    ['a bearer header', 'Authorization: Bearer abc.def-123', 'abc.def'],
    ['a refresh token in JSON', '{"refresh_token":"v1Mabc-9"}', 'v1Mabc'],
    ['a refresh token in a query', 'grant?refresh_token=v1Mabc-9&x=1', 'v1Mabc'],
    ['a password', 'password: hunter2', 'hunter2'],
    ['an encryption key', `key ${'0a1b'.repeat(16)}`, '0a1b0a1b'],
    ['a one-time code', 'code 483920 was refused', '483920'],
  ])('hides %s', (_label, text, secret) => {
    expect(redact(text)).not.toContain(secret);
    expect(redact(text)).toContain('[hidden]');
  });

  it('hides every secret in one message', () => {
    const text = redact('a@b.co and c@d.co used 111111 and 222222');
    expect(text).toBe('[hidden] and [hidden] used [hidden] and [hidden]');
  });

  it('leaves ordinary messages alone', () => {
    const text = '[startup] database: SqliteError: no such table attempts (code 1, 2026-12-19)';
    expect(redact(text)).toBe(text);
  });
});

describe('log.warn', () => {
  it('writes only the redacted message', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    log.warn('failed for dana@example.com with eyJabc.def.ghi');
    expect(warn.mock.calls).toEqual([['failed for [hidden] with [hidden]']]);
    warn.mockRestore();
  });
});

describe('maskEmail', () => {
  it.each([
    ['dana@gmail.com', 'd***@gmail.com'],
    ['d@gmail.com', 'd***@gmail.com'],
    ['😀smile@mail.com', '😀***@mail.com'],
    ['"odd@name"@mail.com', '"***@mail.com'],
    ['@mail.com', '***'],
    ['not an address', '***'],
    ['', '***'],
  ])('masks %s as %s', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});
