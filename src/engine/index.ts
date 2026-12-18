/**
 * Public API of the exam engine. Pure TypeScript: no React, React Native, Expo, SQLite or
 * Supabase, and no clock or randomness (time is always passed in as `now`, epoch ms).
 */
export {
  validateExamForm,
  type ExamFormError,
  type ExamFormErrorCode,
  type ExamFormValidation,
  type QuestionLookup,
} from './forms';
export {
  abandon,
  clearAnswer,
  getProgress,
  isValidTime,
  MS_PER_MINUTE,
  selectAnswer,
  SESSION_SCHEMA_VERSION,
  SESSION_STATUSES,
  startSession,
  submit,
  toggleFlag,
  type ExamSession,
  type SessionAnswer,
  type SessionError,
  type SessionErrorCode,
  type SessionItem,
  type SessionProgress,
  type SessionResult,
  type SessionStatus,
  type StartSessionInput,
} from './session';
export {
  DEFAULT_TIME_WARNING_MINUTES,
  isExpired,
  remainingMs,
  shouldAutoSubmit,
  timeWarning,
} from './timer';
export {
  isPlainJson,
  restoreSession,
  storedSessionSchema,
  type RestoreError,
  type RestoreErrorCode,
  type RestoreResult,
  type RestoreSessionInput,
} from './persistence';
export {
  pctTenths,
  percent,
  readinessFor,
  scoreSession,
  type DomainScore,
  type Readiness,
  type ReviewRow,
  type ScoreReport,
  type ScoringError,
  type ScoringErrorCode,
  type ScoringResult,
  type SubtopicScore,
} from './scoring';
export { examFormSchema, type ExamForm, type ExamFormItem } from '@/config/schemas/examForm';
export {
  ERROR_DISPLAY,
  formatNumber,
  INITIAL_CALCULATOR,
  MAX_SIGNIFICANT_DIGITS,
  pressKey,
  pressKeys,
  type CalculatorKey,
  type CalculatorOperator,
  type CalculatorState,
} from './calculator';
export {
  hashString,
  NOT_SEEN_WINDOW_DAYS,
  orderPracticeQuestions,
  pickQuestionOfTheDay,
  practiceTier,
  seededRandom,
  seededShuffle,
  type PracticeTier,
  type QuestionHistory,
} from './practice';
export {
  addDays,
  cardState,
  deckCounts,
  deriveProgress,
  FLASHCARD_RATINGS,
  intervalDays,
  isDue,
  LEITNER_INTERVAL_DAYS,
  LEITNER_MAX_BOX,
  MASTERED_FROM_BOX,
  nextBox,
  pickStudyCards,
  STUDY_SESSION_SIZE,
  type CardProgress,
  type CardReview,
  type CardState,
  type DeckCounts,
  type FlashcardRating,
  type LocalDateOf,
} from './leitner';
export {
  ACTIVITY_DAYS,
  lastDays,
  MASTERY_MIN_ANSWERED,
  MASTERY_WINDOW_DAYS,
  masteryOf,
  masteryWindowStart,
  streakDays,
  TREND_SIMULATIONS,
  type Mastery,
} from './progress';
