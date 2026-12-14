import { describe, expect, it, jest } from '@jest/globals';

import { uuidGenerator } from '../ids';

// babel-jest hoists this above the imports, so ids.ts sees the mock.
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => '3b241101-e2bb-4255-8caf-4136c566a962'),
}));

describe('uuidGenerator', () => {
  it('returns the platform random UUID (expo-crypto)', () => {
    expect(uuidGenerator()).toBe('3b241101-e2bb-4255-8caf-4136c566a962');
  });
});
