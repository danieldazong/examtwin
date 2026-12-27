import { jest } from '@jest/globals';
import { Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';

import TabsLayout from '@/app/(tabs)/_layout';
import ExamsTab from '@/app/(tabs)/exams';
import FlashcardsTab from '@/app/(tabs)/flashcards';
import HomeTab from '@/app/(tabs)/home';
import PracticeTab from '@/app/(tabs)/practice';
import ProgressTab from '@/app/(tabs)/progress';
import GalleryRoute from '@/app/dev/components';
import DiagnosticsRoute from '@/app/dev/diagnostics';
import ExamPickerRoute from '@/app/exam-picker';
import ExamRoute from '@/app/exam/[attemptId]';
import MyCardsRoute from '@/app/flashcards/my-cards';
import FlashcardStudyRoute from '@/app/flashcards/study';
import Index from '@/app/index';
import PaywallRoute from '@/app/paywall';
import ReportRoute from '@/app/report';
import PracticeSessionRoute from '@/app/practice/session';
import PracticeTopicRoute from '@/app/practice/topic/[domainId]';
import ProgressTopicsRoute from '@/app/progress/topics/[domainId]';
import ResultsRoute from '@/app/results/[attemptId]';
import ReviewRoute from '@/app/review/[attemptId]';
import SettingsRoute from '@/app/settings';
import SimulationIntroRoute from '@/app/simulation/[number]';
import SubtopicsRoute from '@/app/subtopics/[attemptId]';
import { AppBootstrap } from '@/bootstrap/AppBootstrap';
import type { BootstrapDeps } from '@/bootstrap/bootstrap';

import { Themed } from '../components/renderWithTheme';
import { createTestBootstrapDeps, type TestDepsOptions } from '../helpers/appServices';

/**
 * Renders the real route files under the real start-up sequence (AppBootstrap), as the root
 * layout does, over an in-memory database. Only the storage and the clock are test doubles.
 */
export async function renderApp(options: TestDepsOptions & { readonly initialUrl?: string } = {}) {
  const { deps, deleteData, raw, db } = await createTestBootstrapDeps(options);
  const onSettled = jest.fn();
  const root = (startup: BootstrapDeps) =>
    function TestRootLayout() {
      return (
        <Themed>
          <AppBootstrap deps={startup} onSettled={onSettled}>
            <Stack screenOptions={{ headerShown: false }} />
          </AppBootstrap>
        </Themed>
      );
    };
  const result = await renderRouter(
    {
      _layout: root(deps),
      index: Index,
      'exam-picker': ExamPickerRoute,
      settings: SettingsRoute,
      paywall: PaywallRoute,
      report: ReportRoute,
      'simulation/[number]': SimulationIntroRoute,
      'exam/[attemptId]': ExamRoute,
      'results/[attemptId]': ResultsRoute,
      'subtopics/[attemptId]': SubtopicsRoute,
      'review/[attemptId]': ReviewRoute,
      'practice/topic/[domainId]': PracticeTopicRoute,
      'progress/topics/[domainId]': ProgressTopicsRoute,
      'practice/session': PracticeSessionRoute,
      'flashcards/study': FlashcardStudyRoute,
      'flashcards/my-cards': MyCardsRoute,
      '(tabs)/_layout': TabsLayout,
      '(tabs)/home': HomeTab,
      '(tabs)/exams': ExamsTab,
      '(tabs)/practice': PracticeTab,
      '(tabs)/flashcards': FlashcardsTab,
      '(tabs)/progress': ProgressTab,
      'dev/diagnostics': DiagnosticsRoute,
      'dev/components': GalleryRoute,
    },
    { initialUrl: options.initialUrl ?? '/' },
  );
  return { ...result, deps, deleteData, onSettled, raw, db };
}
