/*
 * The exam's four-function calculator (PROMPT 012, provisional design). Pure: a state and a key give
 * a new state. Numbers are parsed with Number() and computed with the four operators; no text is
 * ever evaluated as code. Results are rounded to 12 significant digits, which also removes binary
 * floating-point noise (0.1 + 0.2 shows 0.3).
 */

export const MAX_SIGNIFICANT_DIGITS = 12;
export const ERROR_DISPLAY = 'Error';

export type CalculatorOperator = '+' | '-' | '×' | '÷';
export type CalculatorKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '.'
  | CalculatorOperator
  | '='
  | 'C'
  | 'back'
  | 'sign';

export interface CalculatorState {
  /** What the display shows: the number being typed, a result, or "Error". */
  readonly display: string;
  /** The left operand waiting for the operator, or null. */
  readonly accumulator: number | null;
  readonly operator: CalculatorOperator | null;
  /** True right after an operator or "=": the next digit starts a new number. */
  readonly fresh: boolean;
  /** Repeating "=" applies the last operation again (5 + 2 = = gives 9). */
  readonly repeat: { readonly operator: CalculatorOperator; readonly operand: number } | null;
  /** After division by zero or overflow, until C is pressed. */
  readonly error: boolean;
}

export const INITIAL_CALCULATOR: CalculatorState = {
  display: '0',
  accumulator: null,
  operator: null,
  fresh: false,
  repeat: null,
  error: false,
};

const OPERATORS: readonly string[] = ['+', '-', '×', '÷'];

function isOperator(key: CalculatorKey): key is CalculatorOperator {
  return OPERATORS.includes(key);
}

function isDigit(key: CalculatorKey): boolean {
  return key.length === 1 && key >= '0' && key <= '9';
}

/** Significant digits typed so far (leading zeros, sign and point do not count). */
function significantDigits(display: string): number {
  return display.replace(/[-.]/g, '').replace(/^0+/, '').length;
}

/** A number as the display shows it: at most 12 significant digits, no "-0". */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return ERROR_DISPLAY;
  const rounded = Number(value.toPrecision(MAX_SIGNIFICANT_DIGITS));
  if (rounded === 0) return '0';
  const magnitude = Math.abs(rounded);
  if (magnitude >= 1e12 || magnitude < 1e-9) {
    // Too long to show in full: scientific notation, still at most 12 significant digits.
    return rounded.toExponential().replace('e+', 'e');
  }
  // toPrecision then Number removes trailing zeros; toFixed avoids exponent forms below 1e-6.
  const text = String(rounded);
  return text.includes('e') ? rounded.toFixed(20).replace(/\.?0+$/, '') : text;
}

/** The value on the display (always a number the calculator produced or the user typed). */
function displayValue(display: string): number {
  return Number(display);
}

function compute(left: number, operator: CalculatorOperator, right: number): number | null {
  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '×':
      return left * right;
    case '÷':
      return right === 0 ? null : left / right;
  }
}

function errorState(): CalculatorState {
  return { ...INITIAL_CALCULATOR, display: ERROR_DISPLAY, error: true };
}

/** The display after a result: Error for division by zero or a result too large to show. */
function result(value: number | null, rest: Partial<CalculatorState>): CalculatorState {
  if (value === null || !Number.isFinite(value) || Math.abs(value) >= 1e100) return errorState();
  return { ...INITIAL_CALCULATOR, ...rest, display: formatNumber(value), fresh: true };
}

function typeDigit(state: CalculatorState, key: CalculatorKey): CalculatorState {
  if (state.fresh) {
    return { ...state, display: key === '.' ? '0.' : key, fresh: false, repeat: null };
  }
  const { display } = state;
  if (key === '.') return display.includes('.') ? state : { ...state, display: `${display}.` };
  if (significantDigits(display) >= MAX_SIGNIFICANT_DIGITS) return state;
  if (display === '0') return { ...state, display: key };
  if (display === '-0') return { ...state, display: `-${key}` };
  return { ...state, display: `${display}${key}` };
}

function pressOperator(state: CalculatorState, operator: CalculatorOperator): CalculatorState {
  if (state.operator !== null && state.accumulator !== null && !state.fresh) {
    // Chained: 2 + 3 × gives 5, then waits for the next number.
    const value = compute(state.accumulator, state.operator, displayValue(state.display));
    const next = result(value, {});
    if (next.error) return next;
    return { ...next, accumulator: displayValue(next.display), operator };
  }
  return {
    ...state,
    accumulator: displayValue(state.display),
    operator,
    fresh: true,
    repeat: null,
  };
}

function pressEquals(state: CalculatorState): CalculatorState {
  if (state.operator !== null && state.accumulator !== null) {
    const operand = displayValue(state.display);
    const value = compute(state.accumulator, state.operator, operand);
    return result(value, { repeat: { operator: state.operator, operand } });
  }
  if (state.repeat !== null) {
    const value = compute(displayValue(state.display), state.repeat.operator, state.repeat.operand);
    return result(value, { repeat: state.repeat });
  }
  return { ...state, fresh: true };
}

function backspace(state: CalculatorState): CalculatorState {
  if (state.fresh) return state;
  const shorter = state.display.slice(0, -1);
  return { ...state, display: shorter === '' || shorter === '-' ? '0' : shorter };
}

function toggleSign(state: CalculatorState): CalculatorState {
  const { display } = state;
  if (displayValue(display) === 0 && !display.includes('.')) return state;
  const flipped = display.startsWith('-') ? display.slice(1) : `-${display}`;
  // A negated result becomes a number being typed, so it can be the next operand.
  return { ...state, display: flipped, fresh: false, repeat: null };
}

/** Applies one key. After an error only C does anything. */
export function pressKey(state: CalculatorState, key: CalculatorKey): CalculatorState {
  if (key === 'C') return INITIAL_CALCULATOR;
  if (state.error) return state;
  if (isDigit(key) || key === '.') return typeDigit(state, key);
  if (isOperator(key)) return pressOperator(state, key);
  if (key === '=') return pressEquals(state);
  if (key === 'back') return backspace(state);
  return toggleSign(state);
}

/** Applies keys in order (handy for tests and for restoring nothing more than a sequence). */
export function pressKeys(keys: readonly CalculatorKey[], from = INITIAL_CALCULATOR) {
  return keys.reduce(pressKey, from);
}
