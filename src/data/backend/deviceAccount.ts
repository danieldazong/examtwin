import AsyncStorage from '@react-native-async-storage/async-storage';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';

import type { Clock } from '@/lib/clock';

import { createAccountService, type AccountService, type AppStateSource } from './accountService';
import { bundledBackendConfig } from './config';
import { createEncryptedStorage } from './sessionStorage';

/**
 * The key never leaves this phone: it is not part of a backup or moved to a new one. It can be read
 * once the phone was unlocked after starting, so a refresh in the background does not fail.
 */
const SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/** Whether the app is in the foreground, from React Native. */
export const deviceAppState: AppStateSource = {
  isActive: () => AppState.currentState === 'active',
  subscribe(onChange) {
    const subscription = AppState.addEventListener('change', (next) => onChange(next === 'active'));
    return () => subscription.remove();
  },
};

/** The account service on the real phone: its storage, network and app state. */
export function createDeviceAccountService(clock: Clock): AccountService {
  return createAccountService({
    config: bundledBackendConfig(),
    storage: createEncryptedStorage({
      secure: {
        getItem: (name) => SecureStore.getItemAsync(name, SECURE_OPTIONS),
        setItem: (name, value) => SecureStore.setItemAsync(name, value, SECURE_OPTIONS),
      },
      plain: AsyncStorage,
      randomBytes: getRandomBytes,
    }),
    fetch: (input, init) => fetch(input, init),
    clock,
    appState: deviceAppState,
  });
}
