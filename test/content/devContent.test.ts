import { describe, expect, it, jest } from '@jest/globals';

import devFlashcardsJson from '@exams/ptce/dev/dev-flashcards.json';
import devForm from '@exams/ptce/dev/dev-form-1.json';
import devQuestionsJson from '@exams/ptce/dev/dev-questions.json';
import { ptceExamConfig } from '@exams/ptce/exam.config';

import { formatZodIssues } from '@/config/schemas/common';
import {
  flashcardSchema,
  validateFlashcardsForExam,
  type Flashcard,
} from '@/config/schemas/flashcard';
import { questionSchema, validateQuestionForExam, type Question } from '@/config/schemas/question';
import {
  getProgress,
  scoreSession,
  selectAnswer,
  startSession,
  submit,
  validateExamForm,
  type ExamSession,
  type ScoreReport,
} from '@/engine';

/** The parts of node:fs this test uses (@types/node is not installed). */
interface FsSubset {
  readdirSync(
    path: string,
    options: { withFileTypes: true },
  ): {
    name: string;
    isDirectory(): boolean;
  }[];
  readFileSync(path: string, encoding: 'utf8'): string;
}
const fs = jest.requireActual<FsSubset>('node:fs');

const devQuestions: unknown[] = devQuestionsJson;
const START = 1_800_000_000_000; // a fixed instant (epoch ms); tests never read the clock

const ID_PREFIX_BY_DOMAIN: Record<string, string> = {
  medications: 'MED',
  patient_safety: 'SAF',
  order_entry: 'ORD',
  federal_requirements: 'FED',
};

function parsedQuestions(): Question[] {
  return devQuestions.map((raw) => questionSchema.parse(raw));
}

function lookup(): ReadonlyMap<string, unknown> {
  return new Map(parsedQuestions().map((q) => [q.id, q] as const));
}

/** Replaced under new ids (owner, PROMPT 026, D43): kept as retired drafts, in no form. */
const RETIRED = ['PTCE-ORD-D015', 'PTCE-ORD-D019'];
/** Moved to another domain by the owner (PROMPT 026): the id keeps its first domain's name. */
const MOVED_DOMAIN: Record<string, string> = { 'PTCE-ORD-D013': 'patient_safety' };

describe('PTCE development questions', () => {
  it('has exactly 92 questions: 90 drafts and the 2 retired ones', () => {
    expect(devQuestions).toHaveLength(92);
    expect(
      parsedQuestions()
        .filter((q) => q.status === 'retired')
        .map((q) => q.id),
    ).toEqual(RETIRED);
  });

  it('every question passes questionSchema', () => {
    const problems = devQuestions.flatMap((raw, i) => {
      const result = questionSchema.safeParse(raw);
      return result.success ? [] : formatZodIssues(result.error).map((p) => `#${i}: ${p}`);
    });
    expect(problems).toEqual([]);
  });

  it('every question fits the PTCE config', () => {
    const problems = parsedQuestions().flatMap(
      (q) => validateQuestionForExam(q, ptceExamConfig).errors,
    );
    expect(problems).toEqual([]);
  });

  it('every question is a draft, or one of the 2 retired drafts, with no reviewer (never "reviewed" or "live")', () => {
    for (const q of parsedQuestions()) {
      expect(q.status).toBe(RETIRED.includes(q.id) ? 'retired' : 'draft');
      expect(q.status).not.toBe('reviewed');
      expect(q.status).not.toBe('live');
      expect(q.reviewed_by).toBe('');
    }
  });

  it('has unique ids, prefixed with the exam and named by domain (PTCE-MED-D001, ...)', () => {
    const questions = parsedQuestions();
    expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length);
    for (const q of questions) {
      const named = q.id in MOVED_DOMAIN ? 'order_entry' : q.domain;
      expect(q.id).toMatch(new RegExp(`^PTCE-${ID_PREFIX_BY_DOMAIN[named]}-D\\d{3}$`));
    }
    for (const [id, domain] of Object.entries(MOVED_DOMAIN)) {
      expect(questions.find((q) => q.id === id)?.domain).toBe(domain);
    }
  });

  it('has no two identical stems (ignoring case and outer spaces)', () => {
    const stems = parsedQuestions().map((q) => q.stem.trim().toLowerCase());
    expect(new Set(stems).size).toBe(stems.length);
  });

  it('covers 16 of the 24 PTCE subtopics; the other 8 have no development question yet', () => {
    const used = new Set(
      parsedQuestions()
        .filter((q) => q.status !== 'retired')
        .map((q) => `${q.domain}/${q.subtopic}`),
    );
    const all = ptceExamConfig.domains.flatMap((d) => d.subtopics.map((s) => `${d.id}/${s.id}`));
    // Shown as "No questions yet" in Practice (PROMPT 026, item 4).
    expect(all.filter((key) => !used.has(key))).toEqual([
      'medications/duplication',
      'medications/indications',
      'medications/stability',
      'patient_safety/event-reporting',
      'patient_safety/rx-error-types',
      'patient_safety/infection-control',
      'federal_requirements/hazardous-waste',
      'federal_requirements/recalls',
    ]);
  });

  it('no question uses a former subtopic, except a retired one (PROMPT 026)', () => {
    for (const q of parsedQuestions()) {
      const domain = ptceExamConfig.domains.find((d) => d.id === q.domain)!;
      const current = domain.subtopics.some((s) => s.id === q.subtopic);
      expect(current || q.status === 'retired').toBe(true);
    }
  });

  it('has enough questions in each domain for the scored mix of one form', () => {
    const questions = parsedQuestions();
    for (const domain of ptceExamConfig.domains) {
      const count = questions.filter((q) => q.domain === domain.id).length;
      expect(count).toBeGreaterThanOrEqual(domain.scored);
    }
  });

  it('every explanation names the most tempting wrong answer, and every question cites a source', () => {
    for (const q of parsedQuestions()) {
      expect(q.explanation).toContain('most tempting wrong answer');
      expect(q.source_ref.trim().length).toBeGreaterThan(5);
    }
  });
});

describe('PTCE development flashcards (PROMPT 016, D51)', () => {
  const rawCards: unknown[] = devFlashcardsJson;
  const cards = (): Flashcard[] => rawCards.map((raw) => flashcardSchema.parse(raw));

  it('has 89 cards: 60 Medications, 10 Patient Safety, 10 Order Entry and 9 Federal (HIPAA card removed)', () => {
    expect(rawCards).toHaveLength(89);
    const byDomain = (id: string) => cards().filter((c) => c.domain === id).length;
    expect(byDomain('medications')).toBe(60);
    expect(byDomain('patient_safety')).toBe(10);
    expect(byDomain('order_entry')).toBe(10);
    expect(byDomain('federal_requirements')).toBe(9);
    expect(cards().some((c) => c.id === 'PTCE-FC-FED-D009')).toBe(false);
    expect(cards().some((c) => /HIPAA/i.test(`${c.front} ${c.back}`))).toBe(false);
  });

  it('every card passes flashcardSchema and fits the PTCE config', () => {
    const problems = rawCards.flatMap((raw, i) => {
      const result = flashcardSchema.safeParse(raw);
      return result.success ? [] : formatZodIssues(result.error).map((p) => `#${i}: ${p}`);
    });
    expect(problems).toEqual([]);
    expect(validateFlashcardsForExam(cards(), ptceExamConfig).errors).toEqual([]);
  });

  it('every card is a draft (never approved)', () => {
    for (const card of cards()) expect(card.status).toBe('draft');
  });

  it('has unique ids named by domain (PTCE-FC-MED-D001, ...) and unique fronts', () => {
    for (const card of cards()) {
      expect(card.id).toMatch(new RegExp(`^PTCE-FC-${ID_PREFIX_BY_DOMAIN[card.domain]}-D\\d{3}$`));
    }
    const fronts = cards().map((c) => c.front.trim().toLowerCase());
    expect(new Set(fronts).size).toBe(fronts.length);
  });

  it('the Medications cards are one brand and generic pair each', () => {
    for (const card of cards().filter((c) => c.domain === 'medications')) {
      expect(card.subtopic).toBe('brand-generic');
      expect(card.front).toMatch(/^What is the generic name of [A-Z][\w-]*\?$/);
    }
  });

  it('has more Medications cards than the free limit, so the limit can be seen', () => {
    const medications = cards().filter((c) => c.domain === 'medications').length;
    expect(medications).toBeGreaterThan(ptceExamConfig.freeTier.flashcardsPerDomain);
  });
});

describe('PTCE development form PTCE-DEV-1', () => {
  it('passes validateExamForm against the PTCE config and the dev questions', () => {
    const result = validateExamForm(devForm, ptceExamConfig, lookup());
    expect(result.ok ? [] : result.errors).toEqual([]);
  });

  it('is form 1, free, uses all 90 draft questions once, no retired one, and has exactly 10 pretest items', () => {
    expect(devForm.id).toBe('PTCE-DEV-1');
    expect(devForm.number).toBe(1);
    expect(devForm.isFree).toBe(true);
    const ids = devForm.items.map((item) => item.questionId);
    expect(ids).toHaveLength(90);
    expect(new Set(ids)).toEqual(
      new Set(
        parsedQuestions()
          .filter((q) => q.status === 'draft')
          .map((q) => q.id),
      ),
    );
    expect(devForm.items.filter((item) => item.isPretest)).toHaveLength(10);
  });

  it("the two new questions take the retired ones' places and roles (owner, PROMPT 026)", () => {
    const at = (position: number) => devForm.items.find((item) => item.position === position);
    expect(at(66)).toEqual({ position: 66, questionId: 'PTCE-ORD-D021', isPretest: true });
    expect(at(84)).toEqual({ position: 84, questionId: 'PTCE-ORD-D022', isPretest: false });
  });
});

describe('full engine run on the dev form', () => {
  /** Answers every item at START + its position: correct on odd positions, wrong on even ones. */
  function playAndScore(): { session: ExamSession; report: ScoreReport } {
    const questionsById = lookup();
    const byId = new Map(parsedQuestions().map((q) => [q.id, q] as const));
    const started = startSession({
      form: devForm,
      examConfig: ptceExamConfig,
      questionsById,
      now: START,
    });
    if (!started.ok) throw new Error(started.error.message);
    let session = started.session;
    for (const item of session.items) {
      const question = byId.get(item.questionId)!;
      const choice =
        item.position % 2 === 1
          ? question.correct_index
          : (question.correct_index + 1) % question.options.length;
      const answered = selectAnswer(session, item.position, choice, START + item.position * 1_000);
      if (!answered.ok) throw new Error(answered.error.message);
      session = answered.session;
    }
    const submitted = submit(session, START + 3_600_000);
    if (!submitted.ok) throw new Error(submitted.error.message);
    const scored = scoreSession(submitted.session, ptceExamConfig, questionsById);
    if (!scored.ok) throw new Error(scored.error.message);
    return { session: submitted.session, report: scored.report };
  }

  it('starts, answers every item, submits and scores', () => {
    const { session, report } = playAndScore();
    expect(session.status).toBe('submitted');
    expect(getProgress(session).answered).toBe(ptceExamConfig.totalQuestions);
    expect(report.items).toHaveLength(ptceExamConfig.totalQuestions);
  });

  it('excludes pretest items and gives consistent totals', () => {
    const { report } = playAndScore();
    const scoredCount = ptceExamConfig.totalQuestions - ptceExamConfig.unscoredQuestions;
    expect(report.total).toBe(scoredCount);
    expect(report.items.filter((row) => row.isPretest)).toHaveLength(
      ptceExamConfig.unscoredQuestions,
    );

    const scoredRows = report.items.filter((row) => !row.isPretest);
    expect(report.correct).toBe(scoredRows.filter((row) => row.isCorrect).length);

    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    expect(sum(report.domains.map((d) => d.total))).toBe(report.total);
    expect(sum(report.domains.map((d) => d.correct))).toBe(report.correct);
    expect(sum(report.subtopics.map((s) => s.total))).toBe(report.total);
    expect(sum(report.subtopics.map((s) => s.correct))).toBe(report.correct);
    for (const domain of ptceExamConfig.domains) {
      expect(report.domains.find((d) => d.domainId === domain.id)?.total).toBe(domain.scored);
    }
  });

  it('scores exactly the expected number correct (odd positions right, even wrong)', () => {
    const { report } = playAndScore();
    const expectedCorrect = report.items.filter(
      (row) => !row.isPretest && row.position % 2 === 1,
    ).length;
    expect(report.correct).toBe(expectedCorrect);
    expect(report.scorePct).toBe(Math.floor((expectedCorrect * 2000 + 80) / 160) / 10);
  });
});

describe('dev content isolation', () => {
  /** Lists every .ts and .tsx file under a folder. */
  function sourceFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    });
  }

  it('no app code in src/ imports the dev content', () => {
    const offenders = sourceFiles('src').filter((file) =>
      /ptce\/dev|dev-questions|dev-form-|dev-flashcards/.test(fs.readFileSync(file, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
