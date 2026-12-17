import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { resetCalculatorMemory } from '@/screens/exam/CalculatorModal';
import { appStrings } from '@/strings';

import { testClock } from '../helpers/appServices';
import { captureHardwareBack, pressBack, tick } from './examHelpers';
import { examsRow, openExams } from './examsFlow';

/* The calculator over the exam (PROMPT 012, step 7; provisional design). */

jest.useFakeTimers();
jest.setTimeout(30_000);
captureHardwareBack();
// The calculator remembers its value per attempt id in memory; test ids repeat between tests.
beforeEach(() => resetCalculatorMemory());

const display = () => screen.getByTestId('calculator-display').props.children as string;
const key = async (...ids: string[]) => {
  for (const id of ids) await fireEvent.press(screen.getByTestId(`calc-key-${id}`));
};

async function openCalculator() {
  const clock = testClock();
  const app = await openExams({ devContent: true, clock: clock.read });
  await fireEvent.press(examsRow(1));
  await fireEvent.press(await screen.findByTestId('intro-start'));
  expect(await screen.findByTestId('exam-question')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('exam-calculator'));
  expect(screen.getByTestId('calculator')).toBeTruthy();
  return { app, clock };
}

describe('calculator (7)', () => {
  it('adds 0.1 and 0.2 to 0.3, and shows Error after ÷0 until C', async () => {
    await openCalculator();
    expect(display()).toBe('0');
    await key('0', 'dot', '1', 'plus', '0', 'dot', '2', 'equals');
    expect(display()).toBe('0.3');
    await key('divide', '0', 'equals');
    expect(display()).toBe(appStrings.calculator.error);
    await key('7');
    expect(display()).toBe(appStrings.calculator.error);
    await key('C', '6', 'times', '7', 'equals');
    expect(display()).toBe('42');
    await key('sign');
    expect(display()).toBe('-42');
    await key('back');
    expect(display()).toBe('-4');
    expect(screen.getByTestId('calc-key-divide').props.accessibilityLabel).toBe(
      appStrings.calculator.keys['÷'],
    );
  });

  it('keeps its value when closed and opened again, and the timer keeps running', async () => {
    const { clock } = await openCalculator();
    await key('1', '2', 'times', '3', 'equals');
    expect(display()).toBe('36');
    clock.set(clock.read() + 65_000);
    await tick();
    await fireEvent.press(screen.getByTestId('calculator-close'));
    expect(screen.queryByTestId('calculator')).toBeNull();
    expect(screen.getByTestId('exam-timer-text').props.children).toBe('1:48:55');
    await fireEvent.press(screen.getByTestId('exam-calculator'));
    expect(display()).toBe('36');
  });

  it('closes with Android back, leaving the exam open', async () => {
    const { app } = await openCalculator();
    expect(await pressBack()).toBe(true);
    await waitFor(() => expect(screen.queryByTestId('calculator')).toBeNull());
    expect(screen.queryByTestId('exam-leave-dialog')).toBeNull();
    expect(app.getPathname()).toMatch(/^\/exam\//);
  });
});
