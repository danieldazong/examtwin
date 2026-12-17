import { describe, expect, it, jest } from '@jest/globals';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet, type TextStyle } from 'react-native';

import { renderApp } from './renderApp';
import { testClock } from '../helpers/appServices';
import { openExams } from './examsFlow';
import { seedingService, seedSimulation } from './resultsFlow';

/*
 * PROMPT 014, 3e: text that mixes words and numbers uses the body font with tabular figures
 * (fontVariant tabular-nums), never the monospace font. Numbers alone (the exam timer, grid cells)
 * may stay monospace.
 */

jest.useFakeTimers();

type Node = { props: { style?: unknown; children?: unknown } };

/** Body font, tabular figures, not monospace. */
function expectBodyTabular(node: Node) {
  const style = (StyleSheet.flatten(node.props.style as TextStyle) ?? {}) as TextStyle;
  expect(style.fontVariant).toContain('tabular-nums');
  // The bundled mono face is SplineSansMono; without bundled fonts it is Menlo or monospace.
  expect(String(style.fontFamily ?? '')).not.toMatch(/mono|menlo/i);
}

describe('mixed words and numbers use the body font with tabular figures (3e)', () => {
  it('Settings trailing values, including Version', async () => {
    await renderApp({ seed: { examId: 'fake', examDate: '2027-01-07' } });
    await fireEvent.press(await screen.findByTestId('home-settings'));
    expect(await screen.findByTestId('settings')).toBeTruthy();
    const version = screen.getByTestId('settings-version-value');
    expect(version.props.children).toBe('9.8.7');
    expectBodyTabular(version);
    expectBodyTabular(screen.getByTestId('settings-current-exam-value'));
    expectBodyTabular(screen.getByTestId('settings-app-name-value'));
  });

  it('results summary, domain rows, subtopic rows and the review footer', async () => {
    const clock = testClock();
    const app = await openExams({ devContent: true, clock: clock.read });
    const id = seedSimulation(seedingService(app.db, clock), clock, { correct: 3, minutes: 3 });

    await act(() => router.push(`/results/${id}`));
    expect(await screen.findByTestId('results-content')).toBeTruthy();
    const time = screen.getByTestId('results-summary-time-value');
    expect(time.props.children).toMatch(/^\d+ of \d+ min$/);
    expectBodyTabular(time);
    const domain = ptceExamConfig.domains[0]!.id;
    const domainRow = screen.getByTestId(`results-domain-${domain}`);
    const counts = within(domainRow).getByText(/^\d+ of \d+$/);
    expectBodyTabular(counts);

    await act(() => router.push(`/subtopics/${id}?domain=${domain}`));
    expect(await screen.findByTestId('subtopics-list')).toBeTruthy();
    const subtopic = ptceExamConfig.domains[0]!.subtopics[0]!.id;
    const topic = screen.getByTestId(`subtopics-topic-${subtopic}-value`);
    expect(topic.props.children).toMatch(/^\d+ of \d+$/);
    expectBodyTabular(topic);

    await act(() => router.push(`/review/${id}`));
    await fireEvent.press(await screen.findByTestId('review-item-1'));
    const position = await screen.findByTestId('review-position');
    expect(position.props.children).toBe('1 of 90');
    expectBodyTabular(position);
  });

  it('the in-progress card on Exams ("110 min left")', async () => {
    const clock = testClock();
    const app = await openExams({ devContent: true, clock: clock.read });
    seedSimulation(seedingService(app.db, clock), clock, { correct: 0, inProgress: true });
    await act(() => router.push('/home'));
    await act(() => router.push('/exams'));
    const minutes = await screen.findByTestId('exams-row-1-minutes-left');
    expectBodyTabular(minutes);
  });
});
