import { describe, expect, it } from '@jest/globals';

import {
  abandon,
  isPlainJson,
  restoreSession,
  selectAnswer,
  startSession,
  submit,
  toggleFlag,
  type ExamSession,
  type RestoreResult,
} from '@/engine';

import {
  buildValidForm,
  deepFreeze,
  ENGINE_EXAMS,
  sessionOf,
  STEM_MARKER,
} from '../helpers/examBuilders';

const START = 1_800_000_000_000; // a fixed instant (epoch ms); tests never read the clock

/** JSON.stringify then JSON.parse: what a save and a later load do. */
function roundTrip(session: ExamSession): unknown {
  return JSON.parse(JSON.stringify(session)) as unknown;
}

function codeOf(result: RestoreResult): string {
  return result.ok ? 'ok' : result.error.code;
}

/** A plain, editable copy of a stored session for tampering. */
type Editable = Record<string, unknown> & {
  items: Record<string, unknown>[];
  answers: Record<string, unknown>[];
};

function editable(session: ExamSession): Editable {
  return roundTrip(session) as Editable;
}

describe.each(ENGINE_EXAMS)('session persistence (%s)', (_name, exam) => {
  const durationMs = exam.minutes * 60_000;
  const { form, questionsById } = buildValidForm(exam);

  function restore(stored: unknown, now = START + 10_000): RestoreResult {
    return restoreSession({ stored, form, examConfig: exam, questionsById, now });
  }

  function started(): ExamSession {
    return sessionOf(startSession({ form, examConfig: exam, questionsById, now: START }));
  }

  /** In progress, with answers on the first and last items and a flag on the second. */
  function inProgress(): ExamSession {
    let session = started();
    session = sessionOf(selectAnswer(session, 1, 2, START + 1_000));
    session = sessionOf(toggleFlag(session, 2, START + 2_000));
    session = sessionOf(selectAnswer(session, exam.totalQuestions, 0, START + 3_000));
    return session;
  }

  const statuses: [string, () => ExamSession][] = [
    ['in_progress', inProgress],
    ['submitted', () => sessionOf(submit(inProgress(), START + 4_000))],
    ['expired_submitted', () => sessionOf(submit(inProgress(), START + durationMs + 5_000))],
    ['abandoned', () => sessionOf(abandon(inProgress(), START + 4_000))],
  ];

  describe('JSON round trip', () => {
    it.each(statuses)('restores an equal %s session', (status, make) => {
      const session = make();
      expect(session.status).toBe(status);
      expect(isPlainJson(session)).toBe(true);
      const result = restore(roundTrip(session));
      expect(result).toEqual({ ok: true, session, mustAutoSubmit: false });
    });

    it('also accepts the JSON string itself', () => {
      const session = inProgress();
      expect(restore(JSON.stringify(session))).toEqual({
        ok: true,
        session,
        mustAutoSubmit: false,
      });
    });

    it('restores a fresh session with no answers', () => {
      const session = started();
      expect(restore(roundTrip(session))).toEqual({ ok: true, session, mustAutoSubmit: false });
    });

    it('does not change its input (deep-frozen)', () => {
      const stored = deepFreeze(roundTrip(inProgress()));
      const before = structuredClone(stored);
      expect(codeOf(restore(stored))).toBe('ok');
      expect(stored).toEqual(before);
    });
  });

  describe('time up while away', () => {
    it('reports mustAutoSubmit for an in-progress session at endsAt', () => {
      const session = inProgress();
      const result = restore(roundTrip(session), session.endsAt);
      expect(result).toEqual({ ok: true, session, mustAutoSubmit: true });
    });

    it('reports mustAutoSubmit long after endsAt, and submit then auto-submits', () => {
      const session = inProgress();
      const now = session.endsAt + 86_400_000;
      const result = restore(roundTrip(session), now);
      expect(result.ok && result.mustAutoSubmit).toBe(true);
      if (result.ok) {
        const submitted = sessionOf(submit(result.session, now));
        expect(submitted.status).toBe('expired_submitted');
        expect(submitted.submittedAt).toBe(session.endsAt);
      }
    });

    it('does not report mustAutoSubmit 1 ms before endsAt', () => {
      const session = inProgress();
      const result = restore(roundTrip(session), session.endsAt - 1);
      expect(result.ok && result.mustAutoSubmit).toBe(false);
    });

    it.each(statuses.slice(1))('never reports mustAutoSubmit for a %s session', (_s, make) => {
      const session = make();
      const result = restore(roundTrip(session), session.endsAt + 1);
      expect(result).toEqual({ ok: true, session, mustAutoSubmit: false });
    });
  });

  describe('rejects', () => {
    it('a session for another exam', () => {
      const stored = { ...editable(inProgress()), examId: 'other' };
      expect(codeOf(restore(stored))).toBe('exam_mismatch');
    });

    it('a session for another form', () => {
      const stored = { ...editable(inProgress()), formId: 'OTHER-FORM-9' };
      expect(codeOf(restore(stored))).toBe('form_mismatch');
    });

    it.each([
      ['1 ms later', 1],
      ['1 ms earlier', -1],
      ['an hour later', 3_600_000],
    ])('a tampered endsAt (%s)', (_label, delta) => {
      const session = inProgress();
      const stored = { ...editable(session), endsAt: session.endsAt + delta };
      expect(codeOf(restore(stored))).toBe('invalid_timestamps');
    });

    it('an answeredAt before startedAt', () => {
      const stored = editable(inProgress());
      stored.answers[0] = { ...stored.answers[0], answeredAt: START - 1 };
      expect(codeOf(restore(stored))).toBe('invalid_timestamps');
    });

    it('an answeredAt at endsAt', () => {
      const session = inProgress();
      const stored = editable(session);
      stored.answers[0] = { ...stored.answers[0], answeredAt: session.endsAt };
      expect(codeOf(restore(stored))).toBe('invalid_timestamps');
    });

    it('an answeredAt after a submit', () => {
      const session = sessionOf(submit(inProgress(), START + 4_000));
      const stored = editable(session);
      stored.answers[0] = { ...stored.answers[0], answeredAt: START + 4_001 };
      expect(codeOf(restore(stored))).toBe('invalid_timestamps');
    });

    it('an answer with an option but no answeredAt', () => {
      const stored = editable(inProgress());
      stored.answers[0] = { ...stored.answers[0], answeredAt: null };
      expect(codeOf(restore(stored))).toBe('answer_mismatch');
    });

    it('an unknown position', () => {
      const stored = editable(inProgress());
      const last = stored.items.length - 1;
      stored.items[last] = { ...stored.items[last], position: exam.totalQuestions + 1 };
      expect(codeOf(restore(stored))).toBe('item_mismatch');
    });

    it('an extra item at an unknown position', () => {
      const stored = editable(inProgress());
      stored.items.push({ ...stored.items[0], position: exam.totalQuestions + 1 });
      stored.answers.push({ selectedIndex: null, flagged: false, answeredAt: null });
      expect(codeOf(restore(stored))).toBe('item_mismatch');
    });

    it('an item swapped to another question', () => {
      const stored = editable(inProgress());
      stored.items[0] = { ...stored.items[0], questionId: stored.items[1]!.questionId };
      expect(codeOf(restore(stored))).toBe('item_mismatch');
    });

    it('a pretest flag that does not match the form', () => {
      const stored = editable(inProgress());
      stored.items[0] = { ...stored.items[0], isPretest: !stored.items[0]!.isPretest };
      expect(codeOf(restore(stored))).toBe('item_mismatch');
    });

    it('options that no longer match the question', () => {
      const stored = editable(inProgress());
      stored.items[0] = { ...stored.items[0], options: ['W', 'X', 'Y', 'Z'] };
      expect(codeOf(restore(stored))).toBe('item_mismatch');
    });

    it('a missing answer', () => {
      const stored = editable(inProgress());
      stored.answers.pop();
      expect(codeOf(restore(stored))).toBe('answer_mismatch');
    });

    it('an option index out of range', () => {
      const stored = editable(inProgress());
      stored.answers[0] = { ...stored.answers[0], selectedIndex: exam.optionsPerQuestion };
      expect(codeOf(restore(stored))).toBe('option_out_of_range');
    });

    it.each([
      ['at the top level', (s: Editable) => ({ ...s, isAdmin: true })],
      ['in an item', (s: Editable) => ({ ...s, items: [{ ...s.items[0], extra: 1 }] })],
      [
        'in an answer',
        (s: Editable) => ({ ...s, answers: [{ ...s.answers[0], correctIndex: 0 }] }),
      ],
    ])('extra unknown keys %s', (_label, tamper) => {
      const result = restore(tamper(editable(inProgress())));
      expect(codeOf(result)).toBe('invalid_shape');
    });

    it.each([
      ['undefined', undefined],
      ['a number', 42],
      ['null', null],
      ['an array', []],
      ['a broken JSON string', '{"examId": "x",'],
      ['an empty string', ''],
      ['a function', () => inProgress()],
      ['a symbol', Symbol('session')],
      ['a bigint', BigInt(1)],
      ['a Map', new Map([['examId', exam.id]])],
      ['a Date', new Date(0)],
    ])('non-JSON or non-session input: %s', (_label, stored) => {
      expect(['invalid_json', 'invalid_shape']).toContain(codeOf(restore(stored)));
    });

    it.each([
      ['an undefined value', (s: Editable) => ({ ...s, submittedAt: undefined })],
      ['NaN', (s: Editable) => ({ ...s, startedAt: Number.NaN })],
      ['Infinity', (s: Editable) => ({ ...s, endsAt: Number.POSITIVE_INFINITY })],
      ['a Date value', (s: Editable) => ({ ...s, startedAt: new Date(START) })],
      ['a Set of items', (s: Editable) => ({ ...s, items: new Set(s.items) })],
      [
        'a class instance',
        (s: Editable) => Object.assign(Object.create({ hostile: true }) as object, s),
      ],
    ])('a session containing %s', (_label, tamper) => {
      expect(codeOf(restore(tamper(editable(inProgress()))))).toBe('invalid_json');
    });

    it('deeply nested input without throwing', () => {
      let nested: unknown = 'x';
      for (let i = 0; i < 10_000; i += 1) nested = [nested];
      expect(codeOf(restore(nested))).toBe('invalid_json');
      expect(codeOf(restore(JSON.stringify(nested)))).toBe('invalid_json');
    });

    it('a value whose getter throws, without throwing', () => {
      const hostile = editable(inProgress());
      Object.defineProperty(hostile, 'examId', {
        enumerable: true,
        get() {
          throw new Error('boom');
        },
      });
      expect(() => restore(hostile)).not.toThrow();
      expect(codeOf(restore(hostile))).toBe('invalid_json');
    });

    it.each([
      ['a wrong schemaVersion', (s: Editable) => ({ ...s, schemaVersion: 2 })],
      ['an unknown status', (s: Editable) => ({ ...s, status: 'paused' })],
      ['a negative startedAt', (s: Editable) => ({ ...s, startedAt: -1 })],
      ['a fractional time', (s: Editable) => ({ ...s, startedAt: START + 0.5 })],
      ['a missing field', ({ abandonedAt: _drop, ...rest }: Editable) => rest],
      ['a lowercase formId', (s: Editable) => ({ ...s, formId: 'ptce-form-1' })],
      ['no items', (s: Editable) => ({ ...s, items: [], answers: [] })],
    ])('%s', (_label, tamper) => {
      expect(codeOf(restore(tamper(editable(inProgress()))))).toBe('invalid_shape');
    });

    it.each([
      ['in progress with submittedAt', 'in_progress', { submittedAt: START + 5 }],
      ['submitted without submittedAt', 'submitted', { submittedAt: null }],
      ['submitted at endsAt', 'submitted', { submittedAt: START + durationMs }],
      ['submitted before startedAt', 'submitted', { submittedAt: START - 1 }],
      ['expired before endsAt', 'expired_submitted', { submittedAt: START + 5 }],
      ['abandoned without abandonedAt', 'abandoned', { abandonedAt: null }],
      ['abandoned at endsAt', 'abandoned', { abandonedAt: START + durationMs }],
      ['abandoned and submitted', 'abandoned', { abandonedAt: START + 5, submittedAt: START + 5 }],
    ])('status timestamps that do not fit: %s', (_label, status, fields) => {
      const stored = { ...editable(started()), status, submittedAt: null, abandonedAt: null };
      expect(codeOf(restore({ ...stored, ...fields }))).toBe('invalid_timestamps');
    });

    it('an invalid now', () => {
      for (const now of [Number.NaN, -1, 1.5]) {
        expect(codeOf(restore(roundTrip(inProgress()), now))).toBe('invalid_time');
      }
    });

    it('an invalid form, listing its problems', () => {
      const result = restoreSession({
        stored: roundTrip(inProgress()),
        form: { ...form, exam: 'other' },
        examConfig: exam,
        questionsById,
        now: START,
      });
      expect(codeOf(result)).toBe('invalid_form');
      if (!result.ok)
        expect(result.error.formErrors?.map((e) => e.code)).toEqual(['exam_mismatch']);
    });
  });

  it('never puts question or option text in its messages', () => {
    const session = inProgress();
    const stored = editable(session);
    stored.items[0] = { ...stored.items[0], options: [STEM_MARKER, 'X', 'Y', 'Z'] };
    const result = restore(stored);
    expect(codeOf(result)).toBe('item_mismatch');
    if (!result.ok) {
      expect(JSON.stringify(result.error)).not.toContain(STEM_MARKER);
      expect(JSON.stringify(result.error)).not.toContain('Choice');
    }
    const shape = restore({ ...stored, items: [{ ...stored.items[0], options: [7] }] });
    if (!shape.ok) expect(JSON.stringify(shape.error)).not.toContain(STEM_MARKER);
  });
});
