import { expect } from '@jest/globals';
import { screen } from '@testing-library/react-native';

import type { AccessPolicy } from '@/data/services/accessPolicy';

import { ptceDevContent } from '../helpers/appServices';
import { renderApp } from './renderApp';

/**
 * Opens the Exams tab with the shipped PTCE config. With devContent, the PTCE development content
 * is loaded first through the real development content service (Settings > Developer's own path is
 * tested in tabsHomeSettings.test.tsx).
 */
export async function openExams(
  options: {
    readonly devContent?: boolean;
    readonly accessPolicy?: AccessPolicy;
    readonly clock?: () => number;
  } = {},
) {
  const app = await renderApp({
    field: 'pharmacy',
    seed: { examId: 'ptce' },
    devContent: ptceDevContent,
    preloadDevContent: options.devContent === true,
    initialUrl: '/exams',
    ...(options.accessPolicy === undefined ? {} : { accessPolicy: options.accessPolicy }),
    ...(options.clock === undefined ? {} : { clock: options.clock }),
  });
  expect(await screen.findByTestId('tab-exams')).toBeTruthy();
  return app;
}

/** A row of the Exams list. */
export const examsRow = (n: number) => screen.getByTestId(`exams-row-${n}`);
