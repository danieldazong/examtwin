import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import type { DiagnosticResult } from '@/data/diagnostics';

import { renderWithTheme } from '../components/renderWithTheme';

const mockRunDiagnostics = jest.fn<() => Promise<readonly DiagnosticResult[]>>();

jest.mock('@/data/deviceDiagnostics', () => ({
  runDeviceDiagnostics: () => mockRunDiagnostics(),
}));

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
import Index from '@/app/index';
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
  { id: 'round_trip', passed: true, reason: 'ok', detail: 'ptce' },
];

beforeEach(() => {
  mockRunDiagnostics.mockReset();
});

afterEach(() => {
  globals.__DEV__ = originalDev;
});

describe('diagnostics route', () => {
  it('redirects home and runs nothing when __DEV__ is false', async () => {
    globals.__DEV__ = false;
    await renderWithTheme(<DiagnosticsRoute />);
    expect(screen.getByText('redirect:/')).toBeTruthy();
    expect(screen.queryByText('Diagnostics')).toBeNull();
    expect(mockRunDiagnostics).not.toHaveBeenCalled();
  });

  it('shows every check as PASS in a development build', async () => {
    globals.__DEV__ = true;
    mockRunDiagnostics.mockResolvedValue(ALL_PASS);
    await renderWithTheme(<DiagnosticsRoute />);
    expect(await screen.findByText('All checks passed.')).toBeTruthy();
    expect(screen.getAllByText('PASS')).toHaveLength(7);
    expect(screen.getByText('0000_init, 0001_outbox_dedupe')).toBeTruthy();
    expect(mockRunDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('shows FAIL with its reason, and can run again', async () => {
    globals.__DEV__ = true;
    mockRunDiagnostics.mockResolvedValue([
      ...ALL_PASS.slice(0, 5),
      { id: 'tables', passed: false, reason: 'tables_missing', detail: 'outbox' },
      ALL_PASS[6]!,
    ]);
    await renderWithTheme(<DiagnosticsRoute />);
    expect(await screen.findByText('1 check failed.')).toBeTruthy();
    expect(screen.getByText('FAIL')).toBeTruthy();
    expect(screen.getByText('These tables are missing: outbox')).toBeTruthy();
    mockRunDiagnostics.mockResolvedValue(ALL_PASS);
    await fireEvent.press(screen.getByText('Run again'));
    expect(await screen.findByText('All checks passed.')).toBeTruthy();
    expect(mockRunDiagnostics).toHaveBeenCalledTimes(2);
  });

  it('says so when the checks cannot run', async () => {
    globals.__DEV__ = true;
    mockRunDiagnostics.mockRejectedValue(new Error('boom'));
    await renderWithTheme(<DiagnosticsRoute />);
    expect(await screen.findByText('The checks could not run.')).toBeTruthy();
  });
});

describe('home screen diagnostics link', () => {
  it('is shown in a development build', async () => {
    globals.__DEV__ = true;
    await renderWithTheme(<Index />);
    expect(screen.getByText('link:/dev/diagnostics:Diagnostics')).toBeTruthy();
    expect(screen.getByText('link:/dev/components:Component gallery')).toBeTruthy();
  });

  it('is hidden when __DEV__ is false', async () => {
    globals.__DEV__ = false;
    await renderWithTheme(<Index />);
    expect(screen.queryByText(/Diagnostics/)).toBeNull();
    expect(screen.queryByText(/Component gallery/)).toBeNull();
  });
});
