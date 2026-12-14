/**
 * Test-only builders: synthetic, valid questions and forms for any exam config. The text is
 * neutral placeholder content, never real exam material. Never imported by app code.
 */
import { ptceExamConfig } from '@exams/ptce/exam.config';

import type { ExamConfig } from '@/config/schemas/examConfig';
import type { ExamForm, ExamFormItem } from '@/config/schemas/examForm';
import type { Question } from '@/config/schemas/question';
import { selectAnswer, type ExamSession, type SessionResult } from '@/engine';

import { fakeExamConfig } from '../fixtures/fakeExam.config';

/** Every exam the engine suites run against. */
export const ENGINE_EXAMS: readonly (readonly [string, ExamConfig])[] = [
  ['ptce', ptceExamConfig],
  ['fake', fakeExamConfig],
];

/** Marker text in every synthetic stem, so tests can prove stems never reach error messages. */
export const STEM_MARKER = 'SYNTHETIC-STEM-TEXT';

interface Slot {
  readonly domainId: string;
  readonly subtopicId: string;
  readonly isPretest: boolean;
}

/** Scored slots per domain (subtopics round-robin), then pretest slots spread over the domains. */
function buildSlots(exam: ExamConfig): Slot[] {
  const slots: Slot[] = [];
  for (const domain of exam.domains) {
    for (let i = 0; i < domain.scored; i += 1) {
      const subtopic = domain.subtopics[i % domain.subtopics.length]!;
      slots.push({ domainId: domain.id, subtopicId: subtopic.id, isPretest: false });
    }
  }
  for (let i = 0; i < exam.unscoredQuestions; i += 1) {
    const domain = exam.domains[i % exam.domains.length]!;
    const subtopic = domain.subtopics[i % domain.subtopics.length]!;
    slots.push({ domainId: domain.id, subtopicId: subtopic.id, isPretest: true });
  }
  return slots;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** A fixed, deterministic shuffle of 0..n-1 (multiplication by a number coprime with n). */
function spreadIndex(index: number, n: number): number {
  let multiplier = 7;
  while (gcd(multiplier, n) !== 1) multiplier += 1;
  return (index * multiplier) % n;
}

function syntheticQuestion(exam: ExamConfig, slot: Slot, serial: number): Question {
  const options = Array.from({ length: exam.optionsPerQuestion }, (_, i) => `Choice ${i + 1}`);
  return {
    id: `${exam.id.toUpperCase()}-SYN-${String(serial).padStart(4, '0')}`,
    exam: exam.id,
    domain: slot.domainId,
    subtopic: slot.subtopicId,
    question_type: 'single_choice',
    stem: `${STEM_MARKER} ${serial}`,
    options,
    correct_index: serial % exam.optionsPerQuestion,
    explanation: 'Synthetic explanation for tests.',
    source_ref: 'Synthetic source',
    flashcard: { front: 'Synthetic front', back: 'Synthetic back' },
    difficulty: 'medium',
    status: 'live',
    reviewed_by: 'Synthetic Reviewer',
    version: 1,
  };
}

export interface FormFixture {
  readonly form: ExamForm;
  readonly questions: readonly Question[];
  readonly questionsById: Map<string, Question>;
}

/** A valid form for the exam, with its questions. Pretest items are spread through the form. */
export function buildValidForm(exam: ExamConfig, number = 1): FormFixture {
  const slots = buildSlots(exam);
  const questions = slots.map((slot, i) => syntheticQuestion(exam, slot, i + 1));
  const items: ExamFormItem[] = slots.map((slot, i) => ({
    position: spreadIndex(i, slots.length) + 1,
    questionId: questions[i]!.id,
    isPretest: slot.isPretest,
  }));
  items.sort((a, b) => a.position - b.position);
  return {
    form: {
      id: `${exam.id.toUpperCase()}-FORM-${number}`,
      exam: exam.id,
      number,
      isFree: exam.freeSimulations.includes(number),
      items,
    },
    questions,
    questionsById: new Map(questions.map((q) => [q.id, q])),
  };
}

/** Unwraps a successful session result, failing the test with the error otherwise. */
export function sessionOf(result: SessionResult): ExamSession {
  if (!result.ok)
    throw new Error(`expected a session, got ${result.error.code}: ${result.error.message}`);
  return result.session;
}

/** Index of an option that is not the correct one. */
export function wrongIndex(question: Question): number {
  return (question.correct_index + 1) % question.options.length;
}

/**
 * Answers every item: choose returns the option index (or null to leave it unanswered).
 * All answers are given at `now`.
 */
export function answerAll(
  session: ExamSession,
  questionsById: ReadonlyMap<string, Question>,
  choose: (question: Question, isPretest: boolean, scoredIndex: number) => number | null,
  now: number,
): ExamSession {
  let current = session;
  let scoredIndex = 0;
  for (const item of session.items) {
    const question = questionsById.get(item.questionId)!;
    const choice = choose(question, item.isPretest, item.isPretest ? -1 : scoredIndex);
    if (!item.isPretest) scoredIndex += 1;
    if (choice !== null) current = sessionOf(selectAnswer(current, item.position, choice, now));
  }
  return current;
}

/** Recursively freezes plain objects and arrays, so any mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const key of Reflect.ownKeys(value)) {
      deepFreeze((value as Record<PropertyKey, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/** A map whose entries are deep-frozen and that throws if anything tries to change it. */
export function frozenMap<K, V>(entries: Iterable<readonly [K, V]>): ReadonlyMap<K, V> {
  const map = new Map<K, V>();
  for (const [key, value] of entries) map.set(key, deepFreeze(value));
  const refuse = (): never => {
    throw new TypeError('frozen map: mutation attempted');
  };
  Object.defineProperties(map, {
    set: { value: refuse },
    delete: { value: refuse },
    clear: { value: refuse },
  });
  return Object.freeze(map);
}
