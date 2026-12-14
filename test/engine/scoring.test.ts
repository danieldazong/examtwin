import { describe, expect, it } from '@jest/globals';

import { ptceExamConfig } from '@exams/ptce/exam.config';

import type { ExamConfig } from '@/config/schemas/examConfig';
import type { Question } from '@/config/schemas/question';
import {
  abandon,
  pctTenths,
  percent,
  readinessFor,
  scoreSession,
  startSession,
  submit,
  type ExamSession,
  type ScoreReport,
  type ScoringResult,
} from '@/engine';

import {
  answerAll,
  buildValidForm,
  deepFreeze,
  ENGINE_EXAMS,
  frozenMap,
  sessionOf,
  wrongIndex,
} from '../helpers/examBuilders';

const START = 1_800_000_000_000;

type Chooser = (question: Question, isPretest: boolean, scoredIndex: number) => number | null;

const allCorrect: Chooser = (q) => q.correct_index;
const allWrong: Chooser = (q) => wrongIndex(q);
const noneAnswered: Chooser = () => null;

function reportOf(result: ScoringResult): ScoreReport {
  if (!result.ok)
    throw new Error(`expected a report, got ${result.error.code}: ${result.error.message}`);
  return result.report;
}

/** Starts, answers (all at START + 1 minute) and submits (at START + 2 minutes). */
function play(
  exam: ExamConfig,
  choose: Chooser,
): { session: ExamSession; lookup: Map<string, Question> } {
  const { form, questionsById } = buildValidForm(exam);
  const started = sessionOf(startSession({ form, examConfig: exam, questionsById, now: START }));
  const answered = answerAll(started, questionsById, choose, START + 60_000);
  return { session: sessionOf(submit(answered, START + 120_000)), lookup: questionsById };
}

function score(exam: ExamConfig, choose: Chooser): ScoreReport {
  const { session, lookup } = play(exam, choose);
  return reportOf(scoreSession(session, exam, lookup));
}

describe.each(ENGINE_EXAMS)('scoreSession (%s)', (_name, exam) => {
  const scoredTotal = exam.totalQuestions - exam.unscoredQuestions;

  it('all correct scores 100.0 and is ready', () => {
    const report = score(exam, allCorrect);
    expect(report.total).toBe(scoredTotal);
    expect(report.correct).toBe(scoredTotal);
    expect(report.scorePct).toBe(100);
    expect(report.readiness).toBe('ready');
  });

  it('all wrong scores 0.0 and is not ready', () => {
    const report = score(exam, allWrong);
    expect(report.correct).toBe(0);
    expect(report.scorePct).toBe(0);
    expect(report.readiness).toBe('not_ready');
  });

  it('all unanswered scores 0.0 (unanswered counts as wrong)', () => {
    const report = score(exam, noneAnswered);
    expect(report.correct).toBe(0);
    expect(report.scorePct).toBe(0);
    expect(report.averageSecondsPerAnsweredQuestion).toBeNull();
  });

  it('pretest answers never change the score, right or wrong', () => {
    const half: Chooser = (q, isPretest, i) =>
      isPretest ? null : i % 2 === 0 ? q.correct_index : wrongIndex(q);
    const pretestRight: Chooser = (q, isPretest, i) =>
      isPretest ? q.correct_index : half(q, false, i);
    const pretestWrong: Chooser = (q, isPretest, i) =>
      isPretest ? wrongIndex(q) : half(q, false, i);
    const base = score(exam, half);
    for (const variant of [score(exam, pretestRight), score(exam, pretestWrong)]) {
      expect(variant.correct).toBe(base.correct);
      expect(variant.scorePct).toBe(base.scorePct);
      expect(variant.domains).toEqual(base.domains);
      expect(variant.subtopics).toEqual(base.subtopics);
    }
  });

  it('per-domain and per-subtopic totals add up to the overall totals', () => {
    const mixed: Chooser = (q, _p, i) => (i % 3 === 0 ? wrongIndex(q) : q.correct_index);
    const report = score(exam, mixed);
    const sum = (rows: readonly { correct: number; total: number }[], key: 'correct' | 'total') =>
      rows.reduce((acc, row) => acc + row[key], 0);
    expect(sum(report.domains, 'total')).toBe(report.total);
    expect(sum(report.domains, 'correct')).toBe(report.correct);
    expect(sum(report.subtopics, 'total')).toBe(report.total);
    expect(sum(report.subtopics, 'correct')).toBe(report.correct);
    expect(report.domains.map((d) => d.domainId)).toEqual(exam.domains.map((d) => d.id));
    expect(report.domains.map((d) => d.total)).toEqual(exam.domains.map((d) => d.scored));
  });

  it('returns one review row per item, with the correct index and result', () => {
    const report = score(exam, allCorrect);
    expect(report.items).toHaveLength(exam.totalQuestions);
    expect(report.items.filter((row) => row.isPretest)).toHaveLength(exam.unscoredQuestions);
    expect(
      report.items.every((row) => row.isCorrect && row.selectedIndex === row.correctIndex),
    ).toBe(true);
    expect(report.items.map((row) => row.position)).toEqual(
      Array.from({ length: exam.totalQuestions }, (_, i) => i + 1),
    );
  });

  it('reports time used and average seconds per answered question', () => {
    const report = score(exam, allCorrect);
    expect(report.timeUsedMs).toBe(120_000);
    expect(report.averageSecondsPerAnsweredQuestion).toBe(
      Math.round(120_000 / exam.totalQuestions / 100) / 10,
    );
  });

  it('scores an auto-submitted session with the full time used', () => {
    const { form, questionsById } = buildValidForm(exam);
    const started = sessionOf(startSession({ form, examConfig: exam, questionsById, now: START }));
    const expired = sessionOf(submit(started, started.endsAt + 1_000));
    const report = reportOf(scoreSession(expired, exam, questionsById));
    expect(report.timeUsedMs).toBe(exam.minutes * 60_000);
  });

  it('rejects scoring a session that is still in progress', () => {
    const { form, questionsById } = buildValidForm(exam);
    const started = sessionOf(startSession({ form, examConfig: exam, questionsById, now: START }));
    const result = scoreSession(started, exam, questionsById);
    expect(result.ok ? 'ok' : result.error.code).toBe('not_submitted');
  });

  it('rejects scoring an abandoned session, even one with answers', () => {
    const { form, questionsById } = buildValidForm(exam);
    const started = sessionOf(startSession({ form, examConfig: exam, questionsById, now: START }));
    const answered = answerAll(started, questionsById, (q) => q.correct_index, START + 1);
    const abandoned = sessionOf(abandon(answered, START + 2));
    const result = scoreSession(abandoned, exam, questionsById);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toEqual({
        code: 'abandoned',
        message: 'an abandoned session is never scored',
      });
    }
  });

  it('rejects a session for another exam', () => {
    const { session, lookup } = play(exam, allCorrect);
    const result = scoreSession({ ...session, examId: 'other' }, exam, lookup);
    expect(result.ok ? 'ok' : result.error.code).toBe('exam_mismatch');
  });

  it('rejects a stored question that no longer validates', () => {
    const { session, lookup } = play(exam, allCorrect);
    const id = session.items[0]!.questionId;
    const broken = new Map<string, unknown>(lookup).set(id, { ...lookup.get(id)!, source_ref: '' });
    const result = scoreSession(session, exam, broken);
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_question');
  });

  it('does not change its inputs (deep-frozen)', () => {
    const { session, lookup } = play(exam, allCorrect);
    const frozenSession = deepFreeze(structuredClone(session));
    const frozenLookup = frozenMap([...lookup].map(([id, q]) => [id, structuredClone(q)] as const));
    const report = reportOf(
      scoreSession(frozenSession, deepFreeze(structuredClone(exam)), frozenLookup),
    );
    expect(report.scorePct).toBe(100);
    expect(frozenSession).toEqual(session);
  });
});

describe('PTCE scoring rules', () => {
  it('60 of 80 scored correct is exactly 75.0 and ready', () => {
    const sixty: Chooser = (q, isPretest, i) =>
      isPretest ? null : i < 60 ? q.correct_index : wrongIndex(q);
    const report = score(ptceExamConfig, sixty);
    expect(report.total).toBe(80);
    expect(report.correct).toBe(60);
    expect(Object.is(report.scorePct, 75)).toBe(true);
    expect(report.readiness).toBe('ready');
  });

  it('readiness boundaries: 75.0 ready, 74.9 close, 65.0 close, 64.9 not ready', () => {
    const bands = ptceExamConfig.readinessBands;
    expect(readinessFor(75.0, bands)).toBe('ready');
    expect(readinessFor(74.9, bands)).toBe('close');
    expect(readinessFor(65.0, bands)).toBe('close');
    expect(readinessFor(64.9, bands)).toBe('not_ready');
  });

  it('59 of 80 (73.8) is close and 52 of 80 (65.0) is close, 51 of 80 (63.8) is not ready', () => {
    const bands = ptceExamConfig.readinessBands;
    expect(percent(59, 80)).toBe(73.8);
    expect(readinessFor(percent(59, 80), bands)).toBe('close');
    expect(percent(52, 80)).toBe(65);
    expect(readinessFor(percent(52, 80), bands)).toBe('close');
    expect(percent(51, 80)).toBe(63.8);
    expect(readinessFor(percent(51, 80), bands)).toBe('not_ready');
  });
});

describe('integer percent maths', () => {
  it('computes tenths with integer maths and rounds half up', () => {
    expect(pctTenths(60, 80)).toBe(750);
    expect(pctTenths(1, 3)).toBe(333);
    expect(pctTenths(2, 3)).toBe(667);
    expect(pctTenths(1, 16)).toBe(63); // 6.25 -> 6.3
    expect(pctTenths(0, 7)).toBe(0);
    expect(pctTenths(7, 7)).toBe(1000);
  });

  it('gives every k of 80 its exact one-decimal value', () => {
    for (let k = 0; k <= 80; k += 1) {
      const exact = (k * 1000) / 80; // tenths; k * 12.5 is exact in binary
      expect(pctTenths(k, 80)).toBe(Math.floor(exact + 0.5));
    }
  });
});
