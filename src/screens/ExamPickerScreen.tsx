import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useServices } from '@/bootstrap/ServicesContext';
import { Badge, Button, Card, Icon, IconButton, Screen, Text } from '@/components';
import type { IconName } from '@/components';
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { FieldBrandIcon } from '@/config/schemas/fieldConfig';
import { daysUntil } from '@/lib/dates';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { ExamDateField } from './ExamDateField';
import { useCurrentExam } from './useCurrentExam';

const p = appStrings.picker;

const BRAND_ICONS: Record<FieldBrandIcon, IconName> = { pharmacy: 'brand-pharmacy' };

function Fact({ icon, text }: { readonly icon: IconName; readonly text: string }) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs }}>
      <Icon name={icon} size={14} color="primary" />
      <Text variant="bodySm" color="onSurfaceVariant">
        {text}
      </Text>
    </View>
  );
}

/** One exam card (design/exam_picker). Selected: accent border plus badge and tick (D28 rule). */
function ExamCard({
  exam,
  selected,
  onSelect,
}: {
  readonly exam: ExamConfig;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const theme = useTheme();
  const title = p.examTitle(exam.name, exam.fullName);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${title}, ${exam.examBody}`}
      onPress={onSelect}
      testID={`exam-card-${exam.id}`}
      style={[
        theme.elevation.card,
        {
          backgroundColor: theme.colors.surfaceCard,
          borderWidth: selected ? 2 : 1,
          borderColor: selected ? theme.colors.accent : theme.colors.outline,
          borderRadius: theme.radii.md,
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
        },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md }}>
        <View style={{ flex: 1, gap: theme.spacing.xs }}>
          {selected ? (
            <View style={{ flexDirection: 'row' }}>
              <Badge label={p.selected} tone="accent" />
            </View>
          ) : null}
          <Text variant="titleLg" color="primary">
            {title}
          </Text>
          <Text variant="bodySm" color="onSurfaceVariant">
            {exam.examBody}
          </Text>
        </View>
        {selected ? <Icon name="check" size={26} color="primary" /> : null}
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: theme.spacing.md,
          paddingTop: theme.spacing.sm,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.outline,
        }}
      >
        <Fact icon="practice" text={p.questions(exam.totalQuestions)} />
        <Fact icon="clock" text={p.minutes(exam.minutes)} />
        <Fact icon="domains" text={p.domains(exam.domains.length)} />
      </View>
    </Pressable>
  );
}

export interface ExamPickerScreenProps {
  /** first-run: after Continue go to the tabs; change: pre-select the current exam and go back. */
  readonly mode: 'first-run' | 'change';
  readonly onDone: () => void;
  /** Change mode only: leave without saving. */
  readonly onBack?: () => void;
}

/**
 * Exam picker (S16, design/exam_picker). Lists the exams of the active field (coming-soon exams
 * are not shown in v1, D31), with an optional exam date. Continue saves both.
 */
export function ExamPickerScreen({ mode, onDone, onBack }: ExamPickerScreenProps) {
  const theme = useTheme();
  const { exams, field, userExams, clock } = useServices();
  const { current } = useCurrentExam();
  const only = exams.length === 1 ? exams[0] : undefined;
  const initialId = current?.config.id ?? only?.id ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(initialId);
  const [examDate, setExamDate] = useState<string | null>(current?.examDate ?? null);
  const [saveError, setSaveError] = useState(false);
  const [saving, setSaving] = useState(false);

  const select = (examId: string) => {
    setSelectedId(examId);
    // The date belongs to an exam: keep the current exam's date, start empty for another one.
    setExamDate(examId === current?.config.id ? current.examDate : null);
  };

  const save = () => {
    if (selectedId === null) return;
    setSaving(true);
    const now = clock();
    const setCurrent = userExams.setCurrentExam(selectedId, now);
    const setDate = setCurrent.ok ? userExams.setExamDate(selectedId, examDate, now) : setCurrent;
    setSaving(false);
    if (!setDate.ok) {
      setSaveError(true);
      return;
    }
    onDone();
  };

  const days = examDate === null ? null : daysUntil(examDate, clock());

  return (
    <Screen scroll testID={`exam-picker-${mode}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
        {onBack === undefined ? null : (
          <IconButton icon="back" label={p.back} onPress={onBack} testID="exam-picker-back" />
        )}
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: theme.radii.sm,
            backgroundColor: theme.colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={BRAND_ICONS[field.brandIcon]} size={20} color="onPrimary" />
        </View>
        <Text variant="titleMd" color="primary">
          {appStrings.brandName}
        </Text>
      </View>

      <View style={{ gap: theme.spacing.xs }}>
        <Text variant="headlineLg" color="primary" accessibilityRole="header">
          {p.title}
        </Text>
        <Text variant="bodyMd" color="onSurfaceVariant">
          {p.intro}
        </Text>
      </View>

      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={p.examsLabel}
        style={{ gap: theme.spacing.md }}
      >
        {exams.map((exam) => (
          <ExamCard
            key={exam.id}
            exam={exam}
            selected={exam.id === selectedId}
            onSelect={() => select(exam.id)}
          />
        ))}
      </View>

      <Card>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Text variant="titleMd">{p.dateTitle}</Text>
          <Text variant="labelSm" color="onSurfaceVariant">
            {p.optional}
          </Text>
        </View>
        <ExamDateField value={examDate} onChange={setExamDate} clock={clock} testID="picker-date" />
        {days === null || days < 0 ? null : (
          <Text variant="bodySm" color="onSurfaceVariant" testID="picker-days-away">
            {p.daysAway(days)}
          </Text>
        )}
      </Card>

      {saveError ? (
        <Text variant="bodySm" color="error" accessibilityRole="alert">
          {p.saveFailed}
        </Text>
      ) : null}
      <Button
        label={p.continue}
        trailingIcon="arrow-forward"
        onPress={save}
        disabled={selectedId === null}
        loading={saving}
        fullWidth
        testID="exam-picker-continue"
      />
    </Screen>
  );
}
