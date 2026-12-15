/** Default text for shared components. Screens may pass their own text instead. */
export const componentStrings = {
  loading: 'Loading…',
  emptyTitle: 'Nothing here yet',
  errorTitle: 'Something went wrong',
  errorMessage: 'Please try again.',
  retry: 'Try again',
  offlineTitle: 'You are offline',
  offlineMessage: 'Check your connection. Your answers are saved on this phone.',
  downloadingTitle: 'Downloading',
  /** Spoken percentage, e.g. "45 percent". */
  percent: (value: number) => `${value} percent`,
  correct: 'Correct',
  incorrect: 'Incorrect',
} as const;
