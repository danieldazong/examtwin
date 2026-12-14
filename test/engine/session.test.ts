import { describe, expect, it } from '@jest/globals';

import {
  abandon,
  clearAnswer,
  getProgress,
  selectAnswer,
  startSession,
  submit,
  toggleFlag,
  type ExamSession,
  type SessionResult,
} from '@/engine';

import {
  buildValidForm,
  deepFreeze,
  ENGINE_EXAMS,
  frozenMap,
  sessionOf,
} from '../helpers/examBuilders';

const START = 1_800_000_000_000; // a fixed instant (epoch ms); tests never read the clock

function codeOf(result: SessionResult): string {
  return result.ok ? 'ok' : result.error.code;
}

describe.each(ENGINE_EXAMS)('exam session (%s)', (_name, exam) => {
  const durationMs = exam.minutes * 60_000;
  const lastPosition = exam.totalQuestions;

  function start(): ExamSession {
    const { form, questionsById } = buildValidForm(exam);
    return sessionOf(startSession({ form, examConfig: exam, questionsById, now: START }));
  }

  describe('startSession', () => {
    it('sets startedAt, endsAt = startedAt + minutes, status and empty answers', () => {
      const session = start();
      expect(session.examId).toBe(exam.id);
      expect(session.formId).toBe(`${exam.id.toUpperCase()}-FORM-1`);
      expect(session.startedAt).toBe(START);
      expect(session.endsAt).toBe(START + durationMs);
      expect(session.status).toBe('in_progress');
      expect(session.submittedAt).toBeNull();
      expect(session.abandonedAt).toBeNull();
      expect(session.schemaVersion).toBe(1);
      expect(session.items.map((item) => item.position)).toEqual(
        Array.from({ length: exam.totalQuestions }, (_, i) => i + 1),
      );
      expect(session.answers).toHaveLength(exam.totalQuestions);
      expect(getProgress(session).unanswered).toBe(exam.totalQuestions);
    });

    it('orders items by position even when the form lists them out of order', () => {
      const { form, questionsById } = buildValidForm(exam);
      const reversed = { ...form, items: [...form.items].reverse() };
      const session = sessionOf(
        startSession({ form: reversed, examConfig: exam, questionsById, now: START }),
      );
      expect(session.items[0]!.position).toBe(1);
      expect(session.items[0]!.questionId).toBe(form.items[0]!.questionId);
    });

    it('keeps options in their stored order', () => {
      const { form, questionsById } = buildValidForm(exam);
      const session = sessionOf(
        startSession({ form, examConfig: exam, questionsById, now: START }),
      );
      for (const item of session.items) {
        expect(item.options).toEqual(questionsById.get(item.questionId)!.options);
      }
    });

    it('refuses an invalid form and lists its problems', () => {
      const { form, questionsById } = buildValidForm(exam);
      const result = startSession({
        form: { ...form, exam: 'other' },
        examConfig: exam,
        questionsById,
        now: START,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('invalid_form');
        expect(result.error.formErrors?.map((e) => e.code)).toEqual(['exam_mismatch']);
      }
    });

    it('refuses a start time that is not a valid epoch millisecond value', () => {
      const { form, questionsById } = buildValidForm(exam);
      for (const now of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
        expect(codeOf(startSession({ form, examConfig: exam, questionsById, now }))).toBe(
          'invalid_time',
        );
      }
    });

    it('does not change its inputs (deep-frozen)', () => {
      const { form, questions } = buildValidForm(exam);
      const frozenForm = deepFreeze(structuredClone(form));
      const frozenExam = deepFreeze(structuredClone(exam));
      const lookup = frozenMap(questions.map((q) => [q.id, structuredClone(q)] as const));
      const result = startSession({
        form: frozenForm,
        examConfig: frozenExam,
        questionsById: lookup,
        now: START,
      });
      expect(result.ok).toBe(true);
      expect(frozenForm).toEqual(form);
    });
  });

  describe('answers and flags', () => {
    it('selects, changes and clears an answer, recording when it was chosen', () => {
      const s0 = start();
      const s1 = sessionOf(selectAnswer(s0, 1, 2, START + 1_000));
      expect(s1.answers[0]).toEqual({
        selectedIndex: 2,
        flagged: false,
        answeredAt: START + 1_000,
      });
      const s2 = sessionOf(selectAnswer(s1, 1, 0, START + 2_000));
      expect(s2.answers[0]).toEqual({
        selectedIndex: 0,
        flagged: false,
        answeredAt: START + 2_000,
      });
      const s3 = sessionOf(clearAnswer(s2, 1, START + 3_000));
      expect(s3.answers[0]).toEqual({ selectedIndex: null, flagged: false, answeredAt: null });
      expect(s0.answers[0]!.selectedIndex).toBeNull();
    });

    it('flags and unflags a position, and clearing an answer keeps the flag', () => {
      const s1 = sessionOf(toggleFlag(start(), lastPosition, START + 1));
      expect(s1.answers[lastPosition - 1]!.flagged).toBe(true);
      const s2 = sessionOf(selectAnswer(s1, lastPosition, 1, START + 2));
      const s3 = sessionOf(clearAnswer(s2, lastPosition, START + 3));
      expect(s3.answers[lastPosition - 1]).toEqual({
        selectedIndex: null,
        flagged: true,
        answeredAt: null,
      });
      const s4 = sessionOf(toggleFlag(s3, lastPosition, START + 4));
      expect(s4.answers[lastPosition - 1]!.flagged).toBe(false);
    });

    it('rejects a position out of range', () => {
      const session = start();
      for (const position of [0, -1, lastPosition + 1, 1.5]) {
        expect(codeOf(selectAnswer(session, position, 0, START + 1))).toBe('position_out_of_range');
        expect(codeOf(clearAnswer(session, position, START + 1))).toBe('position_out_of_range');
        expect(codeOf(toggleFlag(session, position, START + 1))).toBe('position_out_of_range');
      }
    });

    it('rejects an option index out of range', () => {
      const session = start();
      for (const option of [-1, exam.optionsPerQuestion, 0.5, Number.NaN]) {
        expect(codeOf(selectAnswer(session, 1, option, START + 1))).toBe('option_out_of_range');
      }
    });

    it('allows changes up to 1 ms before endsAt and refuses them at and after endsAt', () => {
      const session = start();
      const endsAt = session.endsAt;
      expect(codeOf(selectAnswer(session, 1, 0, endsAt - 1))).toBe('ok');
      for (const now of [endsAt, endsAt + 60_000]) {
        expect(codeOf(selectAnswer(session, 1, 0, now))).toBe('time_expired');
        expect(codeOf(clearAnswer(session, 1, now))).toBe('time_expired');
        expect(codeOf(toggleFlag(session, 1, now))).toBe('time_expired');
      }
    });

    it('refuses every change after submit', () => {
      const submitted = sessionOf(
        submit(sessionOf(selectAnswer(start(), 1, 0, START + 1)), START + 2),
      );
      expect(codeOf(selectAnswer(submitted, 1, 1, START + 3))).toBe('not_in_progress');
      expect(codeOf(clearAnswer(submitted, 1, START + 3))).toBe('not_in_progress');
      expect(codeOf(toggleFlag(submitted, 1, START + 3))).toBe('not_in_progress');
    });

    it('does not change a deep-frozen session', () => {
      const session = deepFreeze(start());
      const before = structuredClone(session);
      sessionOf(selectAnswer(session, 1, 1, START + 1));
      sessionOf(clearAnswer(session, 1, START + 1));
      sessionOf(toggleFlag(session, 1, START + 1));
      sessionOf(submit(session, START + 1));
      sessionOf(abandon(session, START + 1));
      expect(session).toEqual(before);
    });

    it('refuses a change, submit or abandon timed before the session started', () => {
      const session = start();
      expect(codeOf(selectAnswer(session, 1, 0, START - 1))).toBe('invalid_time');
      expect(codeOf(clearAnswer(session, 1, START - 1))).toBe('invalid_time');
      expect(codeOf(toggleFlag(session, 1, START - 1))).toBe('invalid_time');
      expect(codeOf(submit(session, START - 1))).toBe('invalid_time');
      expect(codeOf(abandon(session, START - 1))).toBe('invalid_time');
      expect(codeOf(selectAnswer(session, 1, 0, START))).toBe('ok');
    });
  });

  describe('abandon', () => {
    it('abandons an exam in progress with abandonedAt = now', () => {
      const answered = sessionOf(selectAnswer(start(), 1, 0, START + 1));
      const abandoned = sessionOf(abandon(answered, START + 10_000));
      expect(abandoned.status).toBe('abandoned');
      expect(abandoned.abandonedAt).toBe(START + 10_000);
      expect(abandoned.submittedAt).toBeNull();
      expect(abandoned.answers).toEqual(answered.answers);
    });

    it('allows abandoning 1 ms before endsAt', () => {
      const session = start();
      expect(codeOf(abandon(session, session.endsAt - 1))).toBe('ok');
    });

    it('refuses to abandon at and after endsAt with "time_expired", so the caller auto-submits', () => {
      const session = start();
      for (const now of [session.endsAt, session.endsAt + 60_000]) {
        const result = abandon(session, now);
        expect(codeOf(result)).toBe('time_expired');
        // The caller's fallback is submit, which auto-submits.
        expect(sessionOf(submit(session, now)).status).toBe('expired_submitted');
      }
    });

    it('refuses to abandon after submit, after auto-submit, or twice', () => {
      const submitted = sessionOf(submit(start(), START + 1));
      expect(codeOf(abandon(submitted, START + 2))).toBe('not_in_progress');
      const expired = sessionOf(submit(start(), START + durationMs));
      expect(codeOf(abandon(expired, START + 2))).toBe('not_in_progress');
      const abandoned = sessionOf(abandon(start(), START + 1));
      expect(codeOf(abandon(abandoned, START + 2))).toBe('not_in_progress');
    });

    it('locks answers, submit and flags once abandoned', () => {
      const abandoned = sessionOf(abandon(start(), START + 1));
      expect(codeOf(selectAnswer(abandoned, 1, 0, START + 2))).toBe('not_in_progress');
      expect(codeOf(clearAnswer(abandoned, 1, START + 2))).toBe('not_in_progress');
      expect(codeOf(toggleFlag(abandoned, 1, START + 2))).toBe('not_in_progress');
      expect(codeOf(submit(abandoned, START + 2))).toBe('already_submitted');
    });

    it('rejects an invalid abandon time', () => {
      for (const now of [Number.NaN, -1, 1.5]) {
        expect(codeOf(abandon(start(), now))).toBe('invalid_time');
      }
    });

    it('does not change a deep-frozen session', () => {
      const session = deepFreeze(start());
      const before = structuredClone(session);
      expect(codeOf(abandon(session, START + 1))).toBe('ok');
      expect(session).toEqual(before);
    });

    it('getProgress still works on an abandoned session', () => {
      let session = sessionOf(selectAnswer(start(), 2, 1, START + 1));
      session = sessionOf(toggleFlag(session, 4, START + 1));
      const abandoned = sessionOf(abandon(session, START + 2));
      const progress = getProgress(abandoned);
      expect(progress.answeredPositions).toEqual([2]);
      expect(progress.flaggedPositions).toEqual([4]);
      expect(progress.unanswered).toBe(exam.totalQuestions - 1);
    });
  });

  describe('submit', () => {
    it('submits before endsAt with submittedAt = now', () => {
      const submitted = sessionOf(submit(start(), START + 5_000));
      expect(submitted.status).toBe('submitted');
      expect(submitted.submittedAt).toBe(START + 5_000);
    });

    it('auto-submits exactly at endsAt as "expired_submitted"', () => {
      const session = start();
      const submitted = sessionOf(submit(session, session.endsAt));
      expect(submitted.status).toBe('expired_submitted');
      expect(submitted.submittedAt).toBe(session.endsAt);
    });

    it('submits after endsAt as "expired_submitted" with submittedAt = endsAt', () => {
      const session = start();
      const submitted = sessionOf(submit(session, session.endsAt + 3_600_000));
      expect(submitted.status).toBe('expired_submitted');
      expect(submitted.submittedAt).toBe(session.endsAt);
    });

    it('rejects submitting twice', () => {
      const once = sessionOf(submit(start(), START + 1));
      expect(codeOf(submit(once, START + 2))).toBe('already_submitted');
      const expired = sessionOf(submit(start(), START + durationMs));
      expect(codeOf(submit(expired, START + durationMs + 1))).toBe('already_submitted');
    });

    it('rejects an invalid submit time', () => {
      expect(codeOf(submit(start(), Number.NaN))).toBe('invalid_time');
    });
  });

  describe('getProgress', () => {
    it('counts answered, unanswered and flagged positions for the review grid', () => {
      let session = start();
      session = sessionOf(selectAnswer(session, 1, 0, START + 1));
      session = sessionOf(selectAnswer(session, 3, 1, START + 1));
      session = sessionOf(toggleFlag(session, 3, START + 1));
      session = sessionOf(toggleFlag(session, 2, START + 1));
      const progress = getProgress(session);
      expect(progress.answered).toBe(2);
      expect(progress.answeredPositions).toEqual([1, 3]);
      expect(progress.unanswered).toBe(exam.totalQuestions - 2);
      expect(progress.unansweredPositions[0]).toBe(2);
      expect(progress.flagged).toBe(2);
      expect(progress.flaggedPositions).toEqual([2, 3]);
    });
  });
});
