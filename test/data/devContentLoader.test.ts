import { describe, expect, it } from '@jest/globals';

import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';

import { createAppData } from '@/data/appData';
import {
  bundledContent,
  createDevContentService,
  DevContentError,
  type DevContentDeps,
} from '@/data/devContent';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';
import { createExamSessionService } from '@/data/services/examSessionService';

import { contentRepo, fakeBank, getExamConfig, NOW, sequentialUuids } from './fixtures';
import { createTestDatabase, rows } from './testDb';

/*
 * Development content loader (D18, D33). The real dev content is imported here directly as JSON
 * (Jest maps "@dev-content" to the stub, so the bundle is passed in as the test's own value).
 */

const REAL_BUNDLE = {
  ptce: { questions: devQuestions, forms: [devForm], flashcards: devFlashcards },
};

type Raw = Parameters<typeof rows>[0];

function count(raw: Raw, table: string, where = ''): number {
  return Number(rows(raw, `SELECT COUNT(*) AS n FROM ${table} ${where}`)[0]!.n);
}

/** Every content row, to compare whole tables before and after. */
function contentRows(raw: Raw) {
  return {
    questions: rows(raw, 'SELECT * FROM questions ORDER BY id'),
    forms: rows(raw, 'SELECT * FROM exam_forms ORDER BY id'),
    items: rows(raw, 'SELECT * FROM exam_form_items ORDER BY form_id, position'),
    versions: rows(raw, 'SELECT * FROM content_versions ORDER BY exam_id'),
    flashcards: rows(raw, 'SELECT * FROM flashcards ORDER BY id'),
  };
}

async function setup(overrides: Partial<Omit<DevContentDeps, 'db'>> = {}) {
  const test = await createTestDatabase();
  const service = createDevContentService({
    db: test.db,
    clock: () => NOW,
    getExamConfig,
    isDev: true,
    bundle: REAL_BUNDLE,
    ...overrides,
  });
  return { ...test, service };
}

function caught(run: () => unknown): DevContentError {
  try {
    run();
  } catch (error) {
    if (error instanceof DevContentError) return error;
    throw error;
  }
  throw new Error('expected a DevContentError');
}

describe('development content guard (D33)', () => {
  it('Jest maps "@dev-content" to the stub: the bundled value is null', () => {
    expect(bundledContent).toBeNull();
  });

  it('refuses the stub (null bundle) and writes nothing', async () => {
    const { service, raw } = await setup({ bundle: null });
    const error = caught(() => service.load());
    expect(error.code).toBe('not_bundled');
    expect(count(raw, 'questions')).toBe(0);
    expect(count(raw, 'exam_forms')).toBe(0);
  });

  it('refuses outside a development build even with the real content, and writes nothing', async () => {
    const { service, raw } = await setup({ isDev: false });
    expect(caught(() => service.load()).code).toBe('not_development_build');
    expect(caught(() => service.remove()).code).toBe('not_development_build');
    expect(count(raw, 'questions')).toBe(0);
  });

  it('treats anything but exactly true as not a development build', async () => {
    const { service } = await setup({ isDev: 'true' as unknown as boolean });
    expect(caught(() => service.load()).code).toBe('not_development_build');
  });

  it('createAppData builds no development content service outside development builds', async () => {
    const { db } = await createTestDatabase();
    const base = { clock: () => NOW, newId: sequentialUuids(), getExamConfig };
    const policy = freeFormsOnlyPolicy;
    expect(createAppData(db, { ...base, accessPolicy: policy }).devContent).toBeNull();
    expect(
      createAppData(db, { ...base, accessPolicy: policy, isDev: false }).devContent,
    ).toBeNull();
    const dev = createAppData(db, {
      ...base,
      accessPolicy: policy,
      isDev: true,
      devContentBundle: REAL_BUNDLE,
    });
    expect(dev.devContent?.load()).toEqual({ questionCount: 92, formCount: 1, flashcardCount: 89 });
  });

  it('in a development build with the stub (the default in Jest), loading is refused', async () => {
    const { db } = await createTestDatabase();
    const data = createAppData(db, {
      clock: () => NOW,
      newId: sequentialUuids(),
      getExamConfig,
      accessPolicy: freeFormsOnlyPolicy,
      isDev: true,
    });
    expect(caught(() => data.devContent!.load()).code).toBe('not_bundled');
  });
});

describe('loading development content', () => {
  it('writes 92 questions and 1 form: 90 drafts in PTCE-DEV-1 and 2 retired drafts in no form', async () => {
    const { service, raw } = await setup();
    expect(service.load()).toEqual({ questionCount: 92, formCount: 1, flashcardCount: 89 });
    expect(count(raw, 'questions')).toBe(92);
    expect(count(raw, 'questions', "WHERE status = 'draft' AND reviewed_by = ''")).toBe(90);
    // Replaced under new ids (owner, PROMPT 026, D43): kept so old answers still read, in no form.
    expect(
      rows(
        raw,
        "SELECT id FROM questions WHERE status = 'retired' AND reviewed_by = '' ORDER BY id",
      ),
    ).toEqual([{ id: 'PTCE-ORD-D015' }, { id: 'PTCE-ORD-D019' }]);
    expect(
      count(raw, 'exam_form_items', "WHERE question_id IN ('PTCE-ORD-D015', 'PTCE-ORD-D019')"),
    ).toBe(0);
    expect(rows(raw, 'SELECT id, exam_id, number, is_free FROM exam_forms')).toEqual([
      { id: 'PTCE-DEV-1', exam_id: 'ptce', number: 1, is_free: 1 },
    ]);
    expect(count(raw, 'exam_form_items')).toBe(90);
    // Development content does not claim an installed bank version.
    expect(count(raw, 'content_versions')).toBe(0);
  });

  it('is idempotent: loading twice gives the same rows and no duplicates', async () => {
    const { service, raw } = await setup();
    service.load();
    const first = contentRows(raw);
    expect(service.load()).toEqual({ questionCount: 92, formCount: 1, flashcardCount: 89 });
    expect(contentRows(raw)).toEqual(first);
  });

  it('leaves other content of the exam alone', async () => {
    const { service, raw, db } = await setup();
    expect(contentRepo(db).replaceExamContent('fake', fakeBank(), 1, 'free').ok).toBe(true);
    const fakeBefore = rows(raw, "SELECT * FROM questions WHERE exam_id = 'fake' ORDER BY id");
    service.load();
    expect(rows(raw, "SELECT * FROM questions WHERE exam_id = 'fake' ORDER BY id")).toEqual(
      fakeBefore,
    );
    expect(count(raw, 'content_versions')).toBe(1);
  });

  it('writes nothing when one question is invalid, and lists the problem without question text', async () => {
    const broken = devQuestions.map((q, i) => (i === 40 ? { ...q, explanation: '' } : q));
    const { service, raw } = await setup({
      bundle: { ptce: { questions: broken, forms: [devForm] } },
    });
    const error = caught(() => service.load());
    expect(error.code).toBe('invalid_content');
    expect(error.problems.join('\n')).toContain(devQuestions[40]!.id);
    expect(JSON.stringify(error)).not.toContain(devQuestions[40]!.stem);
    expect(count(raw, 'questions')).toBe(0);
    expect(count(raw, 'exam_forms')).toBe(0);
  });

  it('refuses content that is not a draft (D18), writing nothing', async () => {
    const live = devQuestions.map((q, i) =>
      i === 0 ? { ...q, status: 'live', reviewed_by: 'Someone' } : q,
    );
    const { service, raw } = await setup({
      bundle: { ptce: { questions: live, forms: [devForm] } },
    });
    const error = caught(() => service.load());
    expect(error.code).toBe('invalid_content');
    expect(error.problems).toEqual([
      'question "PTCE-MED-D001" is "live"; development content must be "draft" or a retired draft (D18)',
    ]);
    expect(count(raw, 'questions')).toBe(0);
  });

  it('refuses a draft that uses a former subtopic: only a retired question keeps one (PROMPT 026)', async () => {
    const old = devQuestions.map((q) =>
      q.id === 'PTCE-ORD-D012' ? { ...q, subtopic: 'rx-intake' } : q,
    );
    const { service, raw } = await setup({
      bundle: { ptce: { questions: old, forms: [devForm] } },
    });
    const error = caught(() => service.load());
    expect(error.code).toBe('invalid_content');
    expect(error.problems).toEqual([
      'question "PTCE-ORD-D012" uses former subtopic "rx-intake": only a retired question may keep one',
      // The refused question is then missing from the form, which is reported too.
      'form #1: position 53 (question "PTCE-ORD-D012"): question not found',
    ]);
    expect(count(raw, 'questions')).toBe(0);
  });

  it('writes nothing for any exam when a later exam in the bundle is invalid (one transaction)', async () => {
    const fake = fakeBank();
    const draftFake = {
      questions: fake.questions.map((q) => ({ ...q, status: 'draft', reviewed_by: '' })),
      forms: [{ ...fake.forms[0]!, items: fake.forms[0]!.items.slice(1) }], // too few items
    };
    const { service, raw } = await setup({ bundle: { ptce: REAL_BUNDLE.ptce, fake: draftFake } });
    expect(caught(() => service.load()).code).toBe('invalid_content');
    expect(count(raw, 'questions')).toBe(0);
  });

  it('rolls back when the database refuses a write partway through', async () => {
    const { service, raw } = await setup();
    raw.run(`CREATE TRIGGER refuse_item BEFORE INSERT ON exam_form_items WHEN NEW.position = 45
             BEGIN SELECT RAISE(ABORT, 'refused by test'); END;`);
    const error = caught(() => service.load());
    expect(error.code).toBe('storage_error');
    expect(error.message).toBe('ptce: the database rejected the change; nothing was written');
    expect(count(raw, 'questions')).toBe(0);
    expect(count(raw, 'exam_form_items')).toBe(0);
  });

  it.each([
    ['not an object', 'nope'],
    ['an exam without forms', { ptce: { questions: devQuestions } }],
    ['an unknown key', { ptce: { questions: devQuestions, forms: [], extra: 1 } }],
  ])('refuses a bundle that is %s', async (_label, bundle) => {
    const { service, raw } = await setup({ bundle });
    expect(caught(() => service.load()).code).toBe('invalid_bundle');
    expect(count(raw, 'questions')).toBe(0);
  });

  it('refuses a bundle with no exam of this app', async () => {
    const { service } = await setup({ getExamConfig: () => undefined });
    expect(caught(() => service.load()).code).toBe('invalid_bundle');
  });
});

describe('removing development content', () => {
  async function loadedWithAttempts() {
    const test = await setup();
    const { db, raw, service } = test;
    expect(contentRepo(db).replaceExamContent('fake', fakeBank(), 1, 'free').ok).toBe(true);
    service.load();
    const sessions = createExamSessionService({
      db,
      clock: () => NOW,
      newId: sequentialUuids(),
      getExamConfig,
    });
    const dev = sessions.startSimulation('ptce', 1);
    const real = sessions.startSimulation('fake', 1);
    if (!dev.ok || !real.ok) throw new Error('start failed');
    expect(count(raw, 'attempts')).toBe(2);
    expect(count(raw, 'outbox')).toBe(2);
    return { ...test, devAttempt: dev.attemptId, realAttempt: real.attemptId };
  }

  it('deletes only the draft questions, their forms and their attempts and outbox events', async () => {
    const { service, raw, realAttempt } = await loadedWithAttempts();
    const fakeContent = rows(raw, "SELECT * FROM questions WHERE exam_id = 'fake' ORDER BY id");
    expect(service.remove()).toEqual({
      questionCount: 92,
      formCount: 1,
      attemptCount: 1,
      flashcardCount: 89,
    });
    expect(count(raw, 'questions', "WHERE status = 'draft'")).toBe(0);
    expect(count(raw, 'questions', "WHERE status = 'retired' AND exam_id = 'ptce'")).toBe(0);
    expect(count(raw, 'exam_forms', "WHERE exam_id = 'ptce'")).toBe(0);
    expect(count(raw, 'exam_form_items', "WHERE form_id = 'PTCE-DEV-1'")).toBe(0);
    // The non-draft content and its attempt and outbox event are untouched.
    expect(rows(raw, "SELECT * FROM questions WHERE exam_id = 'fake' ORDER BY id")).toEqual(
      fakeContent,
    );
    expect(rows(raw, 'SELECT id FROM attempts')).toEqual([{ id: realAttempt }]);
    expect(rows(raw, 'SELECT dedupe_key FROM outbox')).toEqual([
      { dedupe_key: `attempt:${realAttempt}` },
    ]);
  });

  it('is safe to run with nothing loaded', async () => {
    const { service } = await setup();
    expect(service.remove()).toEqual({
      questionCount: 0,
      formCount: 0,
      attemptCount: 0,
      flashcardCount: 0,
    });
  });

  it('rolls back everything when a delete fails', async () => {
    const { service, raw } = await loadedWithAttempts();
    const before = {
      ...contentRows(raw),
      attempts: rows(raw, 'SELECT id FROM attempts ORDER BY id'),
      outbox: rows(raw, 'SELECT id FROM outbox ORDER BY id'),
    };
    raw.run(`CREATE TRIGGER refuse_outbox_delete BEFORE DELETE ON outbox
             BEGIN SELECT RAISE(ABORT, 'refused by test'); END;`);
    expect(caught(() => service.remove()).code).toBe('storage_error');
    expect({
      ...contentRows(raw),
      attempts: rows(raw, 'SELECT id FROM attempts ORDER BY id'),
      outbox: rows(raw, 'SELECT id FROM outbox ORDER BY id'),
    }).toEqual(before);
  });

  it('can load again after removing', async () => {
    const { service, raw } = await setup();
    service.load();
    service.remove();
    expect(service.load()).toEqual({ questionCount: 92, formCount: 1, flashcardCount: 89 });
    expect(count(raw, 'questions')).toBe(92);
  });
});

describe('development flashcards (PROMPT 016, D51)', () => {
  it('writes the 89 draft cards in content order, ids only prefixed for PTCE', async () => {
    const { service, raw } = await setup();
    service.load();
    expect(count(raw, 'flashcards', "WHERE status = 'draft' AND exam_id = 'ptce'")).toBe(89);
    const ordered = rows(raw, 'SELECT id, position FROM flashcards ORDER BY position');
    expect(ordered.map((r) => r.id)).toEqual(devFlashcards.map((c) => c.id));
    expect(ordered.map((r) => r.position)).toEqual(devFlashcards.map((_, i) => i));
    expect(
      rows(raw, 'SELECT domain, COUNT(*) AS n FROM flashcards GROUP BY domain ORDER BY domain'),
    ).toEqual([
      // The HIPAA card was removed (owner, PROMPT 026).
      { domain: 'federal_requirements', n: 9 },
      { domain: 'medications', n: 60 },
      { domain: 'order_entry', n: 10 },
      { domain: 'patient_safety', n: 10 },
    ]);
  });

  it('refuses a card that is not a draft, and writes nothing at all', async () => {
    const approved = devFlashcards.map((c, i) => (i === 5 ? { ...c, status: 'approved' } : c));
    const { service, raw } = await setup({
      bundle: { ptce: { questions: devQuestions, forms: [devForm], flashcards: approved } },
    });
    const error = caught(() => service.load());
    expect(error.code).toBe('invalid_content');
    expect(error.problems).toEqual(['flashcard "PTCE-FC-MED-D006" must be a draft']);
    expect(count(raw, 'flashcards')).toBe(0);
    expect(count(raw, 'questions')).toBe(0);
  });

  it('refuses cards with duplicate ids or another exam prefix, naming ids only', async () => {
    const bad = [...devFlashcards, devFlashcards[0], { ...devFlashcards[1], id: 'FAKE-FC-1' }];
    const { service, raw } = await setup({
      bundle: { ptce: { questions: devQuestions, forms: [devForm], flashcards: bad } },
    });
    const error = caught(() => service.load());
    expect(error.code).toBe('invalid_content');
    expect(error.problems).toEqual([
      'flashcard "FAKE-FC-1" must start with "PTCE-"',
      'flashcard id "PTCE-FC-MED-D001" is used more than once',
    ]);
    expect(JSON.stringify(error.problems)).not.toContain('Lipitor');
    expect(count(raw, 'flashcards')).toBe(0);
  });

  it('a bundle without flashcards still loads (an exam may have none)', async () => {
    const { service, raw } = await setup({
      bundle: { ptce: { questions: devQuestions, forms: [devForm] } },
    });
    expect(service.load()).toEqual({ questionCount: 92, formCount: 1, flashcardCount: 0 });
    expect(count(raw, 'flashcards')).toBe(0);
  });

  it('remove deletes only draft cards and keeps approved ones', async () => {
    const { service, raw } = await setup();
    service.load();
    raw.run(
      "INSERT INTO flashcards (id, exam_id, domain, front, back, status, position) VALUES ('FAKE-FC-1', 'fake', 'alpha', 'F', 'B', 'approved', 0)",
    );
    expect(service.remove().flashcardCount).toBe(89);
    expect(rows(raw, 'SELECT id FROM flashcards')).toEqual([{ id: 'FAKE-FC-1' }]);
  });
});
