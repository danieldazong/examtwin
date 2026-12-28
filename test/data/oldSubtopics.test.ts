import { describe, expect, it } from '@jest/globals';
import devFlashcards from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestions from '@exams/ptce/dev/dev-questions.json';
import { ptceExamConfig } from '@exams/ptce/exam.config';

import type { ExamConfig } from '@/config/schemas/examConfig';
import type { Question } from '@/config/schemas/question';
import { createAppData, type AppData } from '@/data/appData';
import { DevContentError } from '@/data/devContent';
import type { AccessPolicy } from '@/data/services/accessPolicy';
import type { AttemptResult } from '@/data/services/attemptResult';
import { loadResults, type ResultsServices } from '@/screens/results/resultsData';

import oldFlashcards from '../fixtures/before-026/dev-flashcards.json';
import oldForm from '../fixtures/before-026/dev-form-1.json';
import oldQuestions from '../fixtures/before-026/dev-questions.json';
import { ptceConfigBefore026 } from '../fixtures/before-026/ptce.config';
import { createTestDatabase, rows, type TestDatabase } from './testDb';

/*
 * PROMPT 026, item 3: a phone with real data saved before the 24 PTCE subtopics. The old config and
 * the old development content (as they were at 46cbc8c) are loaded by the real loader, and the real
 * services save practice answers and a submitted simulation with the old subtopic ids. Then the app
 * runs with today's config: before the development content is loaded again, and after.
 */

const START = 1_800_000_000_000;
const OLD_Q = oldQuestions as Question[];
const NEW_Q = devQuestions as Question[];
const NEW_BY_ID = new Map(NEW_Q.map((q) => [q.id, q] as const));

/** Every form may start, no daily limit: only the subtopics are under test. */
const OPEN: AccessPolicy = {
  canStartForm: () => ({ allowed: true }),
  canAccessSimulation: () => ({ allowed: true }),
  dailyPracticeLimit: () => null,
};

/** The questions whose subtopic changed in PROMPT 026, plus the two retired ones. */
const CHANGED = OLD_Q.filter((q) =>
  [
    'dosage-forms',
    'strengths-dosage',
    'rx-intake',
    'controlled-substances',
    'recordkeeping',
    'rems',
  ].includes(q.subtopic),
);
/** Their unscored status changed in PROMPT 026 (a swapped pretest flag): left unanswered. */
const SKIPPED_POSITIONS = new Set([26, 88]);

function appOn(db: TestDatabase['db'], config: ExamConfig, bundle: unknown, clock: () => number) {
  let next = 0;
  return createAppData(db, {
    clock,
    newId: () => `00000000-0000-4000-b000-${String((next += 1)).padStart(12, '0')}`,
    getExamConfig: (id) => (id === 'ptce' ? config : undefined),
    accessPolicy: OPEN,
    isDev: true,
    devContentBundle: bundle,
  });
}

const OLD_BUNDLE = {
  ptce: { questions: oldQuestions, forms: [oldForm], flashcards: oldFlashcards },
};
const NEW_BUNDLE = {
  ptce: { questions: devQuestions, forms: [devForm], flashcards: devFlashcards },
};

/** A phone on the old version: old content, practice answers and a submitted simulation. */
async function oldPhone() {
  const test = await createTestDatabase();
  let now = START;
  const clock = () => now;
  const old = appOn(test.db, ptceConfigBefore026, OLD_BUNDLE, clock);
  expect(old.devContent?.load()).toEqual({ questionCount: 90, formCount: 1, flashcardCount: 90 });

  // Practice: every changed question once, right on odd indexes and wrong on even ones.
  CHANGED.forEach((q, i) => {
    now += 1_000;
    const pick = i % 2 === 1 ? q.correct_index : (q.correct_index + 1) % q.options.length;
    const checked = old.practice.checkAnswer('ptce', q.id, pick, 'practice');
    if (!checked.ok) throw new Error(checked.error.code);
  });

  // A whole simulation, answered right on odd positions and wrong on even ones.
  const started = old.sessions.startSimulation('ptce', 1);
  if (!started.ok) throw new Error(started.error.code);
  const byId = new Map(OLD_Q.map((q) => [q.id, q] as const));
  const actions = oldForm.items
    .filter((item) => !SKIPPED_POSITIONS.has(item.position))
    .map((item) => {
      const q = byId.get(item.questionId)!;
      const pick =
        item.position % 2 === 1 ? q.correct_index : (q.correct_index + 1) % q.options.length;
      return { type: 'select' as const, position: item.position, optionIndex: pick };
    });
  expect(old.sessions.applyActions(started.attemptId, actions).ok).toBe(true);
  now += 40 * 60_000;
  expect(old.sessions.submit(started.attemptId).ok).toBe(true);
  now += 60_000;

  const before = old.progress.progress('ptce');
  if (!before.ok) throw new Error(before.error.code);
  return {
    test,
    clock,
    tick: (ms: number) => {
      now += ms;
    },
    attemptId: started.attemptId,
    before: before.progress,
  };
}

function storedResult(test: TestDatabase, id: string): AttemptResult {
  const row = rows(test.raw, 'SELECT result_json FROM attempts WHERE id = ?', [id])[0]!;
  return JSON.parse(String(row.result_json)) as AttemptResult;
}

const resultsServices = (app: AppData): ResultsServices => ({
  sessions: app.sessions,
  attempts: app.attempts,
  content: app.content,
  getExamConfig: (id) => (id === 'ptce' ? ptceExamConfig : undefined),
});

const answeredOf = (list: readonly { readonly answered: number }[]) =>
  list.reduce((sum, x) => sum + x.answered, 0);

describe('a phone with data saved before the 24 subtopics (PROMPT 026)', () => {
  it('really holds the old ids: in its questions, its stored result and its practice log', async () => {
    const { test, attemptId } = await oldPhone();
    const stored = storedResult(test, attemptId);
    expect(stored.subtopics.map((t) => t.subtopicId)).toEqual(
      expect.arrayContaining(['dosage-forms', 'strengths-dosage', 'rx-intake', 'rems']),
    );
    expect(
      rows(test.raw, "SELECT COUNT(*) AS n FROM questions WHERE subtopic = 'rx-intake'"),
    ).toEqual([{ n: 9 }]);
    expect(rows(test.raw, 'SELECT COUNT(*) AS n FROM practice_answers')).toEqual([
      { n: CHANGED.length },
    ]);
  });

  describe("opened with today's config, before the development content is loaded again", () => {
    it("Progress opens, keeps every domain answer, and reads a renamed topic as today's", async () => {
      const { test, clock, before } = await oldPhone();
      const app = appOn(test.db, ptceExamConfig, NEW_BUNDLE, clock);
      const after = app.progress.progress('ptce');
      if (!after.ok) throw new Error(after.error.code);
      // Nothing lost: every domain counts the same answers as before the update.
      expect(after.progress.domains).toEqual(before.domains);
      expect(after.progress.questionsAnswered).toBe(before.questionsAnswered);
      // Only today's 24 subtopics are listed, never an old id.
      expect(after.progress.subtopics.map((s) => s.subtopicId)).toEqual(
        ptceExamConfig.domains.flatMap((d) => d.subtopics.map((s) => s.id)),
      );
      // "strengths-dosage" became "doses-forms" and "rems" became "restricted-programs".
      const old = (id: string) => before.subtopics.find((s) => s.subtopicId === id)!.answered;
      const now = (id: string) =>
        after.progress.subtopics.find((s) => s.subtopicId === id)!.answered;
      expect(now('doses-forms')).toBe(old('strengths-dosage'));
      expect(now('restricted-programs')).toBe(old('rems'));
      // A split topic cannot be divided without the new content: it counts for its domain only.
      for (const domain of after.progress.domains) {
        const topics = after.progress.subtopics.filter((s) => s.domainId === domain.domainId);
        expect(answeredOf(topics)).toBeLessThanOrEqual(domain.answered);
      }
    });

    it('the old result opens, with every scored answer still counted in its domain', async () => {
      const { test, clock, attemptId } = await oldPhone();
      const app = appOn(test.db, ptceExamConfig, NEW_BUNDLE, clock);
      const state = loadResults(resultsServices(app), attemptId);
      if (state.kind !== 'ready') throw new Error(state.kind);
      for (const domain of state.result.domains) {
        const topics = state.subtopics.filter((t) => t.domainId === domain.domainId);
        expect(topics.reduce((sum, t) => sum + t.total, 0)).toBe(domain.total);
        expect(topics.reduce((sum, t) => sum + t.correct, 0)).toBe(domain.correct);
      }
      expect(state.subtopics.some((t) => t.subtopicId === 'strengths-dosage')).toBe(false);
      expect(state.subtopics.some((t) => t.subtopicId === 'rems')).toBe(false);
    });

    it('Practice offers every installed question in its domain, and never one twice', async () => {
      const { test, clock } = await oldPhone();
      const app = appOn(test.db, ptceExamConfig, NEW_BUNDLE, clock);
      const found = app.practice.eligibleQuestions('ptce');
      if (!found.ok) throw new Error(found.error.code);
      expect(found.questions).toHaveLength(90);
      // A renamed topic is offered under today's id at once.
      expect(found.questions.filter((q) => q.subtopicId === 'restricted-programs')).toHaveLength(3);
    });
  });

  describe('with an old simulation still in progress', () => {
    /** The old phone started form 1 and answered its first 30 positions, then was updated. */
    async function midSimulation() {
      const test = await createTestDatabase();
      let now = START;
      const clock = () => now;
      const old = appOn(test.db, ptceConfigBefore026, OLD_BUNDLE, clock);
      old.devContent!.load();
      const started = old.sessions.startSimulation('ptce', 1);
      if (!started.ok) throw new Error(started.error.code);
      const actions = oldForm.items.slice(0, 30).map((item) => ({
        type: 'select' as const,
        position: item.position,
        optionIndex: 0,
      }));
      expect(old.sessions.applyActions(started.attemptId, actions).ok).toBe(true);
      now += 10 * 60_000;
      const app = appOn(test.db, ptceExamConfig, NEW_BUNDLE, clock);
      return { test, app, attemptId: started.attemptId };
    }

    it('resumes with its answers before the content is loaded again, and submits', async () => {
      const { app, attemptId } = await midSimulation();
      const resumed = app.sessions.resumeActive('ptce');
      if (!resumed.ok) throw new Error(resumed.error.code);
      expect(resumed.resumed?.attemptId).toBe(attemptId);
      const answered = resumed.resumed!.session.answers.filter((a) => a.selectedIndex !== null);
      expect(answered).toHaveLength(30);
      expect(app.sessions.submit(attemptId).ok).toBe(true);
      const state = loadResults(resultsServices(app), attemptId);
      expect(state.kind).toBe('ready');
    });

    it('refuses to load content that changes its form, and changes nothing', async () => {
      const { app, test } = await midSimulation();
      const before = rows(test.raw, 'SELECT * FROM questions ORDER BY id');
      const items = rows(test.raw, 'SELECT * FROM exam_form_items ORDER BY position');
      let error: unknown = null;
      try {
        app.devContent!.load();
      } catch (thrown) {
        error = thrown;
      }
      expect(error).toBeInstanceOf(DevContentError);
      expect((error as DevContentError).code).toBe('simulation_in_progress');
      expect(rows(test.raw, 'SELECT * FROM questions ORDER BY id')).toEqual(before);
      expect(rows(test.raw, 'SELECT * FROM exam_form_items ORDER BY position')).toEqual(items);
      // The simulation still resumes.
      const resumed = app.sessions.resumeActive('ptce');
      expect(resumed.ok && resumed.resumed !== null).toBe(true);
    });

    it('once it is submitted, the content loads and its result still opens', async () => {
      const { app, test, attemptId } = await midSimulation();
      expect(app.sessions.submit(attemptId).ok).toBe(true);
      expect(app.devContent!.load()).toEqual({
        questionCount: 92,
        formCount: 1,
        flashcardCount: 89,
      });
      const state = loadResults(resultsServices(app), attemptId);
      if (state.kind !== 'ready') throw new Error(state.kind);
      expect(storedResult(test, attemptId).items.find((i) => i.position === 84)?.questionId).toBe(
        'PTCE-ORD-D019',
      );
    });

    it('loading the same content again is still allowed while it is in progress', async () => {
      const test = await createTestDatabase();
      const old = appOn(test.db, ptceConfigBefore026, OLD_BUNDLE, () => START);
      old.devContent!.load();
      expect(old.sessions.startSimulation('ptce', 1).ok).toBe(true);
      expect(old.devContent!.load().questionCount).toBe(90);
    });
  });

  describe('after the development content is loaded again', () => {
    async function reloaded() {
      const phone = await oldPhone();
      const app = appOn(phone.test.db, ptceExamConfig, NEW_BUNDLE, phone.clock);
      expect(app.devContent?.load()).toEqual({
        questionCount: 92,
        formCount: 1,
        flashcardCount: 89,
      });
      return { ...phone, app };
    }

    it("Progress counts each old answer under its question's subtopic today", async () => {
      const { app, test, attemptId } = await reloaded();
      const after = app.progress.progress('ptce');
      if (!after.ok) throw new Error(after.error.code);

      // The expected answers per subtopic, worked out from the JSON files (not the app's code).
      const expected = new Map<string, number>();
      const bump = (domainId: string, subtopicId: string | null) => {
        if (subtopicId === null) return;
        const key = `${domainId}/${subtopicId}`;
        expected.set(key, (expected.get(key) ?? 0) + 1);
      };
      const current = (domainId: string, id: string) =>
        ptceExamConfig.domains.find((d) => d.id === domainId)!.subtopics.some((s) => s.id === id);
      // Practice answers: the question's domain and subtopic as installed now.
      for (const q of CHANGED) {
        const now = NEW_BY_ID.get(q.id)!;
        bump(now.domain, current(now.domain, now.subtopic) ? now.subtopic : null);
      }
      // Simulation answers: scored and answered; the domain as saved, the subtopic as installed
      // now when it is in that domain, otherwise a former id that became exactly one subtopic.
      const renamed: Record<string, string> = {
        'strengths-dosage': 'doses-forms',
        rems: 'restricted-programs',
      };
      for (const item of storedResult(test, attemptId).items) {
        const pretest = oldForm.items.find((i) => i.position === item.position)!.isPretest;
        if (pretest || item.selectedIndex === null) continue;
        const now = NEW_BY_ID.get(item.questionId)!;
        const sameDomain = now.domain === item.domainId && current(now.domain, now.subtopic);
        bump(item.domainId, sameDomain ? now.subtopic : (renamed[item.subtopicId] ?? null));
      }
      for (const s of after.progress.subtopics) {
        expect([s.subtopicId, s.answered]).toEqual([
          s.subtopicId,
          expected.get(`${s.domainId}/${s.subtopicId}`) ?? 0,
        ]);
      }
      // Every topic that has an old answer shows it: none is empty.
      for (const key of expected.keys()) {
        const [domainId, subtopicId] = key.split('/');
        const shown = after.progress.subtopics.find(
          (s) => s.domainId === domainId && s.subtopicId === subtopicId,
        );
        expect(shown?.answered).toBeGreaterThan(0);
      }
    });

    it("the old result splits its old topics into today's, keeping every total", async () => {
      const { app, attemptId } = await reloaded();
      const state = loadResults(resultsServices(app), attemptId);
      if (state.kind !== 'ready') throw new Error(state.kind);
      for (const domain of state.result.domains) {
        const topics = state.subtopics.filter((t) => t.domainId === domain.domainId);
        expect(topics.reduce((sum, t) => sum + t.total, 0)).toBe(domain.total);
        expect(topics.reduce((sum, t) => sum + t.correct, 0)).toBe(domain.correct);
      }
      const ids = state.subtopics.map((t) => t.subtopicId);
      // Split exactly: every question of these old topics is installed in the same domain.
      for (const gone of [
        'dosage-forms',
        'strengths-dosage',
        'controlled-substances',
        'recordkeeping',
        'rems',
      ])
        expect(ids).not.toContain(gone);
      expect(ids).toEqual(
        expect.arrayContaining([
          'doses-forms',
          'cs-prescriptions',
          'cs-handling',
          'restricted-programs',
        ]),
      );
      // PTCE-MED-D016, the one question now under "storage", is a pretest item: no score.
      expect(ids).not.toContain('storage');
      // "rx-intake" cannot be split: one of its questions moved to Patient Safety and two were
      // retired. It stays, under its former name, never as a made-up topic.
      expect(
        ids.filter(
          (id) => !ptceExamConfig.domains.some((d) => d.subtopics.some((s) => s.id === id)),
        ),
      ).toEqual(['rx-intake']);
    });

    it('answer review shows each old answer with the question it answered, never its replacement', async () => {
      const { app, test, attemptId } = await reloaded();
      const stored = storedResult(test, attemptId);
      const at84 = stored.items.find((i) => i.position === 84)!;
      expect(at84.questionId).toBe('PTCE-ORD-D019');
      const read = app.content.getQuestionsByIds([at84.questionId]);
      expect(read.questions.map((q) => [q.id, q.status, q.stem])).toEqual([
        ['PTCE-ORD-D019', 'retired', OLD_Q.find((q) => q.id === 'PTCE-ORD-D019')!.stem],
      ]);
      expect(read.questions[0]!.correct_index).toBe(at84.correctIndex);
    });

    it('Practice never offers a retired question, and every topic it lists with questions has them', async () => {
      const { app, tick } = await reloaded();
      const found = app.practice.eligibleQuestions('ptce');
      if (!found.ok) throw new Error(found.error.code);
      const ids = found.questions.map((q) => q.id);
      expect(ids).toHaveLength(90);
      expect(ids).not.toContain('PTCE-ORD-D015');
      expect(ids).not.toContain('PTCE-ORD-D019');
      for (const q of found.questions) {
        const domain = ptceExamConfig.domains.find((d) => d.id === q.domainId)!;
        expect(domain.subtopics.map((s) => s.id)).toContain(q.subtopicId);
      }
      // The Question of the Day never picks one either.
      for (let day = 0; day < 60; day += 1) {
        tick(24 * 60 * 60_000);
        const today = app.practice.questionOfTheDay('ptce');
        if (!today.ok) throw new Error(today.error.code);
        expect(today.today).not.toBeNull();
        expect(['PTCE-ORD-D015', 'PTCE-ORD-D019']).not.toContain(today.today!.question.id);
      }
    });

    it('a retake of the old simulation never offers a retired question', async () => {
      const { app, attemptId } = await reloaded();
      const built = app.practice.buildSet(
        'ptce',
        { kind: 'retake', attemptId },
        { size: 50, seed: 1 },
      );
      if (!built.ok) throw new Error(built.error.code);
      const ids = built.questions.map((q) => q.id);
      expect(ids.length).toBeGreaterThan(0);
      expect(ids).not.toContain('PTCE-ORD-D015');
      expect(ids).not.toContain('PTCE-ORD-D019');
    });
  });
});
