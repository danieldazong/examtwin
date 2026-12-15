import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { devStrings } from '@/strings';

import { renderWithTheme } from '../components/renderWithTheme';

jest.mock('expo-router', () => {
  // Test double: render the redirect target as text.
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Redirect: ({ href }: { href: string }) => createElement(Text, null, `redirect:${href}`),
  };
});

// Imported after the mock above is registered (jest.mock is hoisted).
/* eslint-disable import/first */
import ComponentGalleryRoute from '@/app/dev/components';
/* eslint-enable import/first */

const globals = globalThis as unknown as { __DEV__: boolean };
const originalDev = globals.__DEV__;

afterEach(() => {
  globals.__DEV__ = originalDev;
});

describe('component gallery route', () => {
  it('redirects home and shows nothing when __DEV__ is false', async () => {
    globals.__DEV__ = false;
    await renderWithTheme(<ComponentGalleryRoute />);
    expect(screen.getByText('redirect:/')).toBeTruthy();
    expect(screen.queryByText(devStrings.gallery.title)).toBeNull();
  });

  it('shows every section in a development build', async () => {
    globals.__DEV__ = true;
    await renderWithTheme(<ComponentGalleryRoute />);
    expect(screen.getByText(devStrings.gallery.title)).toBeTruthy();
    for (const title of Object.values(devStrings.gallery.sections)) {
      expect(screen.getByRole('header', { name: title })).toBeTruthy();
    }
  });

  it('lets an answer option be selected', async () => {
    globals.__DEV__ = true;
    await renderWithTheme(<ComponentGalleryRoute />);
    const name = `D. ${devStrings.gallery.optionText}`;
    await fireEvent.press(screen.getByRole('radio', { name }));
    expect(screen.getByRole('radio', { name }).props.accessibilityState).toMatchObject({
      checked: true,
    });
  });
});
