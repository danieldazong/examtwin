import { describe, expect, it, jest } from '@jest/globals';

import {
  ERROR_DISPLAY,
  formatNumber,
  INITIAL_CALCULATOR,
  pressKey,
  pressKeys,
  type CalculatorKey,
} from '@/engine';

/** Types a key sequence written like "12+3=", with b = backspace, s = ±, c = C. */
function type(sequence: string): string {
  const keys = [...sequence].map((char): CalculatorKey => {
    if (char === 'b') return 'back';
    if (char === 's') return 'sign';
    if (char === 'c') return 'C';
    if (char === '*') return '×';
    if (char === '/') return '÷';
    return char as CalculatorKey;
  });
  return pressKeys(keys).display;
}

describe('calculator: the four operations', () => {
  it.each([
    ['12+30=', '42'],
    ['50-8=', '42'],
    ['6*7=', '42'],
    ['84/2=', '42'],
    ['5-8=', '-3'],
    ['7/2=', '3.5'],
    ['1/3=', '0.333333333333'],
    ['2/3=', '0.666666666667'],
  ])('%s gives %s', (sequence, expected) => {
    expect(type(sequence)).toBe(expected);
  });
});

describe('calculator: chained operations and repeat', () => {
  it.each([
    ['2+3*4=', '20'], // left to right, as a basic calculator
    ['10-2-3=', '5'],
    ['2*3+4/2=', '5'],
    ['5+2==', '9'], // "=" again repeats the last operation
    ['5+==', '15'], // "5 + =" uses 5 as the operand, then repeats
    ['2+3=4+1=', '5'], // a digit after "=" starts a new calculation
    ['2+3=+4=', '9'], // an operator after "=" continues from the result
    ['2+-*3=', '6'], // the last operator pressed wins
  ])('%s gives %s', (sequence, expected) => {
    expect(type(sequence)).toBe(expected);
  });

  it('shows the running result when an operator is pressed', () => {
    expect(type('2+3*')).toBe('5');
    expect(type('2+3*4')).toBe('4');
  });
});

describe('calculator: decimals and floating-point display', () => {
  it.each([
    ['0.1+0.2=', '0.3'],
    ['.5+.25=', '0.75'],
    ['1.1*3=', '3.3'],
    ['0.3-0.1=', '0.2'],
    ['1.005*1000=', '1005'],
    ['2.50', '2.50'], // typed text is kept as typed
    ['1..5', '1.5'], // a second point is ignored
    ['007', '7'], // leading zeros are dropped
  ])('%s shows %s', (sequence, expected) => {
    expect(type(sequence)).toBe(expected);
  });
});

describe('calculator: the 12-digit limit', () => {
  it('stops accepting digits after 12 significant digits', () => {
    expect(type('1234567890123456')).toBe('123456789012');
    expect(type('0.0000123456789012345')).toBe('0.0000123456789012');
  });

  it('rounds results to 12 significant digits', () => {
    expect(type('123456789012*1=')).toBe('123456789012');
    expect(type('999999999999+1=')).toBe('1e12');
    expect(type('123456789012*1000=')).toBe('1.23456789012e14');
    expect(formatNumber(2 / 3)).toBe('0.666666666667');
    expect(formatNumber(1e-7)).toBe('0.0000001');
    expect(formatNumber(1.5e-10)).toBe('1.5e-10');
  });

  it('never shows more than 12 significant digits', () => {
    for (const value of [Math.PI, 1 / 7, 123456.7890123456, -98765.43210987654, 1e15 / 7]) {
      const digits = formatNumber(value)
        .replace(/e.*$/, '')
        .replace(/[-.]/g, '')
        .replace(/^0+/, '');
      expect(digits.length).toBeLessThanOrEqual(12);
    }
  });
});

describe('calculator: division by zero and errors', () => {
  it('shows Error and ignores every key except C', () => {
    expect(type('5/0=')).toBe(ERROR_DISPLAY);
    for (const key of ['1', '+', '=', 'b', 's', '.'] as const) {
      expect(type(`5/0=${key}`)).toBe(ERROR_DISPLAY);
    }
    expect(type('5/0=c')).toBe('0');
    expect(type('5/0=c2+2=')).toBe('4');
  });

  it('shows Error for division by zero in a chain', () => {
    expect(type('8/0+')).toBe(ERROR_DISPLAY);
  });

  it('shows Error for a result too large to show', () => {
    const big = pressKeys(['9', '9', '9', '9', '9', '9', '9', '9', '9', '9', '9', '9']);
    let state = big;
    for (let i = 0; i < 10; i += 1)
      state = pressKeys(
        ['×', '9', '9', '9', '9', '9', '9', '9', '9', '9', '9', '9', '9', '='],
        state,
      );
    expect(state.display).toBe(ERROR_DISPLAY);
  });
});

describe('calculator: C, backspace and ±', () => {
  it('C clears everything', () => {
    expect(pressKeys(['1', '+', '2', 'C'])).toEqual(INITIAL_CALCULATOR);
  });

  it('backspace removes the last typed character', () => {
    expect(type('123b')).toBe('12');
    expect(type('1.5b')).toBe('1.');
    expect(type('7b')).toBe('0');
    expect(type('7sb')).toBe('0'); // "-7" then backspace
    expect(type('0b')).toBe('0');
  });

  it('backspace does not change a result', () => {
    expect(type('12+3=b')).toBe('15');
  });

  it('± flips the sign of the number', () => {
    expect(type('5s')).toBe('-5');
    expect(type('5ss')).toBe('5');
    expect(type('0s')).toBe('0'); // no "-0"
    expect(type('5s+3=')).toBe('-2');
    expect(type('2+3=s')).toBe('-5');
    expect(type('2+3=s*2=')).toBe('-10');
    expect(type('0.s5')).toBe('-0.5');
  });
});

describe('calculator source', () => {
  it('never evaluates text as code (no eval, new Function or string timers)', () => {
    const fs = jest.requireActual<{ readFileSync(path: string, encoding: 'utf8'): string }>(
      'node:fs',
    );
    const source = fs.readFileSync('src/engine/calculator.ts', 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/\beval\s*\(/);
    expect(code).not.toMatch(/\bnew\s+Function\b/);
    expect(code).not.toMatch(/\bFunction\s*\(/);
    expect(code).not.toMatch(/\bset(Timeout|Interval)\s*\(\s*['"`]/);
    expect(code).not.toMatch(/\bimport\s*\(/);
  });

  it('is pure: the same key on the same state gives an equal, new state', () => {
    const state = Object.freeze(pressKeys(['1', '+', '2']));
    expect(pressKey(state, '=')).toEqual(pressKey(state, '='));
    expect(state.display).toBe('2');
  });
});
