import { describe, expect, it } from '@jest/globals';

import { bundledBackendConfig, looksLikeServerKey, readBackendConfig } from '@/data/backend/config';

const url = 'https://project.test';
const publishableKey = 'sb_publishable_example';

/** An unsigned token with this payload, like the older Supabase keys. */
const jwt = (payload: object) => {
  const part = (value: object) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${part({ alg: 'HS256' })}.${part(payload)}.signature`;
};

describe('readBackendConfig', () => {
  it('turns the backend on with an https URL and a publishable key', () => {
    expect(readBackendConfig({ url: ` ${url} `, publishableKey })).toEqual({
      kind: 'on',
      url,
      publishableKey,
    });
  });

  it.each([
    ['both missing', undefined, undefined],
    ['the URL missing', undefined, publishableKey],
    ['the URL empty', '  ', publishableKey],
    ['the key missing', url, undefined],
    ['the key empty', url, ''],
  ])('is off with %s', (_label, givenUrl, givenKey) => {
    expect(readBackendConfig({ url: givenUrl, publishableKey: givenKey })).toEqual({
      kind: 'off',
      reason: 'not_configured',
    });
  });

  it.each(['http://project.test', 'project.test', 'ftp://project.test', 'javascript:alert(1)'])(
    'refuses the address %s',
    (bad) => {
      expect(readBackendConfig({ url: bad, publishableKey })).toEqual({
        kind: 'off',
        reason: 'invalid_url',
      });
    },
  );

  it.each([
    ['a secret key', 'sb_secret_example'],
    ['a secret key in capitals', 'SB_SECRET_EXAMPLE'],
    ['a personal access token', 'sbp_example'],
    ['an unknown Supabase key type', 'sb_other_example'],
    ['an older service_role key', jwt({ role: 'service_role' })],
    ['an older key with another role', jwt({ role: 'supabase_admin' })],
    ['an older key with no role', jwt({})],
    ['a token that cannot be read', 'eyJnot-a-token'],
  ])('refuses %s, and never repeats it', (_label, key) => {
    expect(looksLikeServerKey(key)).toBe(true);
    const config = readBackendConfig({ url, publishableKey: key });
    expect(config).toEqual({ kind: 'off', reason: 'server_key' });
    expect(JSON.stringify(config)).not.toContain(key);
  });

  it('reports a server key even when the URL is missing', () => {
    expect(readBackendConfig({ url: '', publishableKey: 'sb_secret_example' })).toEqual({
      kind: 'off',
      reason: 'server_key',
    });
  });

  it('accepts an older anon key', () => {
    const key = jwt({ role: 'anon' });
    expect(looksLikeServerKey(key)).toBe(false);
    expect(readBackendConfig({ url, publishableKey: key }).kind).toBe('on');
  });

  it('is off in tests, whatever the .env file of this PC says', () => {
    expect(bundledBackendConfig()).toEqual({ kind: 'off', reason: 'not_configured' });
  });
});
