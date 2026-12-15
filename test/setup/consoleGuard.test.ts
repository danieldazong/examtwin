import { describe, expect, it } from '@jest/globals';

import { allowConsole, consoleCalls, unexpectedConsoleCalls } from './consoleGuard';

/*
 * The guard fails a test from its afterEach hook when unexpectedConsoleCalls() is not empty.
 * These tests check what it counts as unexpected; each one ends with nothing unexpected so it can
 * pass. The failing path itself was demonstrated with a deliberately failing test (PROMPT 009.1
 * report, section 4).
 */
describe('console guard', () => {
  it('records a console.warn or console.error that no test allowed', () => {
    console.warn('unplanned warning');
    console.error('unplanned error', { code: 7 });
    expect(unexpectedConsoleCalls()).toEqual([
      'console.warn: unplanned warning',
      'console.error: unplanned error {"code":7}',
    ]);
    allowConsole('warn', /^unplanned warning$/);
    allowConsole('error', /^unplanned error/);
    expect(unexpectedConsoleCalls()).toEqual([]);
  });

  it('lets a test allow an expected message explicitly, and still records it', () => {
    allowConsole('warn', /fonts failed/);
    console.warn('[fonts] bundled fonts failed to load; using system fonts');
    expect(unexpectedConsoleCalls()).toEqual([]);
    expect(consoleCalls('warn')).toEqual([
      '[fonts] bundled fonts failed to load; using system fonts',
    ]);
  });

  it('allows only the level and pattern given', () => {
    allowConsole('warn', /expected/);
    console.error('expected');
    console.warn('something else');
    expect(unexpectedConsoleCalls()).toEqual([
      'console.error: expected',
      'console.warn: something else',
    ]);
    allowConsole('error', /expected/);
    allowConsole('warn', /something else/);
  });

  it('starts every test with no allowances and no recorded calls (1 of 2)', () => {
    allowConsole('warn', /carried over/);
    console.warn('carried over');
    expect(consoleCalls('warn')).toHaveLength(1);
  });

  it('starts every test with no allowances and no recorded calls (2 of 2)', () => {
    expect(consoleCalls('warn')).toEqual([]);
    console.warn('carried over');
    expect(unexpectedConsoleCalls()).toEqual(['console.warn: carried over']);
    allowConsole('warn', /carried over/);
  });
});
