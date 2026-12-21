import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { AppBootstrap } from '@/bootstrap/AppBootstrap';
import { bootstrap, type BootstrapDeps } from '@/bootstrap/bootstrap';
import { useServices } from '@/bootstrap/ServicesContext';
import { ConfigValidationError } from '@/config/activeField';
import { appStrings } from '@/strings';

import { renderWithTheme } from '../components/renderWithTheme';
import { fakeAccount } from '../helpers/account';
import { createTestBootstrapDeps } from '../helpers/appServices';

const configError = () => {
  throw new ConfigValidationError('Invalid app configuration for field "fakefield"', [
    'exam "fake": minutes: must be positive',
  ]);
};
const databaseError = () => Promise.reject(new Error('SQLITE_CANTOPEN C:\\data\\examtwin.db'));

/** Shows the field id once the services are ready. */
function Ready() {
  const services = useServices();
  return <Text>{`ready:${services.field.id}:${services.exams.length}`}</Text>;
}

async function renderStartup(deps: BootstrapDeps) {
  const onSettled = jest.fn();
  await renderWithTheme(
    <AppBootstrap deps={deps} onSettled={onSettled}>
      <Ready />
    </AppBootstrap>,
  );
  return { onSettled };
}

describe('bootstrap (start-up sequence)', () => {
  it('builds the services from the field config and the opened database', async () => {
    const { deps } = await createTestBootstrapDeps();
    const outcome = await bootstrap(deps, { restart: () => undefined });
    if (outcome.kind !== 'ready') throw new Error(outcome.kind);
    const { services } = outcome;
    expect(services.field.id).toBe('fakefield');
    expect(services.exams.map((exam) => exam.id)).toEqual(['fake', 'fake2']);
    expect(services.getExamConfig('fake2')?.fullName).toBe('Second Fake Exam');
    expect(services.getExamConfig('nope')).toBeUndefined();
    expect(services.clock()).toBe(deps.clock());
    expect(services.userExams.getCurrentExam()).toEqual({ ok: true, exam: null });
    expect(services.appInfo).toEqual({ name: 'Test App', version: '9.8.7' });
  });

  it('reports an invalid config as fatal, with details and a log in development only', async () => {
    const dev = await createTestBootstrapDeps({ isDev: true });
    const devOutcome = await bootstrap(
      { ...dev.deps, loadField: configError },
      { restart: () => undefined },
    );
    expect(devOutcome).toEqual({
      kind: 'config_error',
      devDetail: expect.stringContaining('minutes: must be positive'),
    });
    expect(dev.deps.logDev).toHaveBeenCalledTimes(1);

    const prod = await createTestBootstrapDeps({ isDev: false });
    const prodOutcome = await bootstrap(
      { ...prod.deps, loadField: configError },
      { restart: () => undefined },
    );
    expect(prodOutcome).toEqual({ kind: 'config_error', devDetail: null });
    expect(prod.deps.logDev).not.toHaveBeenCalled();
  });

  it('reports a database failure without the driver message outside development', async () => {
    const { deps } = await createTestBootstrapDeps({ isDev: false });
    const outcome = await bootstrap(
      { ...deps, openData: databaseError },
      { restart: () => undefined },
    );
    expect(outcome).toEqual({ kind: 'database_error', devDetail: null });
  });

  it('offers Reset only in development builds; it deletes the data, then restarts', async () => {
    const prod = await createTestBootstrapDeps({ isDev: false });
    const prodOutcome = await bootstrap(prod.deps, { restart: () => undefined });
    expect(prodOutcome.kind === 'ready' && prodOutcome.services.resetLocalData).toBeNull();

    const dev = await createTestBootstrapDeps({ isDev: true });
    const order: string[] = [];
    dev.deleteData.mockImplementation(async () => {
      order.push('delete');
    });
    const devOutcome = await bootstrap(dev.deps, { restart: () => order.push('restart') });
    if (devOutcome.kind !== 'ready' || devOutcome.services.resetLocalData === null) {
      throw new Error('expected a reset function in development');
    }
    await devOutcome.services.resetLocalData();
    expect(order).toEqual(['delete', 'restart']);
  });

  it('stops the sync before deleting the data, and starts it again if that fails (PROMPT 021)', async () => {
    const watchers = new Set<unknown>();
    const { deps, deleteData } = await createTestBootstrapDeps({
      isDev: true,
      account: fakeAccount({ kind: 'signed_out' }).account,
      appState: {
        isActive: () => false,
        subscribe(onChange) {
          watchers.add(onChange);
          return () => watchers.delete(onChange);
        },
      },
    });
    const restart = jest.fn();
    const outcome = await bootstrap(deps, { restart });
    if (outcome.kind !== 'ready' || outcome.services.resetLocalData === null) {
      throw new Error('expected a reset function in development');
    }
    outcome.services.backup.start();
    expect(watchers.size).toBe(1);

    const whileDeleting: number[] = [];
    deleteData.mockImplementationOnce(async () => {
      whileDeleting.push(watchers.size);
      throw new Error('locked');
    });
    await expect(outcome.services.resetLocalData()).rejects.toThrow('locked');
    expect(whileDeleting).toEqual([0]);
    expect(watchers.size).toBe(1);
    expect(restart).not.toHaveBeenCalled();

    await outcome.services.resetLocalData();
    expect(watchers.size).toBe(0);
    expect(restart).toHaveBeenCalledTimes(1);
  });
});

describe('AppBootstrap (start-up screens)', () => {
  it('renders the app inside the service container and hides the splash', async () => {
    const { deps } = await createTestBootstrapDeps();
    const { onSettled } = await renderStartup(deps);
    expect(await screen.findByText('ready:fakefield:2')).toBeTruthy();
    expect(onSettled).toHaveBeenCalled();
  });

  it('shows the fatal screen for an invalid config, with no retry, and hides the splash', async () => {
    const { deps } = await createTestBootstrapDeps({ isDev: false });
    const { onSettled } = await renderStartup({ ...deps, loadField: configError });
    expect(await screen.findByText(appStrings.startup.fatalTitle)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByTestId('startup-dev-detail')).toBeNull();
    expect(screen.queryByText(/must be positive/)).toBeNull();
    expect(onSettled).toHaveBeenCalled();
  });

  it('shows the config details on the fatal screen in development builds', async () => {
    const { deps } = await createTestBootstrapDeps({ isDev: true });
    await renderStartup({ ...deps, loadField: configError });
    expect(await screen.findByTestId('startup-dev-detail')).toBeTruthy();
    expect(screen.getByText(/minutes: must be positive/)).toBeTruthy();
  });

  it('shows the database error with Retry, hides the splash, and Retry recovers', async () => {
    const { deps } = await createTestBootstrapDeps({ isDev: false });
    let attempts = 0;
    const flaky: BootstrapDeps = {
      ...deps,
      openData: (dataDeps) => {
        attempts += 1;
        return attempts === 1 ? databaseError() : deps.openData(dataDeps);
      },
    };
    const { onSettled } = await renderStartup(flaky);
    expect(await screen.findByText(appStrings.startup.databaseTitle)).toBeTruthy();
    expect(screen.queryByText(/SQLITE_CANTOPEN|examtwin\.db/)).toBeNull();
    expect(onSettled).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByRole('button', { name: appStrings.startup.retry }));
    expect(await screen.findByText('ready:fakefield:2')).toBeTruthy();
    expect(attempts).toBe(2);
    await waitFor(() => expect(onSettled).toHaveBeenCalledTimes(2));
  });
});
