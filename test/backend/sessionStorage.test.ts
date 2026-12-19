import { describe, expect, it } from '@jest/globals';

import { SESSION_KEY_NAME } from '@/data/backend/sessionStorage';

import { memoryPhone } from './memoryStores';

const NAME = 'session';
const SESSION = JSON.stringify({
  access_token: 'top-secret-access',
  refresh_token: 'top-secret-refresh',
  user: { email: 'dana@example.com', name: 'Zoë 😀' },
});

describe('encrypted session storage', () => {
  it('gives back exactly what was stored, also after the app was closed', async () => {
    const phone = memoryPhone();
    await phone.open().setItem(NAME, SESSION);
    expect(await phone.open().getItem(NAME)).toBe(SESSION);
  });

  it('stores nothing in plain text, and only the key in secure storage', async () => {
    const phone = memoryPhone();
    await phone.open().setItem(NAME, SESSION);
    const stored = [...phone.plain.values.values(), ...phone.secure.values.values()].join(' ');
    for (const secret of ['top-secret', 'access_token', 'dana', 'example.com']) {
      expect(stored).not.toContain(secret);
      // Nor as plain hexadecimal.
      const hex = [...secret].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
      expect(stored).not.toContain(hex);
    }
    expect([...phone.secure.values.keys()]).toEqual([SESSION_KEY_NAME]);
    const key = phone.secure.values.get(SESSION_KEY_NAME) ?? '';
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect([...phone.plain.values.values()].join(' ')).not.toContain(key);
  });

  it('keeps one key but encrypts every write differently', async () => {
    const phone = memoryPhone();
    const storage = phone.open();
    await storage.setItem(NAME, SESSION);
    const first = phone.plain.values.get(NAME);
    const key = phone.secure.values.get(SESSION_KEY_NAME);
    await storage.setItem(NAME, SESSION);
    const second = phone.plain.values.get(NAME);
    expect(second).not.toBe(first);
    // A different IV, not just different data (CTR must never reuse one).
    expect(second?.split(':')[1]).not.toBe(first?.split(':')[1]);
    expect(phone.secure.values.get(SESSION_KEY_NAME)).toBe(key);
  });

  it('makes one key when two first writes happen at once', async () => {
    const phone = memoryPhone();
    const storage = phone.open();
    await Promise.all([storage.setItem('a', '{"n":1}'), storage.setItem('b', '{"n":2}')]);
    expect(await storage.getItem('a')).toBe('{"n":1}');
    expect(await storage.getItem('b')).toBe('{"n":2}');
  });

  it('returns null when nothing is stored, and removes on request', async () => {
    const phone = memoryPhone();
    const storage = phone.open();
    expect(await storage.getItem(NAME)).toBeNull();
    await storage.setItem(NAME, SESSION);
    await storage.removeItem(NAME);
    expect(await storage.getItem(NAME)).toBeNull();
    expect(phone.plain.values.size).toBe(0);
  });

  it.each([
    ['plain JSON from somewhere else', SESSION],
    ['an unknown format', 'v9:00:00'],
    ['damaged data', `v1:${'0'.repeat(32)}:abcdef`],
    ['an odd number of digits', `v1:${'0'.repeat(32)}:abc`],
  ])('treats %s as no session and removes it', async (_label, text) => {
    const phone = memoryPhone();
    const storage = phone.open();
    await storage.prepare();
    phone.plain.values.set(NAME, text);
    expect(await storage.getItem(NAME)).toBeNull();
    expect(phone.plain.values.has(NAME)).toBe(false);
  });

  it('treats a session whose key is gone (restored on another phone) as no session', async () => {
    const phone = memoryPhone();
    await phone.open().setItem(NAME, SESSION);
    phone.secure.values.clear();
    expect(await phone.open().getItem(NAME)).toBeNull();
    await phone.open().setItem(NAME, SESSION);
    expect(await phone.open().getItem(NAME)).toBe(SESSION);
  });

  it('rejects, and keeps the session, while secure storage cannot be read', async () => {
    const phone = memoryPhone();
    await phone.open().setItem(NAME, SESSION);
    phone.secure.setFailing(true);
    await expect(phone.open().getItem(NAME)).rejects.toThrow('storage is not available');
    await expect(phone.open().prepare()).rejects.toThrow('storage is not available');
    phone.secure.setFailing(false);
    expect(await phone.open().getItem(NAME)).toBe(SESSION);
  });
});
