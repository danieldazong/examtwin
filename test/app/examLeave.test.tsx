import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import { resetFiveMinuteBanner } from '@/screens/exam/fiveMinuteBanner';
import { appStrings } from '@/strings';
import { lightColors, spacing, typeScale } from '@/theme/tokens';

import { rows } from '../data/testDb';
import { testClock } from '../helpers/appServices';
import { captureHardwareBack, pressBack, tick } from './examHelpers';
import { examsRow, openExams } from './examsFlow';

/*
 * PROMPT 012.1: the close (X) button and the escape gesture (D38), leaving with an unsaved change
 * (D39), the 5-minute banner once per attempt, and the header at a small width.
 */

jest.useFakeTimers();
captureHardwareBack();
beforeEach(() => resetFiveMinuteBanner());

const e = appStrings.exam;
const EXAM_PATH = /^\/exam\/([0-9a-f-]{36})$/;
const MINUTE = 60_000;

type App = Awaited<ReturnType<typeof openExams>>;

async function startExam(app: App) {
  // A completed simulation starts again with Retake (PROMPT 013); otherwise its row opens the Intro.
  await fireEvent.press(screen.queryByTestId('exams-retake-1') ?? examsRow(1));
  await fireEvent.press(await screen.findByTestId('intro-start'));
  await waitFor(() => expect(app.getPathname()).toMatch(EXAM_PATH));
  expect(await screen.findByTestId('exam-question')).toBeTruthy();
  return EXAM_PATH.exec(app.getPathname())![1]!;
}

async function setup() {
  const clock = testClock();
  const app = await openExams({ devContent: true, clock: clock.read });
  const id = await startExam(app);
  return { app, clock, id };
}

function stored(app: App, id: string) {
  const row = rows(app.raw, 'SELECT status, session_json FROM attempts WHERE id = ?', [id])[0]!;
  const session = JSON.parse(String(row.session_json)) as {
    endsAt: number;
    answers: { selectedIndex: number | null; flagged: boolean }[];
  };
  return { status: row.status, session };
}

const block = (app: App) =>
  app.raw.run(
    `CREATE TRIGGER no_attempt_update BEFORE UPDATE ON attempts BEGIN SELECT RAISE(ABORT, 'x'); END;`,
  );
const unblock = (app: App) => app.raw.run('DROP TRIGGER no_attempt_update');

const dialogMessage = () =>
  screen.getByTestId('exam-leave-dialog-message').props.children as string;

/** The three ways to ask to leave (D38). */
const ENTRIES = {
  'the X button': async () => {
    await fireEvent.press(screen.getByTestId('exam-close'));
  },
  'Android back': async () => {
    expect(await pressBack()).toBe(true);
  },
  'the escape gesture': async () => {
    await fireEvent(screen.getByTestId('exam-escape'), 'accessibilityEscape');
  },
} as const;
const ENTRY_NAMES = Object.keys(ENTRIES) as (keyof typeof ENTRIES)[];

describe('close button and escape gesture (D38)', () => {
  it('shows an X labelled "Leave simulation" with a 44 pt target', async () => {
    await setup();
    const close = screen.getByTestId('exam-close');
    expect(close.props.accessibilityLabel).toBe(e.leaveLabel);
    expect(close.props.accessibilityRole).toBe('button');
    const style = StyleSheet.flatten(close.props.style) as { width: number; height: number };
    expect(style.width).toBeGreaterThanOrEqual(44);
    expect(style.height).toBeGreaterThanOrEqual(44);
  });

  it.each(ENTRY_NAMES)('%s opens the Leave dialog; Stay keeps the exam', async (entry) => {
    const { app, id } = await setup();
    await ENTRIES[entry]();
    expect(screen.getByTestId('exam-leave-dialog')).toBeTruthy();
    expect(screen.getByText(e.leaveTitle)).toBeTruthy();
    expect(dialogMessage()).toBe(e.leaveMessage);
    await fireEvent.press(screen.getByTestId('exam-leave-dialog-safe'));
    expect(screen.queryByTestId('exam-leave-dialog')).toBeNull();
    expect(app.getPathname()).toBe(`/exam/${id}`);
  });

  it('the X button then Leave goes to Exams, where the simulation is in progress', async () => {
    const { app, id } = await setup();
    await fireEvent.press(screen.getByTestId('exam-close'));
    await fireEvent.press(screen.getByTestId('exam-leave-dialog-action'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    await waitFor(() =>
      expect(examsRow(1).props.accessibilityLabel).toBe(
        'Simulation 1, in progress, 110 minutes left, 0 of 90 answered',
      ),
    );
    expect(stored(app, id).status).toBe('in_progress');
  });

  it('the escape gesture in the grid goes back to the question, like Android back', async () => {
    await setup();
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent(screen.getByTestId('exam-escape'), 'accessibilityEscape');
    expect(screen.getByTestId('exam-question')).toBeTruthy();
    expect(screen.queryByTestId('exam-leave-dialog')).toBeNull();
  });
});

describe('leaving with an unsaved change (D39)', () => {
  it.each(ENTRY_NAMES)(
    'from %s: says so and offers Retry, Leave anyway and Stay',
    async (entry) => {
      const { app } = await setup();
      block(app);
      await fireEvent.press(screen.getByTestId('exam-option-2'));
      expect(screen.getByTestId('exam-save-failed')).toBeTruthy();
      await ENTRIES[entry]();
      expect(dialogMessage()).toBe(e.unsavedMessage);
      expect(screen.getByTestId('exam-leave-dialog-retry').props.accessibilityLabel).toBe(e.retry);
      expect(screen.getByTestId('exam-leave-dialog-leave-anyway').props.accessibilityLabel).toBe(
        e.leaveAnyway,
      );
      expect(screen.getByTestId('exam-leave-dialog-safe').props.accessibilityLabel).toBe(e.stay);
      expect(screen.queryByTestId('exam-leave-dialog-action')).toBeNull();
      // Retry is the primary (yellow) button; Leave anyway is red.
      const bg = (id: string) =>
        (screen.getByTestId(id).props.style as { backgroundColor: string }[]).find(
          (s) => s?.backgroundColor !== undefined,
        )?.backgroundColor;
      expect(bg('exam-leave-dialog-retry')).toBe(lightColors.accent);
      const leaveAnywayStyle = (
        screen.getByTestId('exam-leave-dialog-leave-anyway').props.style as {
          borderColor?: string;
        }[]
      ).find((s) => s?.borderColor !== undefined);
      expect(leaveAnywayStyle?.borderColor).toBe(lightColors.error);
    },
  );

  it.each(ENTRY_NAMES)(
    'from %s: Retry with a failing save keeps the dialog and the message',
    async (entry) => {
      const { app, id } = await setup();
      block(app);
      await fireEvent.press(screen.getByTestId('exam-option-2'));
      await ENTRIES[entry]();
      await fireEvent.press(screen.getByTestId('exam-leave-dialog-retry'));
      expect(screen.getByTestId('exam-leave-dialog')).toBeTruthy();
      expect(dialogMessage()).toBe(e.unsavedMessage);
      expect(screen.getByTestId('exam-leave-dialog-error').props.children).toBe(e.retryFailed);
      expect(app.getPathname()).toBe(`/exam/${id}`);
      expect(stored(app, id).session.answers[0]!.selectedIndex).toBeNull();
    },
  );

  it.each(ENTRY_NAMES)(
    'from %s: Retry with a working save stores the change and leaves',
    async (entry) => {
      const { app, id } = await setup();
      block(app);
      await fireEvent.press(screen.getByTestId('exam-option-2'));
      await ENTRIES[entry]();
      unblock(app);
      await fireEvent.press(screen.getByTestId('exam-leave-dialog-retry'));
      await waitFor(() => expect(app.getPathname()).toBe('/exams'));
      expect(stored(app, id).session.answers[0]!.selectedIndex).toBe(2);
      expect(stored(app, id).status).toBe('in_progress');
    },
  );

  it.each(ENTRY_NAMES)('from %s: Leave anyway exits without storing the change', async (entry) => {
    const { app, id } = await setup();
    block(app);
    await fireEvent.press(screen.getByTestId('exam-option-2'));
    await fireEvent.press(screen.getByTestId('exam-flag'));
    await ENTRIES[entry]();
    await fireEvent.press(screen.getByTestId('exam-leave-dialog-leave-anyway'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    unblock(app);
    expect(stored(app, id).session.answers[0]).toMatchObject({
      selectedIndex: null,
      flagged: false,
    });
    // Reopening shows the stored attempt, without the dropped change and without the banner.
    await act(() => router.push(`/exam/${id}`));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    expect(screen.getByTestId('exam-option-2').props.accessibilityState.checked).toBe(false);
    expect(screen.queryByTestId('exam-save-failed')).toBeNull();
  });

  it.each(ENTRY_NAMES)('from %s: Stay keeps everything', async (entry) => {
    const { app, id } = await setup();
    block(app);
    await fireEvent.press(screen.getByTestId('exam-option-2'));
    await ENTRIES[entry]();
    await fireEvent.press(screen.getByTestId('exam-leave-dialog-safe'));
    expect(screen.queryByTestId('exam-leave-dialog')).toBeNull();
    expect(app.getPathname()).toBe(`/exam/${id}`);
    expect(screen.getByTestId('exam-option-2').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('exam-save-failed')).toBeTruthy();
    // The waiting change is still sent with the next action.
    unblock(app);
    await fireEvent.press(screen.getByTestId('exam-next'));
    expect(stored(app, id).session.answers[0]!.selectedIndex).toBe(2);
  });
});

describe('5-minute banner once per attempt (PROMPT 012.1)', () => {
  it('shows once, not again after reopening the same attempt, and again for a new attempt', async () => {
    const { app, clock, id } = await setup();
    const endsAt = stored(app, id).session.endsAt;
    clock.set(endsAt - 5 * MINUTE);
    await tick();
    expect(screen.getByTestId('exam-five-minutes')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('exam-close'));
    await fireEvent.press(screen.getByTestId('exam-leave-dialog-action'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    await act(() => router.push(`/exam/${id}`));
    expect(await screen.findByTestId('exam-question')).toBeTruthy();
    clock.set(endsAt - 4 * MINUTE);
    await tick();
    await tick();
    expect(screen.queryByTestId('exam-five-minutes')).toBeNull();

    // Submit it, then start Simulation 1 again: a new attempt gets its own banner.
    await fireEvent.press(screen.getByTestId('exam-review'));
    await fireEvent.press(screen.getByTestId('grid-submit'));
    await fireEvent.press(screen.getByTestId('exam-submit-dialog-action'));
    await waitFor(() => expect(app.getPathname()).toBe(`/results/${id}`));
    await fireEvent.press(screen.getByTestId('results-back-to-exams'));
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
    const second = await startExam(app);
    expect(second).not.toBe(id);
    expect(screen.queryByTestId('exam-five-minutes')).toBeNull();
    clock.set(stored(app, second).session.endsAt - 5 * MINUTE);
    await tick();
    expect(screen.getByTestId('exam-five-minutes')).toBeTruthy();
  });
});

describe('header at a small width (D38)', () => {
  /*
   * Jest has no layout engine, so this checks the header's rules and a width budget instead of
   * measured pixels: the X, the timer and the flag never shrink; the title takes what is left and
   * wraps. Text widths are estimated generously at 0.62 em per character.
   */
  const EM = 0.62;
  const textWidth = (chars: number, variant: keyof typeof typeScale) =>
    chars * typeScale[variant].fontSize * EM;

  it('shows the X, "Question N of 90", the timer and the flag, with room for the title', async () => {
    await setup();
    const header = screen.getByTestId('exam-header');
    const style = header.props.style as {
      gap: number;
      paddingLeft: number;
      paddingRight: number;
    };
    for (const id of ['exam-close', 'exam-question-of', 'exam-timer', 'exam-flag']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    const title = screen.getByTestId('exam-question-of');
    const titleStyle = (title.props.style as object[]).find(
      (s) => s !== null && typeof s === 'object' && 'flex' in s,
    ) as { flex: number; flexShrink: number };
    expect(titleStyle).toMatchObject({ flex: 1, flexShrink: 1 });
    // The fixed items keep their size (React Native's default flexShrink is 0).
    for (const id of ['exam-close', 'exam-timer', 'exam-flag']) {
      const flat = [screen.getByTestId(id).props.style].flat(3) as { flexShrink?: number }[];
      expect(flat.some((s) => (s?.flexShrink ?? 0) > 0)).toBe(false);
    }

    const pill = (iconAndGap: number, text: number) =>
      spacing.md * 2 + iconAndGap + text + 2; /* 1 pt border each side when highlighted */
    const timer = pill(18 + spacing.xs, textWidth('1:50:00'.length, 'monoMd'));
    const flag = pill(18 + spacing.xs, textWidth(e.flagged.length, 'labelSm'));
    const fixed = style.paddingLeft + style.paddingRight + 3 * style.gap + 44 + timer + flag;
    const widestWord = textWidth('Question'.length, 'titleMd');
    // 390 pt is the width the tests render at (test/components/renderWithTheme.tsx); 375 pt is
    // the narrowest current iPhone (SE 2nd and 3rd generation).
    for (const width of [390, 375]) {
      expect(width - fixed).toBeGreaterThanOrEqual(widestWord);
    }
  });
});
