import { describe, expect, it } from '@jest/globals';

import type { Question } from '@/config/schemas/question';
import { createContentRepository } from '@/data/repositories/contentRepository';

import { fakeExamConfig } from '../fixtures/fakeExam.config';
import { STEM_MARKER } from '../helpers/examBuilders';
import { contentRepo, fakeBank, getExamConfig, NOW, ptceDevBank, type Bank } from './fixtures';
import { createTestDatabase, rows } from './testDb';

function count(raw: Parameters<typeof rows>[0], table: string): number {
  return Number(rows(raw, `SELECT COUNT(*) AS n FROM ${table}`)[0]!.n);
}

function allCounts(raw: Parameters<typeof rows>[0]) {
  return {
    questions: count(raw, 'questions'),
    forms: count(raw, 'exam_forms'),
    items: count(raw, 'exam_form_items'),
    versions: count(raw, 'content_versions'),
  };
}

const EMPTY = { questions: 0, forms: 0, items: 0, versions: 0 };

describe.each([
  ['fake', fakeBank, 20],
  ['ptce', ptceDevBank, 90],
] as const)('content import and read back (%s)', (examId, makeBank, formSize) => {
  it('imports the bank and reads everything back equal', async () => {
    const { db, raw } = await createTestDatabase();
    const repo = contentRepo(db);
    const bank: Bank = makeBank();
    expect(repo.replaceExamContent(examId, bank, 3, 'free')).toEqual({
      ok: true,
      questionCount: bank.questions.length,
      formCount: bank.forms.length,
    });

    const read = repo.getQuestionsByIds(bank.questions.map((q) => q.id));
    expect(read).toEqual({ ok: true, questions: bank.questions, missing: [], invalid: [] });

    for (const form of bank.forms) {
      expect(repo.getForm(examId, form.number)).toEqual({ ok: true, form });
      expect(repo.getFormById(form.id)).toEqual({ ok: true, form });
      expect(form.items).toHaveLength(formSize);
    }
    expect(repo.listForms(examId)).toEqual({
      ok: true,
      forms: bank.forms.map((f) => ({ id: f.id, examId, number: f.number, isFree: f.isFree })),
    });
    expect(repo.getContentVersion(examId)).toEqual({
      ok: true,
      version: { examId, bankVersion: 3, tier: 'free', installedAt: NOW },
    });
    expect(allCounts(raw)).toEqual({
      questions: bank.questions.length,
      forms: bank.forms.length,
      items: bank.forms.length * formSize,
      versions: 1,
    });
  });
});

describe('content import validation', () => {
  it('writes nothing and lists the problem when one question is invalid', async () => {
    const { db, raw } = await createTestDatabase();
    const bank = fakeBank();
    const broken = bank.questions.map((q, i) => (i === 3 ? { ...q, explanation: '' } : q));
    const result = contentRepo(db).replaceExamContent(
      'fake',
      { ...bank, questions: broken },
      1,
      'free',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('invalid_content');
      expect(result.error.problems).toContain(
        `question "${bank.questions[3]!.id}": explanation: explanation must not be empty: every answer needs grounded feedback`,
      );
      expect(JSON.stringify(result.error)).not.toContain(STEM_MARKER);
    }
    expect(allCounts(raw)).toEqual(EMPTY);
  });

  it('keeps the old content when a re-import has an invalid question', async () => {
    const { db, raw } = await createTestDatabase();
    const repo = contentRepo(db);
    const bank = fakeBank();
    expect(repo.replaceExamContent('fake', bank, 1, 'free').ok).toBe(true);
    const before = allCounts(raw);
    const broken = bank.questions.map((q, i) => (i === 0 ? { ...q, options: ['Only one'] } : q));
    expect(repo.replaceExamContent('fake', { ...bank, questions: broken }, 2, 'premium').ok).toBe(
      false,
    );
    expect(allCounts(raw)).toEqual(before);
    expect(repo.getContentVersion('fake')).toEqual({
      ok: true,
      version: { examId: 'fake', bankVersion: 1, tier: 'free', installedAt: NOW },
    });
  });

  it('writes nothing when a form is invalid, and names the form', async () => {
    const { db, raw } = await createTestDatabase();
    const bank = fakeBank();
    const badForm = { ...bank.forms[0]!, items: bank.forms[0]!.items.slice(1) };
    const result = contentRepo(db).replaceExamContent(
      'fake',
      { ...bank, forms: [badForm] },
      1,
      'free',
    );
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_content');
    if (!result.ok)
      expect(result.error.problems?.some((p) => p.startsWith('form #1: '))).toBe(true);
    expect(allCounts(raw)).toEqual(EMPTY);
  });

  it('rejects duplicate question ids and duplicate form numbers', async () => {
    const { db } = await createTestDatabase();
    const bank = fakeBank();
    const result = contentRepo(db).replaceExamContent(
      'fake',
      {
        questions: [...bank.questions, bank.questions[0]!],
        forms: [bank.forms[0]!, { ...bank.forms[1]!, number: 1, isFree: true }],
      },
      1,
      'free',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.problems).toEqual(
        expect.arrayContaining([
          `question "${bank.questions[0]!.id}" appears more than once`,
          'form number 1 appears more than once',
        ]),
      );
    }
  });

  it('rejects a question for another exam', async () => {
    const { db } = await createTestDatabase();
    const bank = fakeBank();
    const questions = bank.questions.map((q, i) => (i === 0 ? { ...q, exam: 'ptce' } : q));
    const result = contentRepo(db).replaceExamContent('fake', { questions, forms: [] }, 1, 'free');
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_content');
  });

  it('rejects question ids that already belong to another exam, writing nothing', async () => {
    const { db, raw } = await createTestDatabase();
    // "FAKE-TWO-..." is a valid id for both exam "fake" (prefix "FAKE-") and exam "fake-two"
    // (prefix "FAKE-TWO-"), so only the cross-exam ownership check can catch the clash.
    const twoConfig = { ...fakeExamConfig, id: 'fake-two', field: 'fakefield' };
    const repo = createContentRepository({
      db,
      clock: () => NOW,
      getExamConfig: (id) => (id === 'fake-two' ? twoConfig : getExamConfig(id)),
    });
    const bank = fakeBank();
    const shared = { ...bank.questions[0]!, id: 'FAKE-TWO-SYN-0001' };
    const fakeImport = { ...bank, questions: [...bank.questions, shared] };
    expect(repo.replaceExamContent('fake', fakeImport, 1, 'free').ok).toBe(true);
    const before = allCounts(raw);
    const clashing = [{ ...shared, exam: 'fake-two' }];
    const result = repo.replaceExamContent(
      'fake-two',
      { questions: clashing, forms: [] },
      1,
      'free',
    );
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_content');
    if (!result.ok) {
      expect(result.error.problems).toEqual([
        'question "FAKE-TWO-SYN-0001" already belongs to another exam',
      ]);
    }
    expect(allCounts(raw)).toEqual(before);
  });

  it('rejects questions whose ids lack the exam prefix, writing nothing', async () => {
    const { db, raw } = await createTestDatabase();
    const bank = fakeBank();
    const questions = bank.questions.map((q, i) => (i === 0 ? { ...q, id: 'PTCE-SYN-0001' } : q));
    const result = contentRepo(db).replaceExamContent('fake', { questions, forms: [] }, 1, 'free');
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_content');
    expect(allCounts(raw).questions).toBe(0);
  });

  it.each([
    ['an unknown exam', 'nope', 1, 'free', 'unknown_exam'],
    ['an invalid exam id', 'Not A Slug', 1, 'free', 'invalid_input'],
    ['a bank version of 0', 'fake', 0, 'free', 'invalid_input'],
    ['an unknown tier', 'fake', 1, 'gold', 'invalid_input'],
  ] as const)('rejects %s', async (_label, examId, version, tier, code) => {
    const { db, raw } = await createTestDatabase();
    // The tier is deliberately invalid in one case; the repository must check it at runtime.
    const result = contentRepo(db).replaceExamContent(examId, fakeBank(), version, tier as 'free');
    expect(result.ok ? 'ok' : result.error.code).toBe(code);
    expect(allCounts(raw)).toEqual(EMPTY);
  });

  it('rejects an empty bank and a non-array bank', async () => {
    const { db } = await createTestDatabase();
    const repo = contentRepo(db);
    expect(repo.replaceExamContent('fake', { questions: [], forms: [] }, 1, 'free').ok).toBe(false);
    const notArrays = { questions: 'x', forms: null } as unknown as Bank;
    expect(repo.replaceExamContent('fake', notArrays, 1, 'free').ok).toBe(false);
  });

  it('rejects an invalid exam config', async () => {
    const { db } = await createTestDatabase();
    const repo = createContentRepository({
      db,
      clock: () => NOW,
      getExamConfig: () => ({ ...fakeExamConfig, minutes: -1 }),
    });
    const result = repo.replaceExamContent('fake', fakeBank(), 1, 'free');
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_exam_config');
  });

  it('rejects an invalid clock value', async () => {
    const { db } = await createTestDatabase();
    const result = contentRepo(db, Number.NaN).replaceExamContent('fake', fakeBank(), 1, 'free');
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
  });
});

describe('content transactions and replacement', () => {
  it('re-import replaces the old content', async () => {
    const { db, raw } = await createTestDatabase();
    const bank = fakeBank();
    expect(contentRepo(db, NOW).replaceExamContent('fake', bank, 1, 'free').ok).toBe(true);
    const smaller: Bank = { questions: bank.questions, forms: [bank.forms[1]!] };
    const repo = contentRepo(db, NOW + 5);
    expect(repo.replaceExamContent('fake', smaller, 2, 'premium').ok).toBe(true);
    expect(repo.listForms('fake')).toEqual({
      ok: true,
      forms: [{ id: 'FAKE-FORM-2', examId: 'fake', number: 2, isFree: false }],
    });
    expect(repo.getForm('fake', 1)).toEqual({ ok: true, form: null });
    expect(repo.getContentVersion('fake')).toEqual({
      ok: true,
      version: { examId: 'fake', bankVersion: 2, tier: 'premium', installedAt: NOW + 5 },
    });
    expect(allCounts(raw)).toEqual({ questions: 20, forms: 1, items: 20, versions: 1 });
  });

  it('re-import with changed question text replaces the stored question', async () => {
    const { db } = await createTestDatabase();
    const repo = contentRepo(db);
    const bank = fakeBank();
    repo.replaceExamContent('fake', bank, 1, 'free');
    const edited: Question = {
      ...bank.questions[0]!,
      explanation: 'Edited explanation.',
      version: 2,
    };
    repo.replaceExamContent(
      'fake',
      { ...bank, questions: [edited, ...bank.questions.slice(1)] },
      2,
      'free',
    );
    expect(repo.getQuestionsByIds([edited.id]).questions).toEqual([edited]);
  });

  it('rolls back every write when the database fails part-way', async () => {
    const { db, raw } = await createTestDatabase();
    const repo = contentRepo(db);
    const bank = fakeBank();
    expect(repo.replaceExamContent('fake', bank, 1, 'free').ok).toBe(true);
    const before = rows(raw, 'SELECT id, explanation FROM questions ORDER BY id');
    // Make the database refuse the second form, after the questions have been rewritten.
    raw.run(`CREATE TRIGGER refuse_form BEFORE INSERT ON exam_forms WHEN NEW.number = 2
             BEGIN SELECT RAISE(ABORT, 'refused by test'); END;`);
    const edited = bank.questions.map((q) => ({
      ...q,
      explanation: 'Changed in the failed import.',
    }));
    const result = repo.replaceExamContent('fake', { ...bank, questions: edited }, 2, 'premium');
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'database_error',
        message: 'the database rejected the change; nothing was written',
      },
    });
    expect(rows(raw, 'SELECT id, explanation FROM questions ORDER BY id')).toEqual(before);
    expect(allCounts(raw)).toEqual({ questions: 20, forms: 2, items: 40, versions: 1 });
    expect(repo.getContentVersion('fake').ok && repo.getContentVersion('fake')).toMatchObject({
      version: { bankVersion: 1, tier: 'free' },
    });
  });

  it('deleting a form cascades to its items', async () => {
    const { db, raw } = await createTestDatabase();
    contentRepo(db).replaceExamContent('fake', fakeBank(), 1, 'free');
    raw.run(`DELETE FROM exam_forms WHERE id = 'FAKE-FORM-1'`);
    expect(count(raw, 'exam_form_items')).toBe(20);
    expect(
      rows(raw, `SELECT COUNT(*) AS n FROM exam_form_items WHERE form_id = 'FAKE-FORM-1'`),
    ).toEqual([{ n: 0 }]);
    expect(count(raw, 'questions')).toBe(20);
  });

  it('refuses to delete a question that a form still uses', async () => {
    const { db, raw } = await createTestDatabase();
    const bank = fakeBank();
    contentRepo(db).replaceExamContent('fake', bank, 1, 'free');
    expect(() => raw.run(`DELETE FROM questions WHERE id = ?`, [bank.questions[0]!.id])).toThrow(
      /FOREIGN KEY/,
    );
  });
});

describe('content reads validate stored rows', () => {
  async function imported() {
    const test = await createTestDatabase();
    const bank = fakeBank();
    contentRepo(test.db).replaceExamContent('fake', bank, 1, 'free');
    return { ...test, bank, repo: contentRepo(test.db) };
  }

  it.each([
    [
      'options_json that is not JSON',
      `options_json = 'not json'`,
      'options_json: is not valid JSON',
    ],
    ['an empty stem', `stem = ''`, 'stem: stem must not be empty'],
    [
      'an out-of-range correct_index',
      `correct_index = 9`,
      'correct_index: correct_index 9 is out of range for 4 options',
    ],
    ['an unknown status', `status = 'published'`, undefined],
    ['options_json that is an object', `options_json = '{"a":1}'`, undefined],
  ])('reports a stored row with %s instead of returning it', async (_label, change, problem) => {
    const { raw, bank, repo } = await imported();
    const target = bank.questions[2]!;
    raw.run(`UPDATE questions SET ${change} WHERE id = ?`, [target.id]);
    const read = repo.getQuestionsByIds(bank.questions.map((q) => q.id));
    expect(read.questions).toHaveLength(bank.questions.length - 1);
    expect(read.questions.map((q) => q.id)).not.toContain(target.id);
    expect(read.invalid).toHaveLength(1);
    expect(read.invalid[0]!.id).toBe(target.id);
    if (problem !== undefined) expect(read.invalid[0]!.problems).toContain(problem);
    expect(JSON.stringify(read.invalid)).not.toContain(STEM_MARKER);
  });

  it('reports missing and malformed ids, keeps the requested order and drops duplicates', async () => {
    const { bank, repo } = await imported();
    const [a, b] = [bank.questions[5]!, bank.questions[1]!];
    const read = repo.getQuestionsByIds([a.id, 'NOPE-1', b.id, a.id, 'not an id']);
    expect(read.questions).toEqual([a, b]);
    expect(read.missing).toEqual(['NOPE-1', 'not an id']);
    expect(read.invalid).toEqual([]);
  });

  it('reads many ids in chunks', async () => {
    const { bank, repo } = await imported();
    const ids = [
      ...bank.questions.map((q) => q.id),
      ...Array.from({ length: 1200 }, (_, i) => `X-${i}`),
    ];
    const read = repo.getQuestionsByIds(ids);
    expect(read.questions).toHaveLength(20);
    expect(read.missing).toHaveLength(1200);
  });

  it('returns null for an unknown form and an exam with no content', async () => {
    const { repo } = await imported();
    expect(repo.getForm('fake', 3)).toEqual({ ok: true, form: null });
    expect(repo.getFormById('NOPE-FORM')).toEqual({ ok: true, form: null });
    expect(repo.listForms('ptce')).toEqual({ ok: true, forms: [] });
    expect(repo.getContentVersion('ptce')).toEqual({ ok: true, version: null });
  });

  it('reports a stored form with an invalid item', async () => {
    const { raw, repo } = await imported();
    raw.run(
      `UPDATE exam_form_items SET position = 0 WHERE form_id = 'FAKE-FORM-1' AND position = 1`,
    );
    const read = repo.getForm('fake', 1);
    expect(read.ok ? 'ok' : read.error.code).toBe('invalid_stored_data');
  });

  it('reports a stored form row with a bad number in listForms', async () => {
    const { raw, repo } = await imported();
    raw.run(`UPDATE exam_forms SET number = -4 WHERE id = 'FAKE-FORM-2'`);
    const read = repo.listForms('fake');
    expect(read.ok ? 'ok' : read.error.code).toBe('invalid_stored_data');
  });

  it('reports a corrupted content version', async () => {
    const { raw, repo } = await imported();
    raw.run(`UPDATE content_versions SET bank_version = 0`);
    const read = repo.getContentVersion('fake');
    expect(read.ok ? 'ok' : read.error.code).toBe('invalid_stored_data');
  });
});
