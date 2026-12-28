/**
 * Text for the app shell (PROMPT 010): start-up, tabs, Home header, exam picker and Settings.
 * No exam or field values here: names, counts and disclaimers come from the configs.
 */

/** Counts of the user's own progress (PROMPT 022). */
interface ProgressCounts {
  readonly simulations: number;
  readonly answers: number;
  readonly reviews: number;
  readonly cards: number;
}

/** "3 simulations, 1 answer, 0 flashcard reviews" */
function progressText({ simulations, answers, reviews }: ProgressCounts): string {
  return [
    plural(simulations, '1 simulation', `${simulations} simulations`),
    plural(answers, '1 answer', `${answers} answers`),
    plural(reviews, '1 flashcard review', `${reviews} flashcard reviews`),
  ].join(', ');
}

/** D81: "1 simulation, 2 answers, 1 card", leaving out what there is none of. */
function nonZeroText({ simulations, answers, reviews, cards }: ProgressCounts): string {
  return [
    [simulations, '1 simulation', `${simulations} simulations`] as const,
    [answers, '1 answer', `${answers} answers`] as const,
    [reviews, '1 flashcard review', `${reviews} flashcard reviews`] as const,
    [cards, '1 card', `${cards} cards`] as const,
  ]
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => plural(count, one, many))
    .join(', ');
}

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
    flashcards: 'Your flashcards will appear here',
    progress: 'Your progress will appear here',
  },

  home: {
    examPillLabel: (shortName: string) => `Current exam: ${shortName}. Change exam`,
    settings: 'Settings',
    countdownToday: 'Exam today',
    countdownDays: (days: number) =>
      plural(days, '1 day to your exam', `${days} days to your exam`),
    activeExam: 'Active timed exam',
    readinessTitle: 'Estimated readiness',
    target: (percent: number) => `Target ${percent}%`,
    basedOn: (count: number) =>
      plural(count, 'Based on 1 simulation', `Based on your last ${count} simulations`),
    readinessLabel: (label: string, percent: string, count: number) =>
      `Estimated readiness: ${label}, ${percent}. ${plural(count, 'Based on 1 simulation', `Based on your last ${count} simulations`)}`,
    noReadinessTitle: (n: number) => `Take Simulation ${n} to see your readiness`,
    noReadinessMessage: 'Your readiness is estimated from your simulation scores.',
    startSimulation: (n: number) => `Start Simulation ${n}`,
    loadErrorTitle: 'Your progress could not be loaded',
    loadErrorMessage: 'Nothing has been changed. Please try again.',
    // Today's plan (PROMPT 018, F13, D59)
    plan: {
      title: "Today's plan",
      doneCount: (done: number, total: number) => `${done} of ${total} done`,
      ringLabel: (done: number, total: number) => `Today's plan: ${done} of ${total} done`,
      ringValue: (percent: number) => `${percent}%`,
      basedOnDate: 'Based on your exam date',
      setDate: 'Set your exam date',
      datePassed: 'Your exam date has passed. Update it in Settings.',
      finish: (n: number) => `Finish Simulation ${n}`,
      take: (n: number) => `Take Simulation ${n}`,
      practice: (count: number, domain: string) =>
        plural(
          count,
          `Practise 1 question in ${domain}`,
          `Practise ${count} questions in ${domain}`,
        ),
      review: (count: number) => `Review your due flashcards (${count})`,
      done: 'Done',
      itemLabel: (text: string, done: boolean) =>
        done ? `${text}. Done` : `${text}. Not done yet`,
      /** A link that scrolls to the card, so it never says where the card is (D60). */
      qotdWaiting: "Answer today's Question of the Day",
    },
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
    /** After "N days away." (PROMPT 018: returns with Today's plan, F13). */
    studyGoal: "We'll set a daily study goal for you.",
    pastDate: 'Choose today or a later date.',
    continue: 'Continue',
    back: 'Back',
    saveFailed: 'Your choice could not be saved. Please try again.',
  },

  exams: {
    title: 'Practice Exams',
    examLine: (shortName: string, questions: number, minutes: number) =>
      `${shortName} · ${plural(questions, '1 question', `${questions} questions`)} · ${minutes} min`,
    simulation: (n: number) => `Simulation ${n}`,
    details: (questions: number, minutes: number) =>
      `${plural(questions, '1 question', `${questions} questions`)} · ${plural(minutes, '1 minute', `${minutes} minutes`)}`,
    start: 'Start',
    inProgress: 'In progress',
    tapToResume: 'In progress · tap to resume',
    continue: (n: number) => `Continue Simulation ${n}`,
    notDownloaded: 'Not downloaded',
    premium: 'Premium',
    score: (scorePct: number) => `${scorePct}%`,
    completedLine: (readiness: string) => `Completed · ${readiness}`,
    completedDetails: (readiness: string, used: number, limit: number, attempts: number) =>
      `${readiness} · ${used} of ${limit} min · ${plural(attempts, '1 attempt', `${attempts} attempts`)}`,
    review: 'Review',
    retake: 'Retake',
    reviewLabel: (n: number) => `Review Simulation ${n} results`,
    retakeLabel: (n: number) => `Retake Simulation ${n}`,
    minutesLeft: (minutes: number) => `${minutes} min left`,
    answeredOf: (answered: number, total: number) => `${answered} of ${total} answered`,
    progressLabel: (n: number, answered: number, total: number) =>
      `Simulation ${n} progress: ${answered} of ${total} answered`,
    readiness: { ready: 'Ready', close: 'Getting close', not_ready: 'Not ready yet' },
    rowLabel: {
      in_progress: (n: number) => `Simulation ${n}, in progress`,
      completed: (n: number, score: string, readiness: string) =>
        `Simulation ${n}, completed, ${score}, ${readiness}`,
      completedDetails: (
        n: number,
        score: string,
        readiness: string,
        used: number,
        limit: number,
        attempts: number,
      ) =>
        `Simulation ${n}, completed, ${score}, ${readiness}, ${used} of ${limit} minutes used, ${plural(attempts, '1 attempt', `${attempts} attempts`)}`,
      inProgressDetails: (n: number, minutesLeft: number, answered: number, total: number) =>
        `Simulation ${n}, in progress, ${minutesLeft} minutes left, ${answered} of ${total} answered`,
      available: (n: number) => `Simulation ${n}, available`,
      not_installed: (n: number) => `Simulation ${n}, not downloaded yet`,
      locked: (n: number) => `Simulation ${n}, locked, premium`,
    },
    notDownloadedNotice: (n: number) =>
      `Not downloaded yet. Simulation ${n} is not on this device.`,
    goPremiumTitle: 'Go Premium',
    seePlans: 'See plans',
    goPremiumMessage: (count: number) => `Unlock all ${count} simulations.`,
    goPremiumLabel: (count: number) => `Go Premium. Unlock all ${count} simulations`,
    loading: 'Loading simulations',
    emptyTitle: 'No simulations on this device',
    emptyMessage: 'Simulations you can take will appear here.',
    emptyDevHint: 'Developer build: load development content from Settings > Developer.',
    errorTitle: 'Your simulations could not be loaded',
    errorMessage: 'Nothing has been changed. Please try again.',
  },

  intro: {
    back: 'Back',
    simulation: (n: number) => `Simulation ${n}`,
    questions: (count: number) => plural(count, '1 question', `${count} questions`),
    minutes: (count: number) => plural(count, '1 minute', `${count} minutes`),
    calculatorAllowed: 'Calculator allowed',
    calculatorNotAllowed: 'No calculator',
    rulesTitle: 'Before you start',
    ruleFlags: 'You can flag questions and review them before you submit.',
    ruleTimer: 'The exam submits automatically when time runs out.',
    ruleUnscored: 'Some questions are unscored and are not identified.',
    start: 'Start',
    resume: 'Resume',
    invalidTitle: 'This simulation does not exist',
    invalidMessage: (count: number) => `Choose a simulation from 1 to ${count}.`,
    noExamTitle: 'No exam chosen',
    noExamMessage: 'Choose your exam first.',
    lockedMessage: 'This simulation is part of Premium.',
    goPremium: 'Go Premium',
    notDownloaded: 'Not downloaded yet. This simulation is not on this device.',
    backToExams: 'Back to Exams',
    accessDenied: 'This simulation is part of Premium. Nothing was started.',
    startFailed: 'The simulation could not be started. Nothing was saved. Please try again.',
    otherInProgress: (m: number) =>
      `Simulation ${m} is in progress. Only one simulation can run at a time.`,
    resumeOther: (m: number) => `Resume Simulation ${m}`,
    endAndStart: (m: number, n: number) => `End Simulation ${m} and start Simulation ${n}`,
    cancel: 'Cancel',
    endTitle: (m: number) => `End Simulation ${m}?`,
    endMessage: (m: number, n: number) =>
      `Simulation ${m} will not be scored and cannot be resumed. Simulation ${n} starts with the full time.`,
    endKeep: (m: number) => `Keep Simulation ${m}`,
    endConfirm: (m: number, n: number) => `End ${m} and start ${n}`,
  },

  exam: {
    questionOf: (n: number, total: number) => `Question ${n} of ${total}`,
    optionLetters: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as readonly string[],
    answerChoices: 'Answer choices',
    flag: 'Flag',
    flagged: 'Flagged',
    flagLabel: 'Flag question for review',
    unflagLabel: 'Flagged for review. Remove flag',
    clearAnswer: 'Clear answer',
    previous: 'Previous',
    next: 'Next',
    calculator: 'Calculator',
    calculatorLabel: 'Open calculator',
    review: 'Review',
    reviewLabel: 'Open question review grid',
    loading: 'Opening the simulation',
    notFoundTitle: 'This attempt was not found',
    notFoundMessage: 'It may have been removed. Go back to Exams and start again.',
    backToExams: 'Back to Exams',
    saveFailed: 'Your last change is not saved yet. It will be saved with your next action.',
    fiveMinutesBanner: '5 minutes left.',
    dismiss: 'Dismiss',
    leaveLabel: 'Leave simulation',
    leaveTitle: 'Leave the simulation?',
    leaveMessage: 'The timer keeps running.',
    stay: 'Stay',
    leave: 'Leave',
    unsavedMessage:
      'Your last change could not be saved. If you leave anyway, that change will be lost. The timer keeps running.',
    retry: 'Retry',
    leaveAnyway: 'Leave anyway',
    retryFailed: 'It still could not be saved. Try again, or leave without it.',
  },

  timer: {
    /** "62:14" or "1:02:14". */
    remainingLabel: (hours: number, minutes: number, seconds: number) => {
      const parts = [
        hours > 0 ? plural(hours, '1 hour', `${hours} hours`) : null,
        plural(minutes, '1 minute', `${minutes} minutes`),
        plural(seconds, '1 second', `${seconds} seconds`),
      ].filter((part): part is string => part !== null);
      return `${parts.join(' ')} remaining`;
    },
    warning: 'Time warning',
    announce: (minutes: number) =>
      plural(minutes, '1 minute remaining.', `${minutes} minutes remaining.`),
  },

  grid: {
    title: 'Review your answers',
    backToQuestion: 'Back to question',
    gridLabel: (total: number) => `${total} exam questions`,
    answered: 'Answered',
    unanswered: 'Unanswered',
    flagged: 'Flagged',
    filterLabel: 'Show questions',
    filters: { all: 'All', unanswered: 'Unanswered', flagged: 'Flagged' },
    counts: (answered: number, unanswered: number, flagged: number) =>
      `${answered} answered · ${unanswered} unanswered · ${flagged} flagged`,
    cellLabel: (n: number, answered: boolean, flagged: boolean, current: boolean) =>
      [
        `Question ${n}`,
        answered ? 'answered' : 'unanswered',
        flagged ? 'flagged' : null,
        current ? 'current question' : null,
      ]
        .filter((part): part is string => part !== null)
        .join(', '),
    emptyFilter: 'No questions match this filter.',
    submit: 'Submit exam',
    submitTitle: 'Submit simulation?',
    submitWithGaps: (unanswered: number, flagged: number) => {
      const parts = [
        unanswered > 0
          ? plural(unanswered, '1 unanswered question', `${unanswered} unanswered questions`)
          : null,
        flagged > 0 ? plural(flagged, '1 flagged question', `${flagged} flagged questions`) : null,
      ].filter((part): part is string => part !== null);
      return `You have ${parts.join(' and ')}. Submit anyway?`;
    },
    submitMessage: 'You cannot change your answers after you submit.',
    keepReviewing: 'Keep reviewing',
    confirmSubmit: 'Submit',
    submitFailed: 'The simulation could not be submitted. Your answers are kept. Please try again.',
  },

  results: {
    examLine: (shortName: string, n: number) => `${shortName} · Simulation ${n}`,
    title: (n: number) => `Simulation ${n} results`,
    titleUnknown: 'Simulation results',
    close: 'Close results',
    loading: 'Loading results',
    /** Tenths of a percent to one decimal: 788 to "78.8%" (D16, never rounded again). */
    percent: (tenths: number) => `${Math.floor(tenths / 10)}.${tenths % 10}%`,
    scoreLabel: (percent: string) => `Score ${percent}`,
    correctOf: (correct: number, total: number) =>
      `${correct} of ${total} scored ${plural(total, 'question', 'questions')} correct`,
    readiness: (label: string) => `Estimated readiness: ${label}`,
    timeRanOut: 'Time ran out',
    /** Exam changes still unsaved when the simulation ended (PROMPT 020.1, D37). */
    unsavedChanges:
      'Your last changes could not be saved before the simulation ended. They are not in these results.',
    timeUsed: (used: number, limit: number) =>
      `${used} of ${plural(limit, '1 minute', `${limit} minutes`)}`,
    timeUsedLabel: (used: number, limit: number) =>
      `Time used: ${used} of ${plural(limit, '1 minute', `${limit} minutes`)}`,
    /** The estimate note (PROMPT 013): counts and the exam body come from the exam config. */
    note: (scored: number, unscored: number, examBody: string) =>
      [
        `Estimated score from ${scored} scored ${plural(scored, 'question', 'questions')}.`,
        unscored > 0
          ? `${plural(unscored, '1 unscored question', `${unscored} unscored questions`)}, as on the real exam, ${plural(unscored, 'is', 'are')} not counted.`
          : null,
        `This is not your official ${examBody} score.`,
      ]
        .filter((part): part is string => part !== null)
        .join(' '),
    domainsTitle: 'Domain breakdown',
    provisional: 'Provisional topics',
    weakest: 'Weakest',
    domainValue: (correct: number, total: number) => `${correct} of ${total}`,
    domainLabel: (
      name: string,
      correct: number,
      total: number,
      percent: string,
      weakest: boolean,
    ) =>
      `${name}, ${correct} of ${total} correct, ${percent}${weakest ? ', weakest domain' : ''}. Show topics`,
    noScored: '–',
    summaryTitle: 'Summary',
    answered: 'Answered',
    unanswered: 'Unanswered',
    flagged: 'Flagged',
    timeUsedTitle: 'Time used',
    minutesValue: (used: number, limit: number) => `${used} of ${limit} min`,
    reviewAnswers: 'Review answers',
    retake: 'Retake simulation',
    backToExams: 'Back to Exams',
    errorTitle: 'Your results could not be loaded',
    errorMessage: 'Nothing has been changed. Please try again.',
    contentMissingTitle: "This attempt's questions are no longer on this device",
    contentMissingMessage: 'Its results cannot be shown. Your other results are not affected.',
    notFoundTitle: 'No results for this attempt',
    notFoundMessage: 'It may have been removed, or it was not submitted. Go back to Exams.',
  },
  subtopics: {
    title: 'Subtopic breakdown',
    back: 'Back to results',
    examLine: (shortName: string, n: number | null, percent: string) =>
      n === null ? `${shortName} · ${percent}` : `${shortName} · Simulation ${n} (${percent})`,
    provisionalNote:
      'These topics are provisional: they have not been checked against the official exam outline yet.',
    subtopicLabel: (name: string, correct: number, total: number, percent: string) =>
      `${name}, ${correct} of ${total} correct, ${percent}`,
    domainLabel: (name: string, correct: number, total: number, percent: string) =>
      `${name}, ${correct} of ${total} correct, ${percent}`,
    noScored: 'No scored questions in this domain.',
  },
  review: {
    title: 'Answer review',
    back: 'Back to results',
    backToList: 'Back to the list',
    loading: 'Loading your answers',
    filterLabel: 'Show questions',
    filters: { all: 'All', incorrect: 'Incorrect', unanswered: 'Unanswered', flagged: 'Flagged' },
    status: { correct: 'Correct', incorrect: 'Incorrect', unanswered: 'Unanswered' },
    flagged: 'Flagged',
    questionOf: (n: number, total: number) => `Question ${n} of ${total}`,
    itemLabel: (n: number, status: string, flagged: boolean) =>
      `Question ${n}, ${status.toLowerCase()}${flagged ? ', flagged' : ''}`,
    emptyFilter: 'No questions match this filter.',
    yourAnswer: 'Your answer',
    correctAnswer: 'Correct answer',
    yourAnswerCorrect: 'Your answer, correct',
    notAnswered: 'You did not answer this question.',
    explanationTitle: 'Explanation',
    noExplanation: 'No explanation available yet.',
    topic: (domain: string, subtopic: string) => `${domain} · ${subtopic}`,
    previous: 'Previous',
    next: 'Next',
    position: (index: number, count: number) => `${index} of ${count}`,
    positionLabel: (index: number, count: number) => `${index} of ${count} in this list`,
    errorTitle: 'Your answers could not be loaded',
    errorMessage: 'Nothing has been changed. Please try again.',
  },

  calculator: {
    title: 'Calculator',
    close: 'Close calculator',
    display: 'Calculator display',
    keys: {
      '0': '0',
      '1': '1',
      '2': '2',
      '3': '3',
      '4': '4',
      '5': '5',
      '6': '6',
      '7': '7',
      '8': '8',
      '9': '9',
      '.': 'Decimal point',
      '+': 'Plus',
      '-': 'Minus',
      '×': 'Times',
      '÷': 'Divided by',
      '=': 'Equals',
      C: 'Clear',
      back: 'Delete last digit',
      sign: 'Change sign',
    },
    error: 'Error',
  },

  practice: {
    examLine: (shortName: string) => `${shortName} · Instant explanations`,
    title: 'Topic Practice',
    loading: 'Loading practice',
    quickDrill: 'Quick Drill',
    quickDrillNote: 'Untimed · Immediate feedback',
    sizeGroup: 'Number of questions',
    size: (n: number) => `${n} Qs`,
    sizeLabel: (n: number) => `${n} questions`,
    startMixed: 'Start Mixed Practice',
    freeLeft: (left: number, limit: number) =>
      `${left} of ${limit} free ${plural(limit, 'question', 'questions')} left today`,
    domainsTitle: 'Practice by Domain',
    accuracyTitle: 'Current accuracy',
    domainLine: (share: string, count: number) =>
      `${share} of exam · ${plural(count, '1 question', `${count} questions`)}`,
    noAccuracy: '–',
    focus: 'Focus',
    domainLabel: (name: string, line: string, accuracy: string | null, focus: boolean) =>
      `${name}, ${line}${accuracy === null ? ', not practised yet' : `, accuracy ${accuracy}`}${focus ? ', focus' : ''}. Show topics`,
    noQuestionsTitle: 'No practice questions on this device yet',
    noQuestionsMessage: 'Practice uses the questions installed with your exam.',
    errorTitle: 'Practice could not be loaded',
    errorMessage: 'Nothing has been changed. Please try again.',
    // Topic screen
    back: 'Back',
    practiseAll: 'Practise this domain',
    subtopicsTitle: 'Subtopics',
    provisional: 'Provisional topics',
    provisionalNote:
      'These topics are provisional: they have not been checked against the official exam outline yet.',
    subtopicLine: (count: number) => plural(count, '1 question', `${count} questions`),
    /** A topic of the outline with no questions on this device yet (PROMPT 026): shown, not offered. */
    subtopicEmpty: 'No questions yet',
    subtopicEmptyLabel: (name: string) => `${name}, no questions yet`,
    subtopicLabel: (name: string, line: string, accuracy: string | null) =>
      `${name}, ${line}${accuracy === null ? ', not practised yet' : `, accuracy ${accuracy}`}. Practise`,
    // Free daily limit
    limitTitle: (limit: number) =>
      `You've used today's ${limit} free ${plural(limit, 'question', 'questions')}`,
    limitResets: (hours: number, minutes: number) =>
      hours === 0
        ? `More free questions at midnight, in ${plural(minutes, '1 minute', `${minutes} minutes`)}.`
        : `More free questions at midnight, in ${hours} h ${minutes} min.`,
    seePlans: 'See plans',
    // Session
    close: 'Leave practice',
    sessionTitle: 'Practice',
    questionOf: (n: number, total: number) => `Question ${n} of ${total}`,
    topic: (domain: string, subtopic: string) => `${domain} · ${subtopic}`,
    optionsLabel: 'Answer options',
    checkAnswer: 'Check answer',
    correct: 'Correct',
    incorrect: 'Incorrect',
    yourAnswer: 'Your answer',
    correctAnswer: 'Correct answer',
    yourAnswerCorrect: 'Your answer, correct',
    explanationTitle: 'Explanation',
    noExplanation: 'No explanation available yet.',
    next: 'Next',
    seeSummary: 'See summary',
    checkError: 'Your answer could not be saved. Please try again.',
    emptyTitle: 'No questions to practise here',
    inSimulation: (n: number | null) =>
      n === null
        ? 'Finish or end the simulation in progress to practise these questions.'
        : `Finish or end Simulation ${n} to practise these questions.`,
    openSimulation: (n: number | null) =>
      n === null ? 'Open the simulation' : `Open Simulation ${n}`,
    emptyMessage: 'There are no questions for this set right now.',
    leaveTitle: 'Leave practice?',
    leaveMessage: 'Your checked answers are saved. This set will not be resumed.',
    keepPractising: 'Keep practising',
    leave: 'Leave',
    // Summary
    summaryTitle: 'Practice summary',
    summaryScore: (correct: number, total: number) => `${correct} of ${total} correct`,
    summaryItem: (n: number, result: string) => `Question ${n}, ${result.toLowerCase()}`,
    practiseAgain: 'Practise again',
    done: 'Done',
    // Entry points (PROMPT 015, step 5)
    practiseDomain: 'Practise this domain',
    practiseWeakestSubtopic: 'Practise weakest subtopic',
    practiseWeakestSubtopicHint: (name: string) => `Starts a practice set on ${name}`,
    retakeWrong: 'Retake wrong answers',
  },

  flashcards: {
    examLine: (shortName: string) => `${shortName} · Spaced review`,
    title: 'Flashcards',
    loading: 'Loading flashcards',
    errorTitle: 'Flashcards could not be loaded',
    errorMessage: 'Nothing has been changed. Please try again.',
    noCardsTitle: 'No flashcards on this device yet',
    noCardsMessage: 'Flashcards come with your exam content.',
    decksTitle: 'Decks',
    myCards: 'My cards',
    myCardsEmpty: 'No cards yet. Use “Add to flashcards” in practice or in answer review.',
    counts: (newCount: number, learning: number, mastered: number) =>
      `New ${newCount} · Learning ${learning} · Mastered ${mastered}`,
    due: (n: number) => (n === 0 ? 'Nothing due today' : `${n} due today`),
    cardTotal: (n: number) => plural(n, '1 card', `${n} cards`),
    deckLabel: (name: string, total: string, counts: string, due: string) =>
      `${name}, ${total}. ${counts}. ${due}`,
    study: 'Study',
    studyLabel: (name: string) => `Study ${name}`,
    nothingToStudy: 'All caught up',
    locked: (n: number) => `${n} more ${plural(n, 'card', 'cards')} with Premium`,
    seePlans: 'See plans',
    // Study session
    close: 'Leave flashcards',
    progress: (n: number, total: number) => `${n} of ${total}`,
    progressLabel: (n: number, total: number) => `Card ${n} of ${total}`,
    answerChip: (deck: string) => `${deck} · Answer`,
    tapToFlip: 'Tap to flip',
    tapToFlipBack: 'Tap to flip back',
    showAnswer: 'Show answer',
    cardFrontLabel: (front: string) => `${front}. Double tap to show the answer`,
    cardBackLabel: (back: string) => `Answer: ${back}. Double tap to see the question`,
    revealed: (back: string) => `Answer: ${back}`,
    ratingsLabel: 'How well did you know it?',
    again: 'Again',
    good: 'Good',
    easy: 'Easy',
    tally: (again: number, good: number, easy: number) =>
      `Again: ${again} · Good: ${good} · Easy: ${easy}`,
    rateError: 'Your rating could not be saved. Please try again.',
    noExplanation: 'No explanation available yet.',
    emptyTitle: 'Nothing to study right now',
    emptyMessage: 'No cards in this deck are due or new. Come back tomorrow or pick another deck.',
    leaveTitle: 'Leave flashcards?',
    leaveMessage: 'Your ratings so far are saved. This session will not be resumed.',
    keepStudying: 'Keep studying',
    leave: 'Leave',
    summaryTitle: 'Session summary',
    summaryStudied: (n: number) => `${plural(n, '1 card', `${n} cards`)} studied`,
    summaryRating: (label: string, n: number) => `${label}: ${n}`,
    done: 'Done',
    // Add to flashcards (D54)
    add: 'Add to flashcards',
    added: 'Added to My cards',
    already: 'Already in My cards',
    remove: 'Remove from My cards',
    removed: 'Removed from My cards',
    addError: 'My cards could not be changed. Please try again.',
    // My cards list and removing a card (PROMPT 017, 1b and 1c)
    seeCards: 'See cards',
    seeCardsHint: 'Lists your cards, where you can remove one',
    back: 'Back',
    listLoading: 'Loading My cards',
    listCount: (n: number) => plural(n, '1 card', `${n} cards`),
    removeCard: 'Remove',
    removeCardHint: (front: string) => `Removes this card from My cards: ${front}`,
    removeCurrent: 'Remove card',
    removeCurrentHint: 'Removes this card from My cards and shows the next one',
    removeTitle: 'Remove this card?',
    removeMessage: 'It leaves My cards. The question stays in practice, and you can add it again.',
    removeConfirm: 'Remove',
    removeCancel: 'Cancel',
  },

  progress: {
    examLine: (shortName: string) => `${shortName} Study Analytics`,
    title: 'Your Progress',
    loading: 'Loading your progress',
    errorTitle: 'Your progress could not be loaded',
    errorMessage: 'Nothing has been changed. Please try again.',
    streak: (days: number) => `${days}-day streak`,
    streakLabel: (days: number) =>
      plural(days, 'Study streak: 1 day', `Study streak: ${days} days`),
    // Readiness card and trend
    questionsDone: 'Questions done',
    toExam: 'To exam',
    toExamDays: (days: number) => plural(days, '1 day', `${days} days`),
    toExamToday: 'Today',
    noExamDate: 'No date',
    // Avg pace (D58): seconds per question as "1 min 20 s", "48 s" or "2 min"
    avgPace: 'Avg pace per question',
    paceTime: (seconds: number) => {
      const minutes = Math.floor(seconds / 60);
      const rest = seconds % 60;
      if (minutes === 0) return `${rest} s`;
      return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
    },
    examPace: (time: string) => `Exam pace: ${time}`,
    slowerThanExam: 'Slower than exam pace',
    statLabel: (value: string, label: string) => `${label}: ${value}`,
    trendTitle: 'Simulation scores',
    trendLabel: (scores: readonly string[]) =>
      `Simulation scores, oldest to newest: ${scores.join(', ')}`,
    trendEmpty: 'Take Simulation 1 to see your trend',
    // Domain mastery (D56)
    masteryTitle: 'Domain Mastery',
    masteryNote: 'Last 30 days: simulations and practice',
    percent: (value: number) => `${value}%`,
    notEnoughData: 'Not enough data',
    weakest: 'Weakest',
    masteryEmpty: 'Answer 5 questions in a domain to see its mastery',
    masteryLabel: (name: string, value: string, correct: number, answered: number) =>
      answered === 0
        ? `${name}: ${value}`
        : `${name}: ${value}, ${correct} of ${answered} correct in the last 30 days`,
    weakestLabel: (label: string) => `${label}. Your weakest domain`,
    domainHint: 'Shows its topics',
    // Activity (last 7 days) and streak
    activityTitle: 'Last 7 days',
    activityLegend: 'Bars: questions answered and cards reviewed each day',
    activityEmpty: 'Answer a question or review a card to start your streak',
    activityLabel: (days: readonly string[]) =>
      `Last 7 days, questions answered and cards reviewed: ${days.join('; ')}`,
    activityDay: (day: string, questions: number, cards: number) =>
      `${day} ${plural(questions, '1 question', `${questions} questions`)}, ${plural(cards, '1 card', `${cards} cards`)}`,
    activityCounts: (questions: number, cards: number) => `${questions} · ${cards}`,
    activityKey: 'Questions · Cards',
    weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    weekdaysLong: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
    today: 'Today',
    noStreak: 'No streak yet',
    // Flashcard totals
    flashcardsTitle: 'Flashcards',
    newCards: 'New',
    learningCards: 'Learning',
    masteredCards: 'Mastered',
    flashcardsEmpty: 'Flashcards come with your exam content.',
    // Subtopics of a domain
    back: 'Back',
    topicsTitle: 'Provisional topics',
    topicsNote:
      'These topics are provisional: they have not been checked against the official exam outline yet.',
    domainNotFoundTitle: 'This domain was not found',
    domainNotFoundMessage: 'Go back to your progress and pick a domain.',
  },

  qotd: {
    title: 'Question of the Day',
    optionsLabel: 'Answer options',
    answeredToday: 'Answered today',
    correct: (answer: string) => `Correct — ${answer}`,
    incorrect: (answer: string) => `Incorrect — the answer is ${answer}`,
    saveError: 'Your answer could not be saved. Please try again.',
  },

  // "Report a problem" (PROMPT 024.2, D82). The link and the thank-you are design/answer_review's.
  report: {
    link: 'Report a problem',
    linkHint: 'Opens a form to report a problem with this question',
    thanks: 'Issue flagged — thank you',
    offline: "It will be sent when you're back online.",
    title: 'Report a problem',
    back: 'Back',
    question: "What's wrong with this question?",
    reasons: {
      wrong_answer: 'Wrong answer',
      unclear: 'Unclear',
      typo: 'Typo',
      other: 'Other',
    },
    commentLabel: 'Add a comment (optional)',
    commentHint: (max: number) => `Up to ${max} characters`,
    privacy: "Please don't include personal information.",
    counter: (used: number, max: number) => `${used}/${max}`,
    send: 'Send report',
    cancel: 'Cancel',
    limit: (count: number) =>
      `You've sent ${count} reports in the last 24 hours. Please try again later.`,
    error: "Your report couldn't be saved. Please try again.",
  },

  paywall: {
    title: 'Premium',
    back: 'Back',
    message: 'Purchases arrive in M8. Nothing can be bought in this build yet.',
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
    /** Saving progress with an email (PROMPT 020, D3). */
    account: {
      section: 'Account',
      guest:
        "You're using a guest account. Add your email to keep your progress if you change or lose your phone.",
      /** A build without a backend: there is no account and nothing is backed up. */
      noBackend: 'Guest: your progress is saved on this phone only',
      /** Only when nothing is waiting or failed (PROMPT 025). */
      signedIn: (maskedEmail: string) => `Signed in as ${maskedEmail}: your progress is backed up`,
      /** While changes wait or failed: the backup line below says how it stands. */
      signedInOnly: (maskedEmail: string) => `Signed in as ${maskedEmail}`,
      /** D77: the server refused the session of an email account. Nothing on the phone changed. */
      ended: {
        text: 'You were signed out. Sign in to keep backing up your progress.',
        signIn: 'Sign in',
        startFresh: 'Start fresh as a guest',
        title: 'Start fresh as a guest?',
        message: "This removes this phone's progress. Anything not backed up will be lost.",
        confirm: 'Start fresh',
        cancel: 'Cancel',
        failed: "Couldn't start fresh. Nothing on this phone was changed. Please try again.",
      },
      /** D77: shown once, after the server said that the account no longer exists. */
      deletedNotice: 'This account was deleted. Your progress has been removed from this phone.',
      noticeDismiss: 'OK',
      save: 'Save your progress with email',
      /** The profile row could not be added on the server (PROMPT 020.1). */
      profileSaveFailed:
        'Your exam choice is saved on this phone but not online yet. The app will try again.',
      /** How sending the user's progress to the server stands (PROMPT 021). */
      backup: {
        justNow: 'Backed up just now',
        today: (time: string) => `Backed up today at ${time}`,
        yesterday: (time: string) => `Backed up yesterday at ${time}`,
        onDay: (date: string, time: string) => `Backed up on ${date} at ${time}`,
        waiting: (count: number) =>
          `${plural(count, '1 change', `${count} changes`)} waiting to back up`,
        paused: 'Backup paused: no connection',
        failed: (count: number) => `Some changes could not be backed up (${count})`,
        tryAgain: 'Try again',
      },
      /** Signing in to an existing account (PROMPT 022). It never says whether an email has one. */
      signIn: {
        title: 'Sign in to an existing account',
        maybeSent:
          "If this email has an account, we've sent a code. No code? Check the address, or use Save your progress with email.",
        maybeResent: "If this email has an account, we've sent a new code. Use the newest one.",
        confirm: 'Sign in',
        replaceTitle: "Replace this phone's progress?",
        replaceMessage: (p: ProgressCounts) =>
          `Signing in will replace this phone's guest progress (${progressText(p)}) with your account's progress.`,
        replaceConfirm: 'Sign in and replace',
        /** D79: the code belongs to another user than this phone's progress (owner approved). */
        differentTitle: 'This is a different account',
        differentMessage:
          "This email now belongs to a different ExamTwin account. If you continue, the progress on this phone will be removed and replaced with that account's progress.",
        /** D81: this phone's guest progress, after the code was checked (owner approved). */
        guestTitle: "Add this phone's progress to your account?",
        guestMessage: (p: ProgressCounts) =>
          `This phone has guest progress: ${nonZeroText(p)}. Your account's own progress is safe either way.`,
        guestSimulation: 'Your simulation in progress will continue in your account.',
        guestWarning: "If you don't add it, this phone's guest progress will be deleted.",
        /** D81 (PROMPT 024.1.2, owner approved): only when this phone's progress could not be read. */
        progressUnreadable:
          "We couldn't check this phone's progress, so nothing was changed. Close the app, open it again, and try once more.",
        guestAdd: 'Add my progress',
        guestDontAdd: "Don't add it",
        added: (p: ProgressCounts) => `Added from this phone: ${nonZeroText(p)}`,
        restoringTitle: 'Restoring your progress',
        restoring: (rows: number) =>
          rows === 0
            ? 'Downloading…'
            : `Downloading… ${plural(rows, '1 item', `${rows} items`)} so far`,
        restoreFailedTitle: 'Not everything is here yet',
        restoreOffline:
          "You're signed in, but there is no connection, so your progress could not be downloaded.",
        restoreFailed: "You're signed in, but your progress could not be downloaded.",
        restoreAgain: 'Try again',
        restoreLater: 'Continue, download later',
        restoredTitle: "You're signed in",
        restored: (p: ProgressCounts) =>
          `Restored: ${progressText(p)}, ${plural(p.cards, '1 card', `${p.cards} cards`)}`,
        done: 'Continue',
      },
      signOut: {
        link: 'Sign out',
        title: 'Sign out?',
        waiting: (count: number) =>
          `${plural(count, "1 change hasn't", `${count} changes haven't`)} been backed up yet. Signing out now will lose ${plural(count, 'it', 'them')}.`,
        backedUp:
          'Your progress is backed up to your account. Signing out removes it from this phone.',
        simulationInProgress:
          'A simulation is still in progress. It is only on this phone and will be lost.',
        backUpNow: 'Back up now',
        anyway: 'Sign out anyway',
        confirm: 'Sign out',
        failed: 'Signing out did not work. Please try again.',
      },
      /** Deleting the account (PROMPT 023, D74). "word" must be typed exactly as it is here. */
      deletion: {
        email: {
          link: 'Delete account',
          title: 'Delete your account?',
          account: 'Your account',
          doneTitle: 'Your account is deleted',
        },
        guest: {
          link: 'Delete my data',
          title: 'Delete your data?',
          account: 'Your guest account',
          doneTitle: 'Your data is deleted',
        },
        whatGoes: 'This will be deleted:',
        online: 'All your progress saved online',
        phone: "This phone's progress",
        forever: 'This cannot be undone.',
        whatStays: 'This will not be deleted:',
        subscription:
          'Deleting your account does not cancel a subscription. Cancel it in your App Store or Google Play settings.',
        word: 'DELETE',
        typeWord: 'Type DELETE to confirm',
        unfinished:
          "We couldn't finish deleting your account. It will be completed within 30 days, or tap Try again.",
        notRequested:
          "We couldn't reach the server, so your account has not been deleted. Check your connection and try again.",
        again: 'Try again',
        close: 'Close',
        done: 'You can go on as a new guest.',
        continue: 'Continue',
      },
      emailHelp: 'We will send a 6-digit code to this address. There is no password.',
      emailLabel: 'Email address',
      send: 'Send code',
      sendIn: (seconds: number) => `Send code (wait ${seconds} s)`,
      codeTitle: 'Enter your code',
      /** The same words whether or not the email already has an account (PROMPT 023). */
      maybeSent:
        "If this email can be used, we've sent a code. No code? Check the address. If you already have an account, use Sign in to an existing account.",
      codeLabel: '6-digit code',
      verify: 'Confirm',
      resend: 'Resend code',
      resendIn: (seconds: number) => `Resend code (wait ${seconds} s)`,
      maybeResent: "If this email can be used, we've sent a new code. Use the newest one.",
      changeEmail: 'Use a different email',
      cancel: 'Cancel',
      errors: {
        invalid_email: 'Enter a valid email address.',
        email_exists:
          "We couldn't use this email. If you already have an account, use Sign in to an existing account.",
        email_not_allowed: 'We cannot send a code to this email address yet.',
        cooldown: 'Please wait a minute before asking for another code.',
        too_many: 'Too many tries. Please wait a while, then try again.',
        wrong_code: 'That code is not right. Check the newest email and try again.',
        expired_code: 'This code has expired. Ask for a new one.',
        offline: 'No connection. Check your internet and try again.',
        off: 'Saving progress is not available in this version of the app.',
        unknown: 'Something went wrong. Please try again.',
      },
    },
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
    devContentLoaded: (questions: number, forms: number, flashcards: number) =>
      `Loaded ${plural(questions, '1 question', `${questions} questions`)}, ${plural(forms, '1 form', `${forms} forms`)} and ${plural(flashcards, '1 flashcard', `${flashcards} flashcards`)}`,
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
      simulation_in_progress:
        'A simulation in progress uses questions this content changes. Finish that simulation first. Nothing was loaded.',
      storage_error: 'The database rejected the change. Nothing was changed.',
    },
  },
} as const;
