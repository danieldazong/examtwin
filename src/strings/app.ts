/**
 * Text for the app shell (PROMPT 010): start-up, tabs, Home header, exam picker and Settings.
 * No exam or field values here: names, counts and disclaimers come from the configs.
 */

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

export const appStrings = {
  brandName: 'ExamTwin',

  startup: {
    loading: 'Starting…',
    fatalTitle: 'The app cannot start',
    fatalMessage:
      'This version of the app has a problem with its built-in settings. Please update the app from the store.',
    databaseTitle: 'Your saved data could not be opened',
    databaseMessage:
      'Something went wrong while opening the data saved on this phone. Nothing has been deleted. Please try again.',
    retry: 'Try again',
    devDetailsTitle: 'Developer details (development builds only)',
  },

  tabs: {
    home: 'Home',
    exams: 'Exams',
    practice: 'Practice',
    flashcards: 'Flashcards',
    progress: 'Progress',
  },

  placeholders: {
    message: 'This part of the app is still being built.',
    home: 'Your study plan will appear here',
    exams: 'Your timed simulations will appear here',
    practice: 'Practice by topic will appear here',
    flashcards: 'Your flashcards will appear here',
    progress: 'Your progress will appear here',
  },

  home: {
    examPillLabel: (shortName: string) => `Current exam: ${shortName}. Change exam`,
    settings: 'Settings',
    countdownToday: 'Exam today',
    countdownDays: (days: number) =>
      plural(days, '1 day to your exam', `${days} days to your exam`),
  },

  picker: {
    title: 'Which exam are you studying for?',
    intro:
      'We will tailor your practice simulations, flashcards, and readiness score to your exam blueprint.',
    examsLabel: 'Available exams',
    selected: 'Selected',
    examTitle: (shortName: string, fullName: string) => `${shortName} · ${fullName}`,
    questions: (count: number) => plural(count, '1 question', `${count} questions`),
    minutes: (count: number) => `${count} min`,
    domains: (count: number) => plural(count, '1 domain', `${count} domains`),
    dateTitle: 'When is your exam?',
    optional: 'Optional',
    chooseDate: 'Choose a date',
    changeDate: (formatted: string) => `Exam date: ${formatted}. Change date`,
    clearDate: 'Clear date',
    daysAway: (days: number) =>
      days === 0 ? 'Your exam is today.' : plural(days, '1 day away.', `${days} days away.`),
    pastDate: 'Choose today or a later date.',
    continue: 'Continue',
    back: 'Back',
    saveFailed: 'Your choice could not be saved. Please try again.',
  },

  settings: {
    title: 'Settings',
    back: 'Back',
    examSection: 'Exam',
    currentExam: 'Current exam',
    examDate: 'Exam date',
    noExamDate: 'Not set',
    clearExamDate: 'Clear exam date',
    noCurrentExam: 'No exam chosen',
    saveFailed: 'The change could not be saved. Please try again.',
    aboutSection: 'About',
    appName: 'App',
    version: 'Version',
    disclaimerTitle: 'Disclaimer',
    developerSection: 'Developer',
    diagnostics: 'Diagnostics',
    componentGallery: 'Component gallery',
    resetLocalData: 'Reset local data',
    resetTitle: 'Reset local data?',
    resetMessage:
      'This deletes everything saved on this phone: your exam choice, exam date and all attempts. It cannot be undone. The app then starts again as if newly installed.',
    resetConfirm: 'Delete local data',
    resetCancel: 'Cancel',
    resetting: 'Deleting local data',
    resetFailed: 'Local data could not be deleted. Please try again.',
    loadDevContent: 'Load development content',
    removeDevContent: 'Remove development content',
    devContentLoaded: (questions: number, forms: number) =>
      `Loaded ${plural(questions, '1 question', `${questions} questions`)} and ${plural(forms, '1 form', `${forms} forms`)}`,
    devContentRemoved: (questions: number, forms: number, attempts: number) =>
      `Removed ${plural(questions, '1 question', `${questions} questions`)}, ${plural(forms, '1 form', `${forms} forms`)} and ${plural(attempts, '1 attempt', `${attempts} attempts`)}`,
    removeDevTitle: 'Remove development content?',
    removeDevMessage:
      'This deletes the draft development questions, their simulation and every attempt on it. Your exam choice and date are kept.',
    removeDevConfirm: 'Remove development content',
    removeDevCancel: 'Cancel',
    devContentErrors: {
      not_development_build: 'Development content is only available in development builds.',
      not_bundled:
        'This build does not include development content. Set EXPO_PUBLIC_DEV_CONTENT=1 and restart Metro with a cleared cache (npx expo start -c).',
      invalid_bundle: 'The development content in this build is not valid. Nothing was loaded.',
      invalid_content: 'The development content did not pass validation. Nothing was loaded.',
      storage_error: 'The database rejected the change. Nothing was changed.',
    },
  },
} as const;
