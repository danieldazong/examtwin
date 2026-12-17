import { jest } from '@jest/globals';

/*
 * D44: every test uses the recording mock of expo-keep-awake (__mocks__/expo-keep-awake.ts), so
 * a test can check when the screen is kept awake and the native module is never called.
 */
jest.mock('expo-keep-awake');
