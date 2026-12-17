import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import {
  Badge,
  Button,
  Card,
  Divider,
  DownloadingState,
  EmptyState,
  ErrorState,
  Icon,
  IconButton,
  ICONS,
  ListRow,
  LoadingState,
  OfflineState,
  OptionButton,
  ProgressBar,
  ProgressRing,
  Screen,
  Text,
} from '@/components';
import materialGlyphs from '@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialIcons.json';

import { componentStrings } from '@/strings';
import { lightColors, typeScale } from '@/theme/tokens';

import { renderWithTheme, Themed } from './renderWithTheme';

type AnyStyle = Parameters<typeof StyleSheet.flatten>[0];
const flat = (style: unknown) => StyleSheet.flatten(style as AnyStyle) ?? {};

/** The character a Material icon name renders as. */
const glyph = (name: keyof typeof materialGlyphs) => String.fromCodePoint(materialGlyphs[name]);
const glyphOf = (icon: { props: { children?: unknown } }) =>
  ([] as unknown[]).concat(icon.props.children)[0];

describe('Text', () => {
  it('applies the variant and colour tokens and caps font scaling', async () => {
    await renderWithTheme(
      <Text variant="titleLg" color="primary">
        Hello
      </Text>,
    );
    const text = screen.getByText('Hello');
    expect(flat(text.props.style)).toMatchObject({
      fontSize: typeScale.titleLg.fontSize,
      fontFamily: 'RedHatText_700Bold',
      color: lightColors.primary,
    });
    expect(text.props.maxFontSizeMultiplier).toBe(2);
  });

  it('uses system fonts when the bundled fonts are unavailable', async () => {
    await renderWithTheme(<Text variant="titleLg">Fallback</Text>, false);
    expect(flat(screen.getByText('Fallback').props.style)).toMatchObject({ fontWeight: '700' });
  });
});

describe('Icon', () => {
  it('maps every semantic name to a Material icon', () => {
    expect(ICONS).toMatchObject({
      flag: 'outlined-flag',
      timer: 'timer',
      check: 'check-circle',
      cross: 'cancel',
      lock: 'lock-outline',
      calculator: 'calculate',
      'review-grid': 'grid-view',
      streak: 'local-fire-department',
      flashcards: 'style',
      home: 'home',
      exams: 'assignment',
      practice: 'quiz',
      progress: 'bar-chart',
      settings: 'settings',
      'chevron-right': 'chevron-right',
      'external-link': 'open-in-new',
      info: 'info-outline',
      warning: 'warning-amber',
    });
  });

  it('is hidden from screen readers unless it has a label', async () => {
    await renderWithTheme(
      <>
        <Icon name="timer" testID="decorative" />
        <Icon name="check" label="Correct" />
      </>,
    );
    expect(screen.getByLabelText('Correct')).toBeTruthy();
    expect(screen.getByRole('image', { name: 'Correct' })).toBeTruthy();
    expect(screen.queryByTestId('decorative')).toBeNull();
    expect(screen.getByTestId('decorative', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('Button', () => {
  it.each(['primary', 'secondary', 'outline', 'text', 'destructive'] as const)(
    'renders the %s variant as a labelled button that can be pressed',
    async (variant) => {
      const onPress = jest.fn();
      await renderWithTheme(<Button label="Start" onPress={onPress} variant={variant} />);
      await fireEvent.press(screen.getByRole('button', { name: 'Start' }));
      expect(onPress).toHaveBeenCalledTimes(1);
    },
  );

  it('uses the yellow accent for primary and navy for secondary', async () => {
    await renderWithTheme(
      <>
        <Button label="Yellow" onPress={jest.fn()} testID="p" />
        <Button label="Navy" onPress={jest.fn()} variant="secondary" testID="s" />
      </>,
    );
    expect(flat(screen.getByTestId('p').props.style).backgroundColor).toBe(lightColors.accent);
    expect(flat(screen.getByTestId('s').props.style).backgroundColor).toBe(lightColors.primary);
  });

  it('draws destructive with a red label and border on white (D39)', async () => {
    await renderWithTheme(
      <Button label="Leave anyway" onPress={jest.fn()} variant="destructive" testID="d" />,
    );
    const style = flat(screen.getByTestId('d').props.style);
    expect(style.backgroundColor).toBe(lightColors.surfaceCard);
    expect(style.borderColor).toBe(lightColors.error);
  });

  it('is not pressable when disabled', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<Button label="Start" onPress={onPress} disabled />);
    const button = screen.getByRole('button', { name: 'Start' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('is not pressable while loading, shows a spinner and reports busy', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<Button label="Save" onPress={onPress} loading testID="save" />);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(screen.getByTestId('save-spinner')).toBeTruthy();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('has a touch target of at least 44 points', async () => {
    await renderWithTheme(<Button label="Go" onPress={jest.fn()} size="sm" testID="b" />);
    expect(flat(screen.getByTestId('b').props.style)).toMatchObject({
      minHeight: 44,
      minWidth: 44,
    });
  });
});

describe('IconButton', () => {
  it('is a button named by its label, with a 44 point target', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<IconButton icon="close" label="Close" onPress={onPress} testID="x" />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(flat(screen.getByTestId('x').props.style)).toMatchObject({ width: 44, height: 44 });
  });

  it('is not pressable when disabled', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<IconButton icon="close" label="Close" onPress={onPress} disabled />);
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('Badge', () => {
  it.each([
    ['neutral', 'primaryContainer'],
    ['success', 'successContainer'],
    ['warning', 'streakContainer'],
    ['error', 'errorContainer'],
    ['accent', 'accentContainer'],
  ] as const)('renders the %s tone with a readable label', async (tone, background) => {
    await renderWithTheme(<Badge label="Status" tone={tone} icon="check" testID="badge" />);
    expect(screen.getByLabelText('Status')).toBeTruthy();
    expect(flat(screen.getByTestId('badge').props.style).backgroundColor).toBe(
      lightColors[background],
    );
  });
});

describe('ProgressBar and ProgressRing', () => {
  it('exposes a progress bar role, label and clamped value', async () => {
    await renderWithTheme(
      <>
        <ProgressBar value={0.38} label="Question 34 of 90" testID="bar" />
        <ProgressBar value={7} label="Too high" />
        <ProgressBar value={Number.NaN} label="Not a number" />
      </>,
    );
    const bar = screen.getByRole('progressbar', { name: 'Question 34 of 90' });
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 38 });
    expect(flat(screen.getByTestId('bar-fill').props.style).width).toBe('38%');
    expect(screen.getByLabelText('Too high').props.accessibilityValue.now).toBe(100);
    expect(screen.getByLabelText('Not a number').props.accessibilityValue.now).toBe(0);
  });

  it('shows a visible value label beside the bar and gives it to screen readers', async () => {
    await renderWithTheme(
      <ProgressBar value={0.38} label="Pharmacology" tone="accent" valueLabel="38%" testID="acc" />,
    );
    const bar = screen.getByRole('progressbar', { name: 'Pharmacology' });
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 38, text: '38%' });
    expect(screen.getByText('38%', { includeHiddenElements: true })).toBeTruthy();
    expect(flat(screen.getByTestId('acc-fill').props.style).backgroundColor).toBe(
      lightColors.accent,
    );
  });

  it('uses the navy fill by default, for bars without a visible value', async () => {
    await renderWithTheme(<ProgressBar value={0.5} label="Question 45 of 90" testID="def" />);
    expect(flat(screen.getByTestId('def-fill').props.style).backgroundColor).toBe(
      lightColors.primary,
    );
  });

  it('draws the ring arc for the value and shows its centre content', async () => {
    await renderWithTheme(
      <ProgressRing value={0.78} label="Score 78 percent" size={120} strokeWidth={10} testID="ring">
        <Text>78%</Text>
      </ProgressRing>,
    );
    const ring = screen.getByRole('progressbar', { name: 'Score 78 percent' });
    expect(ring.props.accessibilityValue.now).toBe(78);
    expect(screen.getByText('78%', { includeHiddenElements: true })).toBeTruthy();
    const arc = screen.getByTestId('ring-arc', { includeHiddenElements: true });
    const circumference = 2 * Math.PI * 55;
    expect(Number(arc.props.strokeDashoffset)).toBeCloseTo(circumference * 0.22, 3);
  });
});

describe('Card, Divider, ListRow and Screen', () => {
  it('renders a static card and a pressable card with a label', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <>
        <Card testID="static">
          <Text>Inside</Text>
        </Card>
        <Card onPress={onPress} accessibilityLabel="Open simulation" variant="hero">
          <Text color="onPrimary">Hero</Text>
        </Card>
      </>,
    );
    expect(screen.getByText('Inside')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Inside' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Open simulation' }));
    expect(onPress).toHaveBeenCalled();
  });

  it('hides the divider from screen readers', async () => {
    await renderWithTheme(<Divider testID="d" />);
    expect(screen.queryByTestId('d')).toBeNull();
  });

  it('renders a pressable row with a chevron and a combined label', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <ListRow
        title="Patient safety"
        subtitle="12 questions"
        trailingValue="71%"
        onPress={onPress}
      />,
    );
    const row = screen.getByRole('button', { name: 'Patient safety, 12 questions, 71%' });
    await fireEvent.press(row);
    expect(onPress).toHaveBeenCalled();
  });

  it('renders a static row that is not a button', async () => {
    await renderWithTheme(<ListRow title="Exam date" trailingValue="23 days" />);
    expect(screen.getByLabelText('Exam date, 23 days')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders a screen with the canvas background, scrolling or not', async () => {
    await renderWithTheme(
      <Screen testID="screen" scroll>
        <Text>Body</Text>
      </Screen>,
    );
    expect(screen.getByText('Body')).toBeTruthy();
    expect(flat(screen.getByTestId('screen').props.style).backgroundColor).toBe(
      lightColors.surface,
    );
  });
});

describe('OptionButton', () => {
  it('is a radio named by letter and text, and selects on press', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<OptionButton letter="B" text="300 mL" onPress={onPress} />);
    const option = screen.getByRole('radio', { name: 'B. 300 mL' });
    expect(option.props.accessibilityState).toMatchObject({ checked: false, disabled: false });
    await fireEvent.press(option);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows the selected state in navy and reports it as checked', async () => {
    await renderWithTheme(
      <OptionButton letter="B" text="300 mL" state="selected" onPress={jest.fn()} testID="o" />,
    );
    expect(screen.getByRole('radio').props.accessibilityState).toMatchObject({ checked: true });
    expect(flat(screen.getByTestId('o').props.style).backgroundColor).toBe(lightColors.primary);
  });

  it('renders the check icon for a correct answer, not only colour', async () => {
    await renderWithTheme(
      <OptionButton letter="C" text="Rash" state="correct" caption="Correct answer" testID="o" />,
    );
    // The icon is visible; screen readers hear the result in the option's own label instead.
    const icon = screen.getByTestId('o-correct-icon', { includeHiddenElements: true });
    expect(glyphOf(icon)).toBe(glyph('check-circle'));
    expect(flat(icon.props.style).color).toBe(lightColors.success);
    expect(screen.getByRole('radio', { name: 'C. Correct answer Rash Correct' })).toBeTruthy();
  });

  it('renders the cross icon for an incorrect answer, not only colour', async () => {
    await renderWithTheme(
      <OptionButton
        letter="A"
        text="Grapefruit"
        state="incorrect"
        caption="Your answer"
        testID="o"
      />,
    );
    const icon = screen.getByTestId('o-incorrect-icon', { includeHiddenElements: true });
    expect(glyphOf(icon)).toBe(glyph('cancel'));
    expect(flat(icon.props.style).color).toBe(lightColors.error);
    expect(screen.queryByTestId('o-correct-icon', { includeHiddenElements: true })).toBeNull();
    expect(
      screen.getByRole('radio', {
        name: `A. Your answer Grapefruit ${componentStrings.incorrect}`,
      }),
    ).toBeTruthy();
  });

  it('cannot be pressed when disabled or when showing a result', async () => {
    const onPress = jest.fn();
    await renderWithTheme(
      <>
        <OptionButton letter="A" text="One" onPress={onPress} disabled />
        <OptionButton letter="B" text="Two" onPress={onPress} state="correct" />
        <OptionButton letter="C" text="Three" onPress={onPress} state="incorrect" />
      </>,
    );
    for (const option of screen.getAllByRole('radio')) {
      expect(option.props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(option);
    }
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('state views', () => {
  it('LoadingState announces a busy progress indicator with its label', async () => {
    await renderWithTheme(<LoadingState />);
    const loading = screen.getByRole('progressbar', { name: componentStrings.loading });
    expect(loading.props.accessibilityState).toMatchObject({ busy: true });
  });

  it('EmptyState shows its title, message and optional action', async () => {
    const onAction = jest.fn();
    await renderWithTheme(
      <EmptyState message="No attempts" actionLabel="Start" onAction={onAction} />,
    );
    expect(screen.getByRole('header', { name: componentStrings.emptyTitle })).toBeTruthy();
    expect(screen.getByText('No attempts')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Start' }));
    expect(onAction).toHaveBeenCalled();
  });

  it('ErrorState offers a retry, which is not pressable while retrying', async () => {
    const onRetry = jest.fn();
    const { rerender } = await renderWithTheme(<ErrorState onRetry={onRetry} />);
    expect(screen.getByText(componentStrings.errorTitle)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: componentStrings.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    await rerender(
      <Themed>
        <ErrorState onRetry={onRetry} retrying />
      </Themed>,
    );
    await fireEvent.press(screen.getByRole('button', { name: componentStrings.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('OfflineState shows the offline message, with a retry only when given', async () => {
    await renderWithTheme(<OfflineState />);
    expect(screen.getByText(componentStrings.offlineTitle)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('DownloadingState shows the percentage and a labelled progress bar', async () => {
    await renderWithTheme(<DownloadingState progress={0.456} testID="dl" />);
    expect(screen.getByText('46%')).toBeTruthy();
    expect(
      screen.getByRole('progressbar', {
        name: `${componentStrings.downloadingTitle}, ${componentStrings.percent(46)}`,
      }),
    ).toBeTruthy();
  });
});
