import { describe, expect, it } from '@jest/globals';

import { tokenSubject } from '@/data/backend/tokenSubject';

/* D81: the user an access token names, as a guard before the old guest is deleted. */

const part = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const USER = '11111111-1111-4111-8111-111111111111';

describe('tokenSubject', () => {
  it('reads the user id of a JSON Web Token, also with base64url characters', () => {
    expect(tokenSubject(`${part({ alg: 'HS256' })}.${part({ sub: USER, x: '>>?' })}.sig`)).toBe(
      USER,
    );
  });

  it.each([
    ['no token', ''],
    ['two parts', `${part({})}.${part({ sub: USER })}`],
    ['not JSON', 'a.bm90IGpzb24.c'],
    ['no sub', `${part({})}.${part({ role: 'authenticated' })}.sig`],
    ['a sub that is not a user id', `${part({})}.${part({ sub: 'anon' })}.sig`],
  ])('says null for %s', (_name, token) => {
    expect(tokenSubject(token)).toBeNull();
  });
});
