import Constants from 'expo-constants';

import { loadActiveField } from '@/config/activeField';
import { createDeviceAccountService, deviceAppState } from '@/data/backend/deviceAccount';
import { deleteLocalData, openAppData } from '@/data/appData';
import { runDeviceDiagnostics } from '@/data/deviceDiagnostics';
import { uuidGenerator } from '@/data/ids';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';
import { systemClock } from '@/lib/clock';
import { log } from '@/lib/log';

import type { BootstrapDeps } from './bootstrap';
import type { AppInfo } from './services';

/** The app's name and version from app.json (via expo-constants). */
export function readAppInfo(): AppInfo {
  const config = Constants.expoConfig;
  return { name: config?.name ?? '', version: config?.version ?? '' };
}

/** The real start-up dependencies used by the root layout. */
export function createDefaultBootstrapDeps(): BootstrapDeps {
  return {
    loadField: () => loadActiveField(),
    openData: openAppData,
    deleteData: deleteLocalData,
    runDiagnostics: runDeviceDiagnostics,
    clock: systemClock,
    newId: uuidGenerator,
    accessPolicy: freeFormsOnlyPolicy,
    account: createDeviceAccountService(systemClock),
    appState: deviceAppState,
    appInfo: readAppInfo(),
    isDev: __DEV__,
    logDev: (message) => log.warn(message),
  };
}
