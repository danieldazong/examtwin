import { View } from 'react-native';

import { Badge, Card, Icon, OptionButton, Text, type OptionState } from '@/components';
import type { QuestionOfTheDay } from '@/data/services/practiceService';
import { appStrings } from '@/strings';
import { useTheme } from '@/theme/ThemeProvider';

import { ReportLink } from '../report/ReportLink';

const q = appStrings.qotd;
const p = appStrings.practice;

function optionLook(
  today: QuestionOfTheDay,
  index: number,
): { readonly state: OptionState; readonly caption?: string } {
  const { answer, question } = today;
  if (answer === null) return { state: 'default' };
  const mine = answer.selectedIndex === index;
  if (index === question.correct_index) {
    return { state: 'correct', caption: mine ? p.yourAnswerCorrect : p.correctAnswer };
  }
  if (mine) return { state: 'incorrect', caption: p.yourAnswer };
  return { state: 'default' };
}

/**
 * design/home's Question of the Day card (PROMPT 015, step 4): one question a day. Tapping an
 * option answers it; the result and explanation then show in place, and the card says
 * "Answered today" for the rest of the day. It never counts toward the free daily limit.
 */
export function QuestionOfTheDayCard({
  today,
  onAnswer,
  saveFailed,
  streak = 0,
}: {
  readonly today: QuestionOfTheDay;
  /** The study streak (D57): a "5-day streak" badge from 1 day (PROMPT 017, 4b). */
  readonly streak?: number;
  /** Null when the card cannot be answered here (then the options are not buttons). */
  readonly onAnswer: ((questionId: string, index: number) => void) | null;
  readonly saveFailed: boolean;
}) {
  const theme = useTheme();
  const { question, answer } = today;
  const correctText = question.options[question.correct_index] ?? '';
  const explanation = question.explanation.trim();
  return (
    <Card testID="home-qotd">
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: theme.spacing.sm,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
          <Icon name="lightbulb" size={22} color="primary" />
          <Text variant="titleMd" color="primary" accessibilityRole="header">
            {q.title}
          </Text>
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: theme.spacing.xs,
            flexShrink: 1,
          }}
        >
          {streak > 0 ? (
            <View
              accessible
              accessibilityLabel={appStrings.progress.streakLabel(streak)}
              testID="home-qotd-streak"
            >
              <Badge label={appStrings.progress.streak(streak)} tone="warning" icon="streak" />
            </View>
          ) : null}
          {answer === null ? null : (
            <Badge
              label={q.answeredToday}
              icon="check"
              tone="success"
              testID="home-qotd-answered"
            />
          )}
        </View>
      </View>
      <Text variant="bodyLg" color="onSurface" testID="home-qotd-stem">
        {question.stem}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={q.optionsLabel}
        style={{ gap: theme.spacing.sm }}
      >
        {question.options.map((option, index) => {
          const look = optionLook(today, index);
          return (
            <OptionButton
              key={index}
              letter={String.fromCharCode(65 + index)}
              text={option}
              state={look.state}
              caption={look.caption}
              onPress={
                answer === null && onAnswer !== null
                  ? () => onAnswer(question.id, index)
                  : undefined
              }
              testID={`home-qotd-option-${index}`}
            />
          );
        })}
      </View>
      {saveFailed ? (
        <Text variant="bodyMd" color="error" accessibilityRole="alert" testID="home-qotd-error">
          {q.saveError}
        </Text>
      ) : null}
      {answer === null ? null : (
        <View
          testID="home-qotd-result"
          style={{
            gap: theme.spacing.sm,
            padding: theme.spacing.md,
            borderRadius: theme.radii.md,
            backgroundColor: answer.isCorrect
              ? theme.colors.successContainer
              : theme.colors.errorContainer,
          }}
        >
          <View
            accessible
            accessibilityRole="alert"
            style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}
          >
            <Icon
              name={answer.isCorrect ? 'check' : 'cross'}
              size={22}
              color={answer.isCorrect ? 'success' : 'error'}
              testID={`home-qotd-${answer.isCorrect ? 'correct' : 'incorrect'}-icon`}
            />
            <Text
              variant="labelLg"
              color={answer.isCorrect ? 'onSuccessContainer' : 'onErrorContainer'}
              style={{ flexShrink: 1 }}
              testID="home-qotd-result-text"
            >
              {answer.isCorrect ? q.correct(correctText) : q.incorrect(correctText)}
            </Text>
          </View>
          <Text
            variant="bodyMd"
            color={answer.isCorrect ? 'onSuccessContainer' : 'onErrorContainer'}
            testID="home-qotd-explanation"
          >
            {explanation.length === 0 ? p.noExplanation : explanation}
          </Text>
        </View>
      )}
      {answer === null ? null : (
        <ReportLink examId={question.exam} questionId={question.id} testID="home-qotd-report" />
      )}
    </Card>
  );
}
