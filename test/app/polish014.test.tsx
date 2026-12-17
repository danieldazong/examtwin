import { describe, expect, it, jest } from '@jest/globals';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet, type ViewStyle } from 'react-native';

import type { AttemptResult } from '@/data/services/attemptResult';
import { weakestDomainId } from '@/screens/results/resultsData';
import { appStrings } from '@/strings';
import { spacing } from '@/theme/tokens';

import { ptceDevContent, testClock } from '../helpers/appServices';
import { examsRow, openExams } from './examsFlow';
import { renderApp } from './renderApp';

/* PROMPT 014 polish items 3a to 3d, 3g and 3h. */

jest.useFakeTimers();

const s = appStrings.exams;
const flat = (style: unknown) => (StyleSheet.flatten(style as ViewStyle) ?? {}) as ViewStyle;

describe('Go Premium card (3a)', () => {
  it('keeps the title "Go Premium" and its button says "See plans"', async () => {
    await openExams({ devContent: true });
    const card = await screen.findByTestId('exams-go-premium');
    expect(within(card).getByTestId('exams-go-premium-action').props.children).toBe(s.seePlans);
    expect(s.seePlans).toBe('See plans');
    expect(within(card).getAllByText(s.goPremiumTitle)).toHaveLength(1);
  });
});

describe('a simulation that is not downloaded (3b)', () => {
  it('says "Not downloaded" once, by the badge, with the same details line as other rows', async () => {
    await openExams({ devContent: true });
    await waitFor(() => expect(examsRow(2)).toBeTruthy());
    const details = s.details(ptceExamConfig.totalQuestions, ptceExamConfig.minutes);
    expect(details).toBe('90 questions · 110 minutes');
    expect(screen.getByTestId('exams-row-2-line').props.children).toBe(details);
    expect(screen.getByTestId('exams-row-3-line').props.children).toBe(details);
    expect(within(examsRow(2)).getAllByText(/not downloaded/i)).toHaveLength(1);
    expect(within(examsRow(2)).getByText(s.notDownloaded)).toBeTruthy();
  });
});

describe('Settings > Developer (3c)', () => {
  it('has exactly one divider between each pair of rows', async () => {
    await renderApp({ seed: { examId: 'fake' }, isDev: true });
    await fireEvent.press(await screen.findByTestId('home-settings'));
    const card = await screen.findByTestId('settings-developer');
    const ROWS = new Set([
      'settings-diagnostics',
      'settings-gallery',
      'settings-load-dev',
      'settings-remove-dev',
      'settings-reset',
    ]);
    const isDivider = (node: { props: Record<string, unknown> }) =>
      node.props.accessibilityElementsHidden === true && flat(node.props.style).height === 1;
    type Node = { type: unknown; props: Record<string, unknown>; children?: unknown[] };
    const sequence: string[] = [];
    const walk = (node: Node) => {
      if (typeof node.type === 'string' && ROWS.has(String(node.props.testID))) {
        sequence.push(String(node.props.testID));
        return;
      }
      if (isDivider(node)) {
        sequence.push('—');
        return;
      }
      for (const child of node.children ?? []) {
        if (typeof child === 'object' && child !== null) walk(child as Node);
      }
    };
    walk(card as unknown as Node);
    expect(sequence).toEqual([
      'settings-diagnostics',
      '—',
      'settings-gallery',
      '—',
      'settings-load-dev',
      '—',
      'settings-remove-dev',
      '—',
      'settings-reset',
    ]);
  });
});

describe('tab pill (3d)', () => {
  it('has 4 pt above and below the icon, as in the design', async () => {
    await renderApp({ seed: { examId: 'fake' } });
    const pill = await screen.findByTestId('tab-icon-pill-home-focused', {
      includeHiddenElements: true,
    });
    expect(spacing.xs).toBe(4);
    expect(flat(pill.props.style).height).toBe(22 + 2 * spacing.xs);
  });
});

describe('the "Weakest" badge rule (3g)', () => {
  const result = (scores: readonly (readonly [string, number, number])[]) =>
    ({
      domains: scores.map(([domainId, correct, total]) => ({ domainId, correct, total })),
    }) as unknown as AttemptResult;

  it('marks the one domain with the strictly lowest score', () => {
    expect(
      weakestDomainId(
        result([
          ['a', 8, 10],
          ['b', 3, 10],
          ['c', 6, 10],
        ]),
      ),
    ).toBe('b');
    // Compared as exact fractions: 1/3 is lower than 2/5.
    expect(
      weakestDomainId(
        result([
          ['a', 2, 5],
          ['b', 1, 3],
        ]),
      ),
    ).toBe('b');
  });

  it('marks none when two or more domains tie for lowest', () => {
    expect(
      weakestDomainId(
        result([
          ['a', 8, 10],
          ['b', 3, 10],
          ['c', 3, 10],
        ]),
      ),
    ).toBeNull();
    // Equal fractions with different totals tie too: 1/4 and 2/8.
    expect(
      weakestDomainId(
        result([
          ['a', 1, 4],
          ['b', 2, 8],
          ['c', 5, 8],
        ]),
      ),
    ).toBeNull();
  });

  it('marks none when every domain is equal, or only one domain has scored questions', () => {
    expect(
      weakestDomainId(
        result([
          ['a', 5, 10],
          ['b', 5, 10],
        ]),
      ),
    ).toBeNull();
    expect(
      weakestDomainId(
        result([
          ['a', 2, 10],
          ['b', 0, 0],
        ]),
      ),
    ).toBeNull();
  });
});

describe('a simulation not on the device (3h)', () => {
  it('the Intro says it is not downloaded and offers Back to Exams, never a dead end', async () => {
    const app = await openExams({ devContent: true });
    await act(() => router.push('/simulation/2'));
    expect(await screen.findByTestId('intro-not-downloaded')).toBeTruthy();
    expect(screen.queryByTestId('intro-start')).toBeNull();
    const back = screen.getByTestId('intro-back-to-exams');
    expect(back.props.accessibilityLabel).toBe(appStrings.intro.backToExams);
    await fireEvent.press(back);
    await waitFor(() => expect(app.getPathname()).toBe('/exams'));
  });

  it('Home shows no "Take Simulation 1" button when Simulation 1 is not on the device', async () => {
    await renderApp({
      field: 'pharmacy',
      seed: { examId: 'ptce' },
      clock: testClock().read,
      initialUrl: '/home',
    });
    expect(await screen.findByTestId('home-no-readiness')).toBeTruthy();
    expect(screen.getByText(appStrings.home.noReadinessTitle(1))).toBeTruthy();
    expect(screen.getByText(appStrings.home.noReadinessMessage)).toBeTruthy();
    expect(screen.queryByTestId('home-start-first')).toBeNull();
  });

  it('Home shows the button when Simulation 1 can be started', async () => {
    await renderApp({
      field: 'pharmacy',
      seed: { examId: 'ptce' },
      devContent: ptceDevContent,
      preloadDevContent: true,
      clock: testClock().read,
      initialUrl: '/home',
    });
    expect(await screen.findByTestId('home-start-first')).toBeTruthy();
  });
});
