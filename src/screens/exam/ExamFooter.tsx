import { Pressable, View } from 'react-native';

import { Icon, Text, type IconName } from '@/components';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const s = appStrings.exam;

/*
 * The question screen's footer (design/exam_question): Previous, the Calculator and Review tabs,
 * Next. Sized as the design sizes them (not the larger standard Button), with Previous and Next
 * sharing the free width. On narrow phones it drops visible text, never controls (PROMPT 012.2):
 * - from TOOL_LABELS_MIN_WIDTH up: everything shows;
 * - below it: Calculator and Review show their icons only (their accessibility labels stay);
 * - below NAV_ICONS_MIN_WIDTH: Previous and Next also hide their decorative chevrons (the words
 *   stay).
 * The widths were calculated from the bundled fonts (test/app/examFooter.test.tsx).
 */
export const TOOL_LABELS_MIN_WIDTH = 390;
export const NAV_ICONS_MIN_WIDTH = 360;

export interface FooterMode {
  readonly toolLabels: boolean;
  readonly navIcons: boolean;
}

export function footerMode(windowWidth: number): FooterMode {
  return {
    toolLabels: windowWidth >= TOOL_LABELS_MIN_WIDTH,
    navIcons: windowWidth >= NAV_ICONS_MIN_WIDTH,
  };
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
    <Icon name={icon} size={22} color={foreground} testID={`${testID}-icon`} />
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
          borderWidth: 1,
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
        borderWidth: 1,
        borderColor: theme.colors.outline,
        backgroundColor: theme.colors.surface,
      }}
    >
      <Icon name={icon} size={20} color="primary" />
      {showLabel ? (
        <Text variant="labelSm" color="primary" numberOfLines={1} testID={`${testID}-label`}>
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

export interface ExamFooterProps {
  /** The window width in points (useWindowDimensions). */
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
  const mode = footerMode(width);
  return (
    <View
      testID="exam-footer"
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
    </View>
  );
}
