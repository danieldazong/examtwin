import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { ptceExamConfig } from '@exams/ptce/exam.config';

import type { ExamForm } from '@/config/schemas/examForm';
import type { Question } from '@/config/schemas/question';
import type { AppDatabase } from '@/data/db/database';
import {
  createContentRepository,
  type ContentRepository,
} from '@/data/repositories/contentRepository';

import { fakeExamConfig } from '../fixtures/fakeExam.config';
import { buildValidForm } from '../helpers/examBuilders';

/** A fixed instant (epoch ms); tests never read the clock. */
export const NOW = 1_800_000_000_000;

/** The exam configs the data tests use, looked up by id. */
export const EXAM_CONFIGS: Readonly<Record<string, unknown>> = {
  fake: fakeExamConfig,
  ptce: ptceExamConfig,
};

export function getExamConfig(examId: string): unknown {
  return Object.prototype.hasOwnProperty.call(EXAM_CONFIGS, examId)
    ? EXAM_CONFIGS[examId]
    : undefined;
}

export interface Bank {
  readonly questions: readonly Question[];
  readonly forms: readonly ExamForm[];
}

/** The fake exam's synthetic bank: one set of questions and forms 1 and 2. */
export function fakeBank(): Bank {
  const one = buildValidForm(fakeExamConfig, 1);
  const two = buildValidForm(fakeExamConfig, 2);
  return { questions: one.questions, forms: [one.form, two.form] };
}

/** The PTCE development content (draft, unreviewed; test use only). */
export function ptceDevBank(): Bank {
  return { questions: devQuestions as Question[], forms: [devForm as ExamForm] };
}

/** A content repository whose clock always returns `now`. */
export function contentRepo(db: AppDatabase, now = NOW): ContentRepository {
  return createContentRepository({ db, clock: () => now, getExamConfig });
}

/**
 * Deterministic UUIDs: 00000000-0000-4000-8000-000000000001, ...0002, ... Another `run` never
 * repeats them (0000000R-...), for an app opened again on the same database.
 */
export function sequentialUuids(run = 0): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `${String(run).padStart(8, '0')}-0000-4000-8000-${String(next).padStart(12, '0')}`;
  };
}
