import { useState } from 'react';
import { Modal, Pressable, View } from 'react-native';

import { IconButton, Icon, Text } from '@/components';
import {
  ERROR_DISPLAY,
  INITIAL_CALCULATOR,
  pressKey,
  type CalculatorKey,
  type CalculatorState,
} from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';
import type { ColorTokens } from '@/theme/tokens';

const s = appStrings.calculator;

/*
 * The calculator's value lives in memory only, per attempt, so it is still there when the
 * calculator is closed and opened again during the attempt (PROMPT 012, 7d). It is never saved.
 */
const memory = new Map<string, CalculatorState>();

export function calculatorMemory(attemptId: string): CalculatorState {
  return memory.get(attemptId) ?? INITIAL_CALCULATOR;
}

/** Tests only: forget every calculator value. */
export function resetCalculatorMemory(): void {
  memory.clear();
}

type KeyStyle = 'digit' | 'operator' | 'function' | 'equals';

const ROWS: readonly (readonly (readonly [CalculatorKey, KeyStyle])[])[] = [
  [
    ['C', 'function'],
    ['sign', 'function'],
    ['back', 'function'],
    ['÷', 'operator'],
  ],
  [
    ['7', 'digit'],
    ['8', 'digit'],
    ['9', 'digit'],
    ['×', 'operator'],
  ],
  [
    ['4', 'digit'],
    ['5', 'digit'],
    ['6', 'digit'],
    ['-', 'operator'],
  ],
  [
    ['1', 'digit'],
    ['2', 'digit'],
    ['3', 'digit'],
    ['+', 'operator'],
  ],
  [
    ['0', 'digit'],
    ['.', 'digit'],
    ['=', 'equals'],
  ],
];

const FACE: Partial<Record<CalculatorKey, string>> = { '-': '−', sign: '±' };

const KEY_COLORS: Record<KeyStyle, { bg: keyof ColorTokens; fg: keyof ColorTokens }> = {
  digit: { bg: 'surfaceCard', fg: 'onSurface' },
  operator: { bg: 'primaryContainer', fg: 'primary' },
  function: { bg: 'surface', fg: 'primary' },
  equals: { bg: 'accent', fg: 'onAccent' },
};

const testIdOf = (key: CalculatorKey) =>
  ({ '.': 'dot', '+': 'plus', '-': 'minus', '×': 'times', '÷': 'divide', '=': 'equals' })[
    key as '.'
  ] ?? key;

function Key({
  calcKey,
  style,
  onPress,
}: {
  readonly calcKey: CalculatorKey;
  readonly style: KeyStyle;
  readonly onPress: (key: CalculatorKey) => void;
}) {
  const theme = useTheme();
  const colors = KEY_COLORS[style];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={s.keys[calcKey]}
      onPress={() => onPress(calcKey)}
      testID={`calc-key-${testIdOf(calcKey)}`}
      style={({ pressed }) => ({
        flex: calcKey === '=' ? 2 : 1,
        minHeight: 52,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: theme.radii.default,
        borderWidth: 1,
        borderColor: theme.colors.outline,
        backgroundColor: theme.colors[colors.bg],
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {calcKey === 'back' ? (
        <Icon name="backspace" size={22} color={colors.fg} />
      ) : (
        <Text variant="titleLg" color={colors.fg}>
          {FACE[calcKey] ?? calcKey}
        </Text>
      )}
    </Pressable>
  );
}

export interface CalculatorModalProps {
  readonly attemptId: string;
  readonly visible: boolean;
  readonly onClose: () => void;
}

/** A four-function calculator over the exam (provisional, PROMPT 012). The timer keeps running. */
export function CalculatorModal({ attemptId, visible, onClose }: CalculatorModalProps) {
  const theme = useTheme();
  const [state, setState] = useState(() => calculatorMemory(attemptId));
  const press = (key: CalculatorKey) => {
    const next = pressKey(state, key);
    memory.set(attemptId, next);
    setState(next);
  };
  const shown = state.display === ERROR_DISPLAY ? s.error : state.display;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          backgroundColor: theme.colors.scrim,
        }}
      >
        <View
          testID="calculator"
          style={{
            backgroundColor: theme.colors.surface,
            borderTopLeftRadius: theme.radii.xl,
            borderTopRightRadius: theme.radii.xl,
            padding: theme.spacing.lg,
            gap: theme.spacing.md,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text variant="titleLg" color="primary" style={{ flex: 1 }} accessibilityRole="header">
              {s.title}
            </Text>
            <IconButton icon="close" label={s.close} onPress={onClose} testID="calculator-close" />
          </View>
          <View
            style={{
              backgroundColor: theme.colors.surfaceCard,
              borderRadius: theme.radii.default,
              borderWidth: 1,
              borderColor: theme.colors.outline,
              padding: theme.spacing.lg,
            }}
          >
            <Text
              variant="headlineLg"
              color="primary"
              align="right"
              numberOfLines={1}
              adjustsFontSizeToFit
              accessibilityLabel={`${s.display}: ${shown}`}
              accessibilityLiveRegion="polite"
              style={{ fontVariant: ['tabular-nums'] }}
              testID="calculator-display"
            >
              {shown}
            </Text>
          </View>
          {ROWS.map((row, index) => (
            <View key={index} style={{ flexDirection: 'row', gap: theme.spacing.sm }}>
              {row.map(([key, style]) => (
                <Key key={key} calcKey={key} style={style} onPress={press} />
              ))}
            </View>
          ))}
        </View>
      </View>
    </Modal>
  );
}
