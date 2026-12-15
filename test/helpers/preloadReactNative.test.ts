import { describe, expect, it } from '@jest/globals';

import { preloadedCount } from './preloadReactNative';

describe('preloadReactNative', () => {
  it('loads every listed react-native module when the test file loads', () => {
    expect(preloadedCount).toBe(7);
  });
});
