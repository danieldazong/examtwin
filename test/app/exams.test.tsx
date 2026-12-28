import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { AccessPolicy } from '@/data/services/accessPolicy';
import { ExamsView, formatScore, rowLabel, type ExamsViewProps } from '@/screens/ExamsScreen';
import { appStrings, componentStrings } from '@/strings';

import { Themed } from '../components/renderWithTheme';
import { rows } from '../data/testDb';
import { ptceDevContent } from '../helpers/appServices';
import { examsRow, openExams } from './examsFlow';
import { renderApp } from './renderApp';

const s = appStrings.exams;
const globals = globalThis as unknown as { __DEV__: boolean };
const originalDev = globals.__DEV__;
afterEach(() => {
  globals.__DEV__ = originalDev;
});

const row = examsRow;

describe('Exams tab (S3) with development content', () => {
  it('shows one row per simulation in the config (40 for the PTCE), each with a state', async () => {
    await openExams({ devContent: true });
    await waitFor(() => expect(screen.getByTestId('exams-list')).toBeTruthy());
    expect(screen.getByTestId('exams-exam-line').props.children).toBe(
      'PTCE · 90 questions · 110 min',
    );
    for (let n = 1; n <= 40; n += 1) expect(row(n)).toBeTruthy();
    expect(screen.queryByTestId('exams-row-41')).toBeNull();
    expect(screen.queryByTestId('exams-row-0')).toBeNull();
  });

  it('shows Simulation 1 available, 2 not downloaded and 3 to 40 locked, in words', async () => {
    await openExams({ devContent: true });
    await waitFor(() => expect(row(1)).toBeTruthy());
    expect(row(1).props.accessibilityLabel).toBe('Simulation 1, available');
    expect(row(2).props.accessibilityLabel).toBe('Simulation 2, not downloaded yet');
    for (let n = 3; n <= 40; n += 1) {
      expect(row(n).props.accessibilityLabel).toBe(`Simulation ${n}, locked, premium`);
    }
    // Locked says so with an icon and text, not colour alone.
    expect(screen.getAllByText(s.premium)).toHaveLength(38);
    expect(screen.getAllByText(s.start)).toHaveLength(1);
    expect(screen.getAllByText(s.notDownloaded)).toHaveLength(1);
    // Every row is a button with at least the minimum touch target.
    for (const n of [1, 2, 3, 40]) {
      expect(row(n).props.accessibilityRole).toBe('button');
      expect(row(n)).toHaveStyle({ minHeight: 44 });
    }
  });

  it('opens the paywall placeholder from a locked row', async () => {
    const app = await openExams({ devContent: true });
    await waitFor(() => expect(row(3)).toBeTruthy());
    await fireEvent.press(row(3));
    expect(await screen.findByTestId('paywall')).toBeTruthy();
    expect(app.getPathname()).toBe('/paywall');
    expect(screen.getByText(appStrings.paywall.message)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('paywall-back'));
    expect(await screen.findByTestId('exams-list')).toBeTruthy();
  });

  it('says "Not downloaded yet" for a simulation that is not on the device, and stays put', async () => {
    const app = await openExams({ devContent: true });
    await waitFor(() => expect(row(2)).toBeTruthy());
    await fireEvent.press(row(2));
    expect(screen.getByTestId('exams-notice')).toBeTruthy();
    expect(screen.getByText(s.notDownloadedNotice(2))).toBeTruthy();
    expect(app.getPathname()).toBe('/exams');
  });

  it('shows the Go Premium card to users without full access; it opens the paywall', async () => {
    const app = await openExams({ devContent: true });
    const card = await screen.findByTestId('exams-go-premium');
    expect(card.props.accessibilityLabel).toBe(s.goPremiumLabel(40));
    expect(screen.getByText(s.goPremiumMessage(40))).toBeTruthy();
    await fireEvent.press(card);
    expect(await screen.findByTestId('paywall')).toBeTruthy();
    expect(app.getPathname()).toBe('/paywall');
  });

  it('hides the Go Premium card when the access policy opens every simulation', async () => {
    const allowAll: AccessPolicy = {
      canStartForm: () => ({ allowed: true }),
      canAccessSimulation: () => ({ allowed: true }),
    };
    await openExams({ devContent: true, accessPolicy: allowAll });
    await waitFor(() => expect(row(1)).toBeTruthy());
    expect(screen.queryByTestId('exams-go-premium')).toBeNull();
    expect(row(3).props.accessibilityLabel).toBe('Simulation 3, not downloaded yet');
  });
});

describe('Exams tab states', () => {
  it('shows the empty state when no simulation is on the device, with the developer hint', async () => {
    await openExams();
    expect(await screen.findByTestId('exams-empty')).toBeTruthy();
    expect(screen.getByText(s.emptyTitle)).toBeTruthy();
    expect(screen.getByText(`${s.emptyMessage}\n\n${s.emptyDevHint}`)).toBeTruthy();
    expect(screen.queryByTestId('exams-row-1')).toBeNull();
  });

  it('does not show the developer hint outside development builds', async () => {
    globals.__DEV__ = false;
    await openExams();
    expect(await screen.findByTestId('exams-empty')).toBeTruthy();
    expect(screen.getByText(s.emptyMessage)).toBeTruthy();
    expect(screen.queryByText(new RegExp('Settings'))).toBeNull();
  });

  it('shows the error state when the simulations cannot be read; Retry reads them again', async () => {
    const app = await openExams({ devContent: true });
    await waitFor(() => expect(row(1)).toBeTruthy());
    app.raw.run('ALTER TABLE exam_forms RENAME TO exam_forms_hidden;');
    await fireEvent.press(screen.getByTestId('tab-button-home'));
    await fireEvent.press(screen.getByTestId('tab-button-exams'));
    expect(await screen.findByTestId('exams-error')).toBeTruthy();
    expect(screen.getByText(s.errorTitle)).toBeTruthy();

    app.raw.run('ALTER TABLE exam_forms_hidden RENAME TO exam_forms;');
    await fireEvent.press(screen.getByRole('button', { name: componentStrings.retry }));
    await waitFor(() => expect(row(1)).toBeTruthy());
    expect(screen.queryByTestId('exams-error')).toBeNull();
  });
});

describe('ExamsView', () => {
  const noop = jest.fn();
  const base: Omit<ExamsViewProps, 'state'> = {
    now: 0,
    countdown: null,
    notice: null,
    showDevHint: false,
    onRetry: noop,
    onPressRow: noop,
    onReview: noop,
    onRetake: noop,
    onGoPremium: noop,
  };

  it('shows the loading state with an accessible label', async () => {
    await render(
      <Themed>
        <ExamsView {...base} state={{ kind: 'loading' }} />
      </Themed>,
    );
    const loading = screen.getByTestId('exams-loading');
    expect(loading.props.accessibilityLabel).toBe(s.loading);
    expect(loading.props.accessibilityState).toEqual({ busy: true });
  });

  it('shows the countdown pill when there is one', async () => {
    await render(
      <Themed>
        <ExamsView {...base} countdown="23 days to your exam" state={{ kind: 'loading' }} />
      </Themed>,
    );
    expect(screen.getByTestId('exams-countdown').props.accessibilityLabel).toBe(
      '23 days to your exam',
    );
  });

  it('labels every row state in words, including completed scores and readiness', () => {
    const MINUTE = 60_000;
    const inProgress = {
      kind: 'in_progress',
      number: 4,
      attemptId: 'a',
      endsAt: 100 * MINUTE,
      answered: 34,
      total: 90,
    } as const;
    // Minutes left come from the clock passed in (D29), rounded up.
    expect(rowLabel(inProgress, 38 * MINUTE)).toBe(
      'Simulation 4, in progress, 62 minutes left, 34 of 90 answered',
    );
    expect(rowLabel(inProgress, 38 * MINUTE + 1)).toBe(
      'Simulation 4, in progress, 62 minutes left, 34 of 90 answered',
    );
    expect(
      rowLabel(
        {
          kind: 'completed',
          number: 2,
          scorePct: 745,
          readiness: 'close',
          attemptId: 'b',
          timeUsedMs: 98 * MINUTE,
          timeLimitMs: 110 * MINUTE,
          attempts: 3,
        },
        0,
      ),
    ).toBe('Simulation 2, completed, 74.5%, Getting close, 98 of 110 minutes used, 3 attempts');
    expect(rowLabel({ kind: 'available', number: 1 }, 0)).toBe('Simulation 1, available');
    expect(rowLabel({ kind: 'locked', number: 9, reason: 'premium_required' }, 0)).toBe(
      'Simulation 9, locked, premium',
    );
    expect(formatScore(800)).toBe('80%');
    expect(formatScore(666)).toBe('66.6%');
  });
});

describe('Exams tab after the real Settings > Developer button (PROMPT 011 review)', () => {
  it('loads the PTCE development content from the button, as drafts, and lists it', async () => {
    const app = await renderApp({
      field: 'pharmacy',
      seed: { examId: 'ptce' },
      devContent: ptceDevContent,
    });
    await fireEvent.press(await screen.findByTestId('home-settings'));
    await fireEvent.press(
      await screen.findByRole('button', { name: appStrings.settings.loadDevContent }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('settings-dev-result').props.children).toBe(
        'Loaded 92 questions, 1 form and 89 flashcards',
      ),
    );
    expect(rows(app.raw, 'SELECT status, count(*) AS n FROM questions GROUP BY status')).toEqual([
      { status: 'draft', n: 90 },
      // PTCE-ORD-D015 and D019, replaced under new ids (PROMPT 026, D43): kept for old answers.
      { status: 'retired', n: 2 },
    ]);
    expect(rows(app.raw, 'SELECT id, number FROM exam_forms')).toEqual([
      { id: 'PTCE-DEV-1', number: 1 },
    ]);

    await fireEvent.press(screen.getByTestId('settings-back'));
    await fireEvent.press(await screen.findByTestId('tab-button-exams'));
    await waitFor(() => expect(row(1).props.accessibilityLabel).toBe('Simulation 1, available'));
    expect(row(2).props.accessibilityLabel).toBe('Simulation 2, not downloaded yet');
    expect(row(3).props.accessibilityLabel).toBe('Simulation 3, locked, premium');
  });
});

describe('an exam that is not in the field config (PROMPT 011 review)', () => {
  it('shows no simulations and asks for no access on Exams', async () => {
    await renderApp({ field: 'pharmacy', seed: { examId: 'unknown-exam' }, initialUrl: '/exams' });
    expect(await screen.findByTestId('exams-no-exam')).toBeTruthy();
    expect(screen.queryByTestId('exams-list')).toBeNull();
    expect(screen.queryByTestId('exams-go-premium')).toBeNull();
  });

  it('offers no Start on the Intro', async () => {
    await renderApp({
      field: 'pharmacy',
      seed: { examId: 'unknown-exam' },
      initialUrl: '/simulation/1',
    });
    expect(await screen.findByText(appStrings.intro.noExamTitle)).toBeTruthy();
    expect(screen.queryByTestId('intro-start')).toBeNull();
  });
});
