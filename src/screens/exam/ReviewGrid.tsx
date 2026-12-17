import { memo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { Button, Card, Icon, IconButton, Text } from '@/components';
import { getProgress, type ExamSession } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

const s = appStrings.grid;

export type GridFilter = 'all' | 'unanswered' | 'flagged';
const FILTERS: readonly GridFilter[] = ['all', 'unanswered', 'flagged'];

const CELL = 44;
const COLUMNS = 6;

/**
 * One question circle (design/review_grid). Answered: navy with white number. Unanswered: white
 * with a DASHED border (a second cue besides colour, D28) and grey number. Flagged: a yellow flag
 * badge over either. Current: a navy ring around it.
 */
const Cell = memo(function Cell({
  position,
  answered,
  flagged,
  current,
  onOpen,
}: {
  readonly position: number;
  readonly answered: boolean;
  readonly flagged: boolean;
  readonly current: boolean;
  readonly onOpen: (position: number) => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={s.cellLabel(position, answered, flagged, current)}
      onPress={() => onOpen(position)}
      testID={`grid-cell-${position}`}
      style={({ pressed }) => ({ width: CELL, height: CELL, opacity: pressed ? 0.8 : 1 })}
    >
      {current ? (
        <View
          pointerEvents="none"
          testID={`grid-cell-${position}-current`}
          style={{
            position: 'absolute',
            top: -4,
            left: -4,
            right: -4,
            bottom: -4,
            borderRadius: theme.radii.full,
            borderWidth: 2,
            borderColor: theme.colors.primary,
          }}
        />
      ) : null}
      <View
        testID={`grid-cell-${position}-circle`}
        style={{
          width: CELL,
          height: CELL,
          borderRadius: theme.radii.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: answered ? theme.colors.primary : theme.colors.surfaceCard,
          borderWidth: answered ? 0 : 2,
          borderStyle: answered ? 'solid' : 'dashed',
          borderColor: answered ? undefined : theme.colors.outlineStrong,
        }}
      >
        <Text variant="monoMd" color={answered ? 'onPrimary' : 'onSurfaceVariant'}>
          {position}
        </Text>
      </View>
      {flagged ? (
        <View
          testID={`grid-cell-${position}-flag`}
          style={{
            position: 'absolute',
            top: -4,
            right: -4,
            width: 20,
            height: 20,
            borderRadius: theme.radii.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: theme.colors.accent,
          }}
        >
          <Icon name="flag-filled" size={13} color="onAccent" />
        </View>
      ) : null}
    </Pressable>
  );
});

function LegendItem({
  kind,
  label,
}: {
  readonly kind: 'answered' | 'unanswered' | 'flagged';
  readonly label: string;
}) {
  const theme = useTheme();
  const circle = {
    answered: { bg: theme.colors.primary, border: 0, style: 'solid' as const },
    unanswered: { bg: theme.colors.surfaceCard, border: 2, style: 'dashed' as const },
    flagged: { bg: theme.colors.accent, border: 0, style: 'solid' as const },
  }[kind];
  return (
    <View
      testID={`grid-legend-${kind}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: theme.radii.full,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: circle.bg,
          borderWidth: circle.border,
          borderStyle: circle.style,
          borderColor: theme.colors.outlineStrong,
        }}
      >
        {kind === 'answered' ? <Icon name="check" size={14} color="onPrimary" /> : null}
        {kind === 'unanswered' ? (
          <Icon name="unanswered" size={14} color="onSurfaceVariant" />
        ) : null}
        {kind === 'flagged' ? <Icon name="flag-filled" size={13} color="onAccent" /> : null}
      </View>
      <Text variant="labelSm" color="onSurfaceVariant">
        {label}
      </Text>
    </View>
  );
}

function FilterChip({
  filter,
  selected,
  onPress,
}: {
  readonly filter: GridFilter;
  readonly selected: boolean;
  readonly onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      testID={`grid-filter-${filter}`}
      style={{
        minHeight: theme.layout.minTouchTarget,
        paddingHorizontal: theme.spacing.md,
        justifyContent: 'center',
        borderRadius: theme.radii.full,
        borderWidth: 1,
        borderColor: selected ? theme.colors.primary : theme.colors.outline,
        backgroundColor: selected ? theme.colors.primary : theme.colors.surfaceCard,
      }}
    >
      <Text variant="labelMd" color={selected ? 'onPrimary' : 'primary'}>
        {s.filters[filter]}
      </Text>
    </Pressable>
  );
}

export interface ReviewGridProps {
  readonly session: ExamSession;
  readonly currentPosition: number;
  readonly timer: ReactNode;
  readonly onBack: () => void;
  readonly onOpen: (position: number) => void;
  readonly onSubmit: () => void;
}

/** The review grid (design/review_grid): every question by number, counts, filters and Submit. */
export function ReviewGrid({
  session,
  currentPosition,
  timer,
  onBack,
  onOpen,
  onSubmit,
}: ReviewGridProps) {
  const theme = useTheme();
  const [filter, setFilter] = useState<GridFilter>('all');
  const progress = getProgress(session);
  const answered = new Set(progress.answeredPositions);
  const flagged = new Set(progress.flaggedPositions);
  const visible = session.items
    .map((item) => item.position)
    .filter((position) =>
      filter === 'all'
        ? true
        : filter === 'unanswered'
          ? !answered.has(position)
          : flagged.has(position),
    );
  return (
    <View style={{ flex: 1 }} testID="review-grid">
      <View
        style={{
          paddingHorizontal: theme.spacing.pageMargin,
          paddingVertical: theme.spacing.sm,
          gap: theme.spacing.md,
          backgroundColor: theme.colors.surfaceCard,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.outline,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
          <IconButton icon="back" label={s.backToQuestion} onPress={onBack} testID="grid-back" />
          <Text variant="titleLg" color="primary" accessibilityRole="header" style={{ flex: 1 }}>
            {s.title}
          </Text>
          {timer}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.lg }}>
          <LegendItem kind="answered" label={s.answered} />
          <LegendItem kind="unanswered" label={s.unanswered} />
          <LegendItem kind="flagged" label={s.flagged} />
        </View>
        <View
          accessibilityLabel={s.filterLabel}
          style={{ flexDirection: 'row', gap: theme.spacing.sm }}
        >
          {FILTERS.map((f) => (
            <FilterChip key={f} filter={f} selected={filter === f} onPress={() => setFilter(f)} />
          ))}
        </View>
      </View>
      <ScrollView contentContainerStyle={{ padding: theme.spacing.pageMargin }}>
        <Card>
          {visible.length === 0 ? (
            <Text variant="bodyMd" color="onSurfaceVariant" testID="grid-empty">
              {s.emptyFilter}
            </Text>
          ) : (
            <View
              accessibilityLabel={s.gridLabel(session.items.length)}
              testID="grid-cells"
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'flex-start',
                rowGap: theme.spacing.sm,
              }}
            >
              {visible.map((position) => (
                <View key={position} style={{ width: `${100 / COLUMNS}%`, alignItems: 'center' }}>
                  <Cell
                    position={position}
                    answered={answered.has(position)}
                    flagged={flagged.has(position)}
                    current={position === currentPosition}
                    onOpen={onOpen}
                  />
                </View>
              ))}
            </View>
          )}
        </Card>
      </ScrollView>
      <View
        style={{
          padding: theme.spacing.pageMargin,
          gap: theme.spacing.sm,
          backgroundColor: theme.colors.surfaceCard,
          borderTopWidth: 1,
          borderTopColor: theme.colors.outline,
        }}
      >
        <Text variant="labelMd" color="onSurfaceVariant" align="center" testID="grid-counts">
          {s.counts(progress.answered, progress.unanswered, progress.flagged)}
        </Text>
        <Button label={s.submit} fullWidth onPress={onSubmit} testID="grid-submit" />
      </View>
    </View>
  );
}
