import { useState } from 'react';
import { Pressable, View, type LayoutChangeEvent } from 'react-native';

import { Icon, Text, type IconName } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import {
  estimateFooterMode,
  fitFooterMode,
  type FooterMode,
  type FooterSizes,
  type FooterTextWidths,
} from './footerFit';

const s = appStrings.exam;

/*
 * The question screen's footer (design/exam_question): Previous, the Calculator and Review tabs,
 * Next. Sized as the design sizes them (not the larger standard Button), with Previous and Next
 * sharing the free width. On narrow phones or with large text it drops visible text, never
 * controls: first the Calculator and Review labels (their accessibility labels stay), then the
 * decorative chevrons on Previous and Next (the words stay).
 *
 * PROMPT 014: what fits is measured on the device (onLayout): the row's width and the real width
 * of each word, from hidden copies drawn with the same text styles (footerFit.ts). Until both
 * are measured, the first render uses the PROMPT 012.2 calculated widths, which are right at the
 * default text size, so the footer does not visibly change when the measurement arrives.
 */

const NAV_ICON = 22;
const TOOL_ICON = 20;
const BORDER = 1;

type TextKey = keyof FooterTextWidths;
const TEXT_KEYS: readonly TextKey[] = ['previous', 'next', 'calculator', 'review'];

/** Hidden copies of the four words, drawn with the footer's text styles to measure them. */
function WordProbes({ onMeasure }: { readonly onMeasure: (key: TextKey, width: number) => void }) {
  const words: Record<TextKey, { text: string; variant: 'labelMd' | 'labelSm' }> = {
    previous: { text: s.previous, variant: 'labelMd' },
    next: { text: s.next, variant: 'labelMd' },
    calculator: { text: s.calculator, variant: 'labelSm' },
    review: { text: s.review, variant: 'labelSm' },
  };
  return (
    <View
      testID="exam-footer-probes"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: 0, top: 0, opacity: 0, alignItems: 'flex-start' }}
    >
      {TEXT_KEYS.map((key) => (
        <Text
          key={key}
          variant={words[key].variant}
          numberOfLines={1}
          onLayout={(event: LayoutChangeEvent) => onMeasure(key, event.nativeEvent.layout.width)}
          testID={`exam-footer-probe-${key}`}
        >
          {words[key].text}
        </Text>
      ))}
    </View>
  );
}

interface Measured {
  readonly row: number | null;
  readonly texts: Partial<Record<TextKey, number>>;
}

function measuredTexts(texts: Measured['texts']): FooterTextWidths | null {
  const { previous, next, calculator, review } = texts;
  if (previous === undefined || next === undefined) return null;
  if (calculator === undefined || review === undefined) return null;
  return { previous, next, calculator, review };
}

function NavButton({
  label,
  icon,
  iconAfter,
  tone,
  showIcon,
  disabled = false,
  onPress,
  testID,
}: {
  readonly label: string;
  readonly icon: IconName;
  readonly iconAfter: boolean;
  readonly tone: 'outline' | 'accent';
  readonly showIcon: boolean;
  readonly disabled?: boolean;
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const theme = useTheme();
  const foreground = tone === 'accent' ? 'onAccent' : 'onSurface';
  const glyph = showIcon ? (
    <Icon name={icon} size={NAV_ICON} color={foreground} testID={`${testID}-icon`} />
  ) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        {
          flex: 1,
          minHeight: theme.layout.minTouchTarget,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: theme.spacing.xs,
          paddingHorizontal: theme.spacing.sm,
          borderRadius: theme.radii.default,
          borderWidth: BORDER,
          borderColor: tone === 'accent' ? theme.colors.accent : theme.colors.outline,
          backgroundColor: tone === 'accent' ? theme.colors.accent : theme.colors.surface,
        },
        disabled ? { opacity: theme.layout.disabledOpacity } : null,
        pressed ? { opacity: 0.9 } : null,
      ]}
    >
      {iconAfter ? null : glyph}
      {/* A safety net for very large text sizes: shrink rather than spill past the button. */}
      <Text
        variant="labelMd"
        color={foreground}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
      >
        {label}
      </Text>
      {iconAfter ? glyph : null}
    </Pressable>
  );
}

function ToolTab({
  icon,
  label,
  accessibilityLabel,
  showLabel,
  onPress,
  testID,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly accessibilityLabel: string;
  readonly showLabel: boolean;
  readonly onPress: () => void;
  readonly testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      testID={testID}
      style={{
        minWidth: theme.layout.minTouchTarget,
        minHeight: theme.layout.minTouchTarget,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: theme.spacing.sm,
        borderRadius: theme.radii.default,
        borderWidth: BORDER,
        borderColor: theme.colors.outline,
        backgroundColor: theme.colors.surface,
      }}
    >
      <Icon name={icon} size={TOOL_ICON} color="primary" />
      {showLabel ? (
        <Text variant="labelSm" color="primary" numberOfLines={1} testID={`${testID}-label`}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

export interface ExamFooterProps {
  /** The window width in points (useWindowDimensions): the first render's estimate only. */
  readonly width: number;
  readonly calculatorAllowed: boolean;
  readonly previousDisabled: boolean;
  readonly onPrevious: () => void;
  readonly onCalculator: () => void;
  readonly onReview: () => void;
  readonly onNext: () => void;
}

export function ExamFooter({
  width,
  calculatorAllowed,
  previousDisabled,
  onPrevious,
  onCalculator,
  onReview,
  onNext,
}: ExamFooterProps) {
  const theme = useTheme();
  const [measured, setMeasured] = useState<Measured>({ row: null, texts: {} });
  const sizes: FooterSizes = {
    gap: theme.spacing.sm,
    navPaddingX: theme.spacing.sm,
    navIconGap: theme.spacing.xs,
    navIcon: NAV_ICON,
    toolPaddingX: theme.spacing.sm,
    toolIcon: TOOL_ICON,
    toolMinWidth: theme.layout.minTouchTarget,
    border: BORDER,
  };
  const texts = measuredTexts(measured.texts);
  const mode: FooterMode =
    measured.row === null || texts === null
      ? estimateFooterMode(width)
      : fitFooterMode(measured.row, texts, calculatorAllowed, sizes);

  // Only a changed width causes a new render, so layout passes do not loop.
  const onRowLayout = (event: LayoutChangeEvent) => {
    const available = event.nativeEvent.layout.width - 2 * theme.spacing.pageMargin;
    setMeasured((m) => (m.row === available ? m : { ...m, row: available }));
  };
  const onMeasure = (key: TextKey, textWidth: number) =>
    setMeasured((m) =>
      m.texts[key] === textWidth ? m : { ...m, texts: { ...m.texts, [key]: textWidth } },
    );

  return (
    <View
      testID="exam-footer"
      onLayout={onRowLayout}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        paddingHorizontal: theme.spacing.pageMargin,
        paddingVertical: theme.spacing.md,
        backgroundColor: theme.colors.surfaceCard,
        borderTopWidth: 1,
        borderTopColor: theme.colors.outline,
      }}
    >
      <NavButton
        label={s.previous}
        icon="chevron-left"
        iconAfter={false}
        tone="outline"
        showIcon={mode.navIcons}
        disabled={previousDisabled}
        onPress={onPrevious}
        testID="exam-previous"
      />
      <View testID="exam-tools" style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
        {calculatorAllowed ? (
          <ToolTab
            icon="calculator"
            label={s.calculator}
            accessibilityLabel={s.calculatorLabel}
            showLabel={mode.toolLabels}
            onPress={onCalculator}
            testID="exam-calculator"
          />
        ) : null}
        <ToolTab
          icon="review-grid"
          label={s.review}
          accessibilityLabel={s.reviewLabel}
          showLabel={mode.toolLabels}
          onPress={onReview}
          testID="exam-review"
        />
      </View>
      <NavButton
        label={s.next}
        icon="chevron-right"
        iconAfter
        tone="accent"
        showIcon={mode.navIcons}
        onPress={onNext}
        testID="exam-next"
      />
      <WordProbes onMeasure={onMeasure} />
    </View>
  );
}
