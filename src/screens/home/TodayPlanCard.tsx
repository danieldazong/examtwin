import { Pressable, StyleSheet, View } from 'react-native';

import type { ExamConfig } from '@/config/schemas/examConfig';
import { Button, Card, Icon, ProgressRing, Text } from '@/components';
import type { PlanItem } from '@/engine';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { planItemText, type TodayPlan } from './todayPlanData';

const t = appStrings.home.plan;

/** One item: an open circle, or a tick with "Done" in words (never colour alone). */
function PlanItemRow({
  exam,
  item,
  index,
  onOpen,
}: {
  readonly exam: ExamConfig;
  readonly item: PlanItem;
  readonly index: number;
  readonly onOpen: (item: PlanItem) => void;
}) {
  const theme = useTheme();
  const text = planItemText(exam, item);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t.itemLabel(text, item.done)}
      onPress={() => onOpen(item)}
      testID={`home-plan-item-${index}`}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.spacing.sm,
        paddingVertical: theme.spacing.sm,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Icon
        name={item.done ? 'check' : 'unanswered'}
        size={22}
        color={item.done ? 'success' : 'onSurfaceVariant'}
      />
      <Text variant="bodyMd" color="onSurface" style={{ flex: 1 }}>
        {text}
      </Text>
      {item.done ? (
        <Text variant="labelMd" color="success" testID={`home-plan-item-${index}-done`}>
          {t.done}
        </Text>
      ) : null}
      <Icon name="chevron-right" size={22} color="onSurfaceVariant" />
    </Pressable>
  );
}

/** What the exam date means for the plan: the design's subtitle, a link to set one, or a note. */
function DateLine({
  plan,
  onOpenSettings,
}: {
  readonly plan: TodayPlan;
  readonly onOpenSettings: () => void;
}) {
  switch (plan.examDate.kind) {
    case 'upcoming':
      return (
        <Text variant="bodySm" color="onSurfaceVariant">
          {t.basedOnDate}
        </Text>
      );
    case 'past':
      return (
        <Text variant="bodySm" color="onSurfaceVariant" testID="home-plan-date-passed">
          {t.datePassed}
        </Text>
      );
    case 'none':
      return (
        <View style={{ alignItems: 'flex-start' }}>
          <Button
            label={t.setDate}
            variant="text"
            size="sm"
            onPress={onOpenSettings}
            testID="home-plan-set-date"
          />
        </View>
      );
  }
}

/**
 * design/home's Today's plan card (PROMPT 018, F13, D59): the ring and "x of y done", the exam
 * date line, then the items in order. Each item opens where it is done.
 */
export function TodayPlanCard({
  exam,
  plan,
  onOpen,
  onOpenSettings,
  onGoToQotd,
}: {
  readonly exam: ExamConfig;
  readonly plan: TodayPlan;
  readonly onOpen: (item: PlanItem) => void;
  readonly onOpenSettings: () => void;
  /** Scrolls to the Question of the Day card (D60). */
  readonly onGoToQotd: () => void;
}) {
  const theme = useTheme();
  const total = plan.items.length;
  const percent = total === 0 ? 0 : Math.floor((plan.done * 200 + total) / (total * 2));
  return (
    <Card testID="home-plan">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg }}>
        <ProgressRing
          value={total === 0 ? 0 : plan.done / total}
          label={t.ringLabel(plan.done, total)}
          tone="accent"
          size={64}
          strokeWidth={6}
          testID="home-plan-ring"
        >
          <Text variant="monoSm" color="primary">
            {t.ringValue(percent)}
          </Text>
        </ProgressRing>
        <View style={{ flex: 1, minWidth: 0, gap: theme.spacing.xs }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: theme.spacing.sm,
            }}
          >
            <Text variant="titleMd" color="primary" accessibilityRole="header">
              {t.title}
            </Text>
            <Text variant="labelMd" color="primary" tabular testID="home-plan-count">
              {t.doneCount(plan.done, total)}
            </Text>
          </View>
          <DateLine plan={plan} onOpenSettings={onOpenSettings} />
        </View>
      </View>
      <View
        style={{
          paddingTop: theme.spacing.xs,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.outline,
        }}
      >
        {plan.items.map((item, index) => (
          <PlanItemRow key={item.kind} exam={exam} item={item} index={index} onOpen={onOpen} />
        ))}
      </View>
      {plan.qotdWaiting ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Button
            label={t.qotdWaiting}
            variant="text"
            size="sm"
            onPress={onGoToQotd}
            testID="home-plan-qotd"
          />
        </View>
      ) : null}
    </Card>
  );
}
