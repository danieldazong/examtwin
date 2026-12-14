import { describe, expect, it } from '@jest/globals';

import { createUserExamRepository } from '@/data/repositories/userExamRepository';

import { NOW } from './fixtures';
import { createTestDatabase, rows } from './testDb';

async function setup() {
  const test = await createTestDatabase();
  return { ...test, repo: createUserExamRepository({ db: test.db }) };
}

function currentIds(raw: Parameters<typeof rows>[0]): unknown[] {
  return rows(raw, 'SELECT exam_id FROM user_exams WHERE is_current = 1').map((r) => r.exam_id);
}

describe('user exam repository', () => {
  it('has no current exam at first', async () => {
    const { repo } = await setup();
    expect(repo.getCurrentExam()).toEqual({ ok: true, exam: null });
  });

  it('sets the current exam', async () => {
    const { repo } = await setup();
    expect(repo.setCurrentExam('ptce', NOW)).toEqual({ ok: true });
    expect(repo.getCurrentExam()).toEqual({
      ok: true,
      exam: { examId: 'ptce', isCurrent: true, examDate: null, createdAt: NOW, updatedAt: NOW },
    });
  });

  it('keeps exactly one current exam when switching back and forth', async () => {
    const { repo, raw } = await setup();
    repo.setCurrentExam('ptce', NOW);
    repo.setCurrentExam('fake', NOW + 1);
    expect(currentIds(raw)).toEqual(['fake']);
    repo.setCurrentExam('ptce', NOW + 2);
    expect(currentIds(raw)).toEqual(['ptce']);
    repo.setCurrentExam('ptce', NOW + 3);
    expect(currentIds(raw)).toEqual(['ptce']);
    expect(
      rows(
        raw,
        'SELECT exam_id, is_current, created_at, updated_at FROM user_exams ORDER BY exam_id',
      ),
    ).toEqual([
      { exam_id: 'fake', is_current: 0, created_at: NOW + 1, updated_at: NOW + 2 },
      { exam_id: 'ptce', is_current: 1, created_at: NOW, updated_at: NOW + 3 },
    ]);
  });

  it('keeps the exam date when the exam becomes current again', async () => {
    const { repo } = await setup();
    repo.setCurrentExam('ptce', NOW);
    repo.setExamDate('ptce', '2027-03-15', NOW + 1);
    repo.setCurrentExam('fake', NOW + 2);
    repo.setCurrentExam('ptce', NOW + 3);
    const current = repo.getCurrentExam();
    expect(current.ok && current.exam?.examDate).toBe('2027-03-15');
  });

  it('rolls back the switch if the database refuses it, keeping the old current exam', async () => {
    const { repo, raw } = await setup();
    repo.setCurrentExam('ptce', NOW);
    raw.run(`CREATE TRIGGER refuse_fake BEFORE INSERT ON user_exams WHEN NEW.exam_id = 'fake'
             BEGIN SELECT RAISE(ABORT, 'refused by test'); END;`);
    const result = repo.setCurrentExam('fake', NOW + 1);
    expect(result.ok ? 'ok' : result.error.code).toBe('database_error');
    expect(currentIds(raw)).toEqual(['ptce']);
  });

  it('reports a corrupted state with two current exams', async () => {
    const { repo, raw } = await setup();
    raw.run('DROP INDEX user_exams_one_current_idx');
    raw.run(`INSERT INTO user_exams VALUES ('ptce', 1, NULL, 0, 0), ('fake', 1, NULL, 0, 0)`);
    const result = repo.getCurrentExam();
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_stored_data');
  });

  it('reports a corrupted exam date', async () => {
    const { repo, raw } = await setup();
    repo.setCurrentExam('ptce', NOW);
    raw.run(`UPDATE user_exams SET exam_date = '2027-02-30'`);
    const result = repo.getCurrentExam();
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_stored_data');
  });

  it.each(['2027-03-15', '2028-02-29', '2000-02-29', '1970-01-01'])(
    'accepts exam date %s',
    async (date) => {
      const { repo, raw } = await setup();
      expect(repo.setExamDate('ptce', date, NOW)).toEqual({ ok: true });
      expect(rows(raw, 'SELECT exam_date, is_current FROM user_exams')).toEqual([
        { exam_date: date, is_current: 0 },
      ]);
    },
  );

  it.each([
    '2027-02-29',
    '1900-02-29',
    '2027-02-30',
    '2027-04-31',
    '2027-13-01',
    '2027-00-10',
    '2027-01-00',
    '27-01-01',
    '2027-1-1',
    '2027/01/01',
    '2027-01-01T00:00:00Z',
    ' 2027-01-01',
    '',
    'tomorrow',
    '1969-12-31',
  ])('rejects exam date %j', async (date) => {
    const { repo, raw } = await setup();
    const result = repo.setExamDate('ptce', date, NOW);
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM user_exams')).toEqual([{ n: 0 }]);
  });

  it('clears the exam date with null', async () => {
    const { repo, raw } = await setup();
    repo.setExamDate('ptce', '2027-03-15', NOW);
    expect(repo.setExamDate('ptce', null, NOW + 1)).toEqual({ ok: true });
    expect(rows(raw, 'SELECT exam_date, updated_at FROM user_exams')).toEqual([
      { exam_date: null, updated_at: NOW + 1 },
    ]);
  });

  it('setting a date for another exam does not change the current exam', async () => {
    const { repo, raw } = await setup();
    repo.setCurrentExam('ptce', NOW);
    repo.setExamDate('fake', '2027-06-01', NOW + 1);
    expect(currentIds(raw)).toEqual(['ptce']);
  });

  it.each([
    ['an invalid exam id', 'PTCE', NOW],
    ['an invalid time', 'ptce', Number.NaN],
  ])('setCurrentExam rejects %s', async (_label, examId: string, now: number) => {
    const { repo, raw } = await setup();
    const result = repo.setCurrentExam(examId, now);
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM user_exams')).toEqual([{ n: 0 }]);
  });
});
