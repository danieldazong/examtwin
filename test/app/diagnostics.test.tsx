import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { ServicesProvider } from '@/bootstrap/ServicesContext';
import type { Services } from '@/bootstrap/services';
import type { DiagnosticResult } from '@/data/diagnostics';

import { renderWithTheme } from '../components/renderWithTheme';
import { createTestServices } from '../helpers/appServices';

const mockRunDiagnostics = jest.fn<() => Promise<readonly DiagnosticResult[]>>();

jest.mock('expo-router', () => {
  // Test doubles: render the target as text so the test can see where navigation would go.
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Redirect: ({ href }: { href: string }) => createElement(Text, null, `redirect:${href}`),
    Link: ({ href, children }: { href: string; children: ReactNode }) =>
      createElement(Text, null, `link:${href}:`, children),
  };
});

// Imported after the mocks above are registered (jest.mock is hoisted).
/* eslint-disable import/first */
import DiagnosticsRoute from '@/app/dev/diagnostics';
/* eslint-enable import/first */

const globals = globalThis as unknown as { __DEV__: boolean };
const originalDev = globals.__DEV__;

const ALL_PASS: readonly DiagnosticResult[] = [
  { id: 'config', passed: true, reason: 'ok', detail: 'pharmacy: ptce' },
  { id: 'database', passed: true, reason: 'ok', detail: null },
  { id: 'migrations', passed: true, reason: 'ok', detail: '0000_init, 0001_outbox_dedupe' },
  { id: 'foreign_keys', passed: true, reason: 'ok', detail: '1' },
  { id: 'journal_mode', passed: true, reason: 'ok', detail: 'wal' },
  { id: 'tables', passed: true, reason: 'ok', detail: '8' },
  { id: 'json', passed: true, reason: 'ok', detail: 'SQLite 3.45.0' },
  { id: 'round_trip', passed: true, reason: 'ok', detail: 'ptce' },
];

beforeEach(() => {
  mockRunDiagnostics.mockReset();
});

afterEach(() => {
  globals.__DEV__ = originalDev;
});

/** The diagnostics screen gets its runner from the service container (PROMPT 010). */
async function renderDiagnostics() {
  const services: Services = {
    ...(await createTestServices()),
    runDiagnostics: () => mockRunDiagnostics(),
  };
  return renderWithTheme(
    <ServicesProvider services={services}>
      <DiagnosticsRoute />
    </ServicesProvider>,
  );
}

describe('diagnostics route', () => {
  it('redirects home and runs nothing when __DEV__ is false', async () => {
    globals.__DEV__ = false;
    await renderDiagnostics();
    expect(screen.getByText('redirect:/')).toBeTruthy();
    expect(screen.queryByText('Diagnostics')).toBeNull();
    expect(mockRunDiagnostics).not.toHaveBeenCalled();
  });

  it('shows every check as PASS in a development build', async () => {
    globals.__DEV__ = true;
    mockRunDiagnostics.mockResolvedValue(ALL_PASS);
    await renderDiagnostics();
    expect(await screen.findByText('All checks passed.')).toBeTruthy();
    expect(screen.getAllByText('PASS')).toHaveLength(8);
    expect(screen.getByText('0000_init, 0001_outbox_dedupe')).toBeTruthy();
    expect(screen.getByText('JSON functions (json_each) and SQLite version')).toBeTruthy();
    expect(screen.getByText('SQLite 3.45.0')).toBeTruthy();
    expect(mockRunDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('shows FAIL with its reason, and can run again', async () => {
    globals.__DEV__ = true;
    mockRunDiagnostics.mockResolvedValue([
      ...ALL_PASS.slice(0, 5),
      { id: 'tables', passed: false, reason: 'tables_missing', detail: 'outbox' },
      ...ALL_PASS.slice(6),
    ]);
    await renderDiagnostics();
    expect(await screen.findByText('1 check failed.')).toBeTruthy();
    expect(screen.getByText('FAIL')).toBeTruthy();
    expect(screen.getByText('These tables are missing: outbox')).toBeTruthy();
    mockRunDiagnostics.mockResolvedValue(ALL_PASS);
    await fireEvent.press(screen.getByText('Run again'));
    expect(await screen.findByText('All checks passed.')).toBeTruthy();
    expect(mockRunDiagnostics).toHaveBeenCalledTimes(2);
  });

  it('shows what the database said under a failed check (PROMPT 020.1)', async () => {
    globals.__DEV__ = true;
    mockRunDiagnostics.mockResolvedValue([
      ...ALL_PASS.slice(0, 7),
      {
        id: 'round_trip',
        passed: false,
        reason: 'write_failed',
        detail: 'ptce',
        error: 'cannot commit transaction',
      },
    ]);
    await renderDiagnostics();
    expect(await screen.findByText('1 check failed.')).toBeTruthy();
    expect(screen.getByTestId('check-round_trip-error')).toHaveTextContent(
      'Database error: cannot commit transaction',
    );
    expect(screen.queryByTestId('check-json-error')).toBeNull();
  });

  it('says so when the checks cannot run', async () => {
    globals.__DEV__ = true;
    mockRunDiagnostics.mockRejectedValue(new Error('boom'));
    await renderDiagnostics();
    expect(await screen.findByText('The checks could not run.')).toBeTruthy();
  });

  it('shows a failed JSON check with its reason and the SQLite version', async () => {
    globals.__DEV__ = true;
    mockRunDiagnostics.mockResolvedValue([
      ...ALL_PASS.slice(0, 6),
      { id: 'json', passed: false, reason: 'query_failed', detail: 'SQLite 3.8.0' },
      ...ALL_PASS.slice(7),
    ]);
    await renderDiagnostics();
    expect(await screen.findByText('1 check failed.')).toBeTruthy();
    expect(screen.getByTestId('check-json')).toBeTruthy();
    expect(screen.getByText('The database query failed. SQLite 3.8.0')).toBeTruthy();
  });
});

// The developer links moved from the placeholder home screen to Settings > Developer in
// PROMPT 010; their tests (shown in development, hidden when __DEV__ is false) are in
// test/app/tabsHomeSettings.test.tsx.
