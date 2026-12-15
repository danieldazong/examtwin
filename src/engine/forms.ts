import { formatZodIssues } from '@/config/schemas/common';
import { examConfigSchema, type ExamConfig } from '@/config/schemas/examConfig';
import { examFormSchema, type ExamForm, type ExamFormItem } from '@/config/schemas/examForm';
import {
  contentIdPrefix,
  hasExamPrefix,
  questionSchema,
  validateQuestionForExam,
  type Question,
} from '@/config/schemas/question';

export type ExamFormErrorCode =
  | 'invalid_exam_config'
  | 'invalid_form'
  | 'exam_mismatch'
  | 'form_id_prefix'
  | 'number_out_of_range'
  | 'item_count'
  | 'positions'
  | 'pretest_count'
  | 'duplicate_question'
  | 'unknown_question'
  | 'invalid_question'
  | 'question_not_for_exam'
  | 'domain_count'
  | 'free_flag';

export interface ExamFormError {
  readonly code: ExamFormErrorCode;
  readonly message: string;
}

/** On success, the validated config, form and the questions it uses (by id). */
export type ExamFormValidation =
  | {
      readonly ok: true;
      readonly exam: ExamConfig;
      readonly form: ExamForm;
      readonly questions: ReadonlyMap<string, Question>;
    }
  | { readonly ok: false; readonly errors: readonly ExamFormError[] };

/** Questions keyed by id, as loaded from storage. Values are re-validated before use. */
export type QuestionLookup = ReadonlyMap<string, unknown>;

type ErrorSink = (code: ExamFormErrorCode, message: string) => void;

function checkHeader(form: ExamForm, exam: ExamConfig, add: ErrorSink): void {
  if (form.exam !== exam.id) {
    add('exam_mismatch', `form "${form.id}" is for exam "${form.exam}", not "${exam.id}"`);
  }
  if (!hasExamPrefix(form.id, exam.id)) {
    add('form_id_prefix', `form "${form.id}" must start with "${contentIdPrefix(exam.id)}"`);
  }
  if (form.number > exam.simulationsCount) {
    add(
      'number_out_of_range',
      `form number ${form.number} is out of range: must be between 1 and ${exam.simulationsCount}`,
    );
  }
  const shouldBeFree = exam.freeSimulations.includes(form.number);
  if (form.isFree !== shouldBeFree) {
    add(
      'free_flag',
      `form number ${form.number} has isFree ${String(form.isFree)}, but the exam config says ${String(shouldBeFree)}`,
    );
  }
}

function checkPositions(items: readonly ExamFormItem[], exam: ExamConfig, add: ErrorSink): void {
  const total = exam.totalQuestions;
  if (items.length !== total) {
    add('item_count', `form has ${items.length} items; the exam requires ${total}`);
  }
  const counts = new Map<number, number>();
  for (const item of items) counts.set(item.position, (counts.get(item.position) ?? 0) + 1);
  const duplicated = [...counts].filter(([, n]) => n > 1).map(([p]) => p);
  const outOfRange = [...counts.keys()].filter((p) => p > total);
  const missing: number[] = [];
  for (let p = 1; p <= total; p += 1) if (!counts.has(p)) missing.push(p);

  const parts: string[] = [];
  if (missing.length > 0) parts.push(`missing ${missing.join(', ')}`);
  if (duplicated.length > 0)
    parts.push(`duplicated ${duplicated.sort((a, b) => a - b).join(', ')}`);
  if (outOfRange.length > 0)
    parts.push(`out of range ${outOfRange.sort((a, b) => a - b).join(', ')}`);
  if (parts.length > 0) {
    add('positions', `positions must be exactly 1 to ${total}: ${parts.join('; ')}`);
  }
}

function checkPretestCount(items: readonly ExamFormItem[], exam: ExamConfig, add: ErrorSink): void {
  const pretest = items.filter((item) => item.isPretest).length;
  if (pretest !== exam.unscoredQuestions) {
    add(
      'pretest_count',
      `form has ${pretest} pretest items; the exam requires ${exam.unscoredQuestions}`,
    );
  }
}

function checkDuplicateQuestions(items: readonly ExamFormItem[], add: ErrorSink): void {
  const positionsById = new Map<string, number[]>();
  for (const item of items) {
    positionsById.set(item.questionId, [
      ...(positionsById.get(item.questionId) ?? []),
      item.position,
    ]);
  }
  for (const [questionId, positions] of positionsById) {
    if (positions.length > 1) {
      add(
        'duplicate_question',
        `question "${questionId}" appears more than once (positions ${positions.join(', ')})`,
      );
    }
  }
}

/** Validates each referenced question and returns the ones that can be used. */
function resolveQuestions(
  items: readonly ExamFormItem[],
  exam: ExamConfig,
  lookup: QuestionLookup,
  add: ErrorSink,
): Map<string, Question> {
  const resolved = new Map<string, Question>();
  for (const item of items) {
    const label = `position ${item.position} (question "${item.questionId}")`;
    if (resolved.has(item.questionId)) continue;
    const raw = lookup.get(item.questionId);
    if (raw === undefined) {
      add('unknown_question', `${label}: question not found`);
      continue;
    }
    const parsed = questionSchema.safeParse(raw);
    if (!parsed.success) {
      add('invalid_question', `${label}: ${formatZodIssues(parsed.error).join('; ')}`);
      continue;
    }
    if (parsed.data.id !== item.questionId) {
      add('invalid_question', `${label}: stored question has id "${parsed.data.id}"`);
      continue;
    }
    const fit = validateQuestionForExam(parsed.data, exam);
    if (!fit.ok) {
      for (const error of fit.errors) add('question_not_for_exam', `${label}: ${error.message}`);
      continue;
    }
    resolved.set(item.questionId, parsed.data);
  }
  return resolved;
}

function checkDomainCounts(
  items: readonly ExamFormItem[],
  exam: ExamConfig,
  questions: ReadonlyMap<string, Question>,
  add: ErrorSink,
): void {
  const counts = new Map<string, number>();
  for (const item of items) {
    const question = questions.get(item.questionId);
    if (item.isPretest || question === undefined) continue;
    counts.set(question.domain, (counts.get(question.domain) ?? 0) + 1);
  }
  for (const domain of exam.domains) {
    const actual = counts.get(domain.id) ?? 0;
    if (actual !== domain.scored) {
      add(
        'domain_count',
        `domain "${domain.id}" has ${actual} scored items; the exam requires ${domain.scored}`,
      );
    }
  }
}

/**
 * Checks a fixed simulation against its exam config and question bank. Never throws; returns every
 * problem found. Messages name positions, ids and counts only, never question text.
 * Every input is validated here, so stored data is never trusted.
 */
export function validateExamForm(
  form: unknown,
  examConfig: unknown,
  questionsById: QuestionLookup,
): ExamFormValidation {
  const examParsed = examConfigSchema.safeParse(examConfig);
  if (!examParsed.success) {
    return {
      ok: false,
      errors: formatZodIssues(examParsed.error).map((message) => ({
        code: 'invalid_exam_config',
        message: `exam config: ${message}`,
      })),
    };
  }
  const formParsed = examFormSchema.safeParse(form);
  if (!formParsed.success) {
    return {
      ok: false,
      errors: formatZodIssues(formParsed.error).map((message) => ({
        code: 'invalid_form',
        message: `form: ${message}`,
      })),
    };
  }

  const exam = examParsed.data;
  const validForm = formParsed.data;
  const errors: ExamFormError[] = [];
  const add: ErrorSink = (code, message) => errors.push({ code, message });

  checkHeader(validForm, exam, add);
  checkPositions(validForm.items, exam, add);
  checkPretestCount(validForm.items, exam, add);
  checkDuplicateQuestions(validForm.items, add);
  const questions = resolveQuestions(validForm.items, exam, questionsById, add);
  // Domain counts are only meaningful once every question is known and valid; otherwise the
  // question errors above already explain the problem.
  const distinctIds = new Set(validForm.items.map((item) => item.questionId));
  if (questions.size === distinctIds.size) checkDomainCounts(validForm.items, exam, questions, add);

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, exam, form: validForm, questions };
}
