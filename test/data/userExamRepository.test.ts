import { describe, expect, it } from '@jest/globals';

import { createUserExamRepository } from '@/data/repositories/userExamRepository';

import { NOW, sequentialUuids } from './fixtures';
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

describe('saveExamSelection (one transaction, PROMPT 011)', () => {
  function stored(raw: Parameters<typeof rows>[0]) {
    return rows(raw, 'SELECT exam_id, is_current, exam_date FROM user_exams ORDER BY exam_id');
  }

  it('makes the exam current and saves its date together', async () => {
    const { repo, raw } = await setup();
    expect(repo.saveExamSelection('ptce', '2027-03-15', NOW)).toEqual({ ok: true });
    expect(stored(raw)).toEqual([{ exam_id: 'ptce', is_current: 1, exam_date: '2027-03-15' }]);
    expect(repo.saveExamSelection('fake', null, NOW + 1)).toEqual({ ok: true });
    expect(stored(raw)).toEqual([
      { exam_id: 'fake', is_current: 1, exam_date: null },
      { exam_id: 'ptce', is_current: 0, exam_date: '2027-03-15' },
    ]);
  });

  it('clears the date of the chosen exam when saved with null', async () => {
    const { repo, raw } = await setup();
    repo.saveExamSelection('ptce', '2027-03-15', NOW);
    repo.saveExamSelection('ptce', null, NOW + 1);
    expect(stored(raw)).toEqual([{ exam_id: 'ptce', is_current: 1, exam_date: null }]);
  });

  it('rolls back a failure partway through (a new exam): the previous selection stays intact', async () => {
    const { repo, raw } = await setup();
    repo.saveExamSelection('ptce', '2027-03-15', NOW);
    const before = stored(raw);
    // The first write (un-marking ptce) succeeds; the second (inserting fake) is refused.
    raw.run(`CREATE TRIGGER refuse_fake BEFORE INSERT ON user_exams WHEN NEW.exam_id = 'fake'
             BEGIN SELECT RAISE(ABORT, 'refused by test'); END;`);
    const result = repo.saveExamSelection('fake', '2027-06-01', NOW + 1);
    expect(result.ok ? 'ok' : result.error).toEqual({
      code: 'database_error',
      message: 'the database rejected the change; nothing was written',
    });
    expect(stored(raw)).toEqual(before);
    expect(currentIds(raw)).toEqual(['ptce']);
  });

  it('rolls back a failure partway through (an exam already saved): no date or flag changes', async () => {
    const { repo, raw } = await setup();
    repo.saveExamSelection('fake', '2027-01-10', NOW);
    repo.saveExamSelection('ptce', '2027-03-15', NOW + 1);
    const before = stored(raw);
    raw.run(`CREATE TRIGGER refuse_fake_update BEFORE UPDATE ON user_exams
             WHEN NEW.exam_id = 'fake' AND NEW.is_current = 1
             BEGIN SELECT RAISE(ABORT, 'refused by test'); END;`);
    const result = repo.saveExamSelection('fake', '2027-06-01', NOW + 2);
    expect(result.ok ? 'ok' : result.error.code).toBe('database_error');
    expect(stored(raw)).toEqual(before);
  });

  it.each([
    ['an invalid exam id', 'PTCE', '2027-03-15', NOW],
    ['an invalid date', 'ptce', '2027-02-30', NOW],
    ['an invalid time', 'ptce', null, Number.NaN],
  ])('rejects %s, writing nothing', async (_label, examId: string, date: string | null, now) => {
    const { repo, raw } = await setup();
    const result = repo.saveExamSelection(examId, date, now);
    expect(result.ok ? 'ok' : result.error.code).toBe('invalid_input');
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM user_exams')).toEqual([{ n: 0 }]);
  });
});

describe('changes queued for the server (PROMPT 021)', () => {
  async function queueing() {
    const test = await createTestDatabase();
    const repo = createUserExamRepository({ db: test.db, newId: sequentialUuids() });
    const queued = () =>
      rows(test.raw, 'SELECT * FROM outbox ORDER BY rowid').map((row) => ({
        key: row.dedupe_key,
        status: row.status,
        ...(JSON.parse(String(row.payload_json)) as Record<string, unknown>),
      }));
    const revision = () => rows(test.raw, 'SELECT revision FROM sync_profile');
    return { ...test, repo, queued, revision };
  }

  it('queues the exam and its date, one revision higher on every change, as one event', async () => {
    const { repo, queued, revision } = await queueing();
    repo.setCurrentExam('ptce', NOW);
    expect(queued()).toEqual([
      {
        key: 'profile:current',
        status: 'pending',
        eventType: 'profile.update',
        eventVersion: 1,
        currentExamId: 'ptce',
        examDate: null,
        revision: 2,
        changedAt: NOW,
      },
    ]);
    repo.setExamDate('ptce', '2027-03-15', NOW + 1);
    repo.saveExamSelection('fake', '2027-05-05', NOW + 2);
    expect(queued()).toEqual([
      expect.objectContaining({
        currentExamId: 'fake',
        examDate: '2027-05-05',
        revision: 4,
        changedAt: NOW + 2,
      }),
    ]);
    expect(revision()).toEqual([{ revision: 4 }]);
  });

  it('queues nothing when the current exam and its date stay the same', async () => {
    const { repo, queued, revision } = await queueing();
    repo.saveExamSelection('ptce', '2027-03-15', NOW);
    repo.saveExamSelection('ptce', '2027-03-15', NOW + 1);
    repo.setCurrentExam('ptce', NOW + 2);
    repo.setExamDate('ptce', '2027-03-15', NOW + 3);
    // The date of an exam that is not the current one is not part of the profile.
    repo.setExamDate('fake', '2027-06-06', NOW + 4);
    expect(queued()).toHaveLength(1);
    expect(revision()).toEqual([{ revision: 2 }]);
  });

  it('sends the date the chosen exam already had', async () => {
    const { repo, queued } = await queueing();
    repo.setExamDate('fake', '2027-06-06', NOW);
    repo.setCurrentExam('fake', NOW + 1);
    expect(queued()).toEqual([expect.objectContaining({ examDate: '2027-06-06' })]);
  });

  it('saves nothing at all when the change cannot be queued (D23)', async () => {
    const { repo, raw, revision } = await queueing();
    repo.setCurrentExam('ptce', NOW);
    raw.run(`CREATE TRIGGER refuse_outbox BEFORE UPDATE ON outbox
             BEGIN SELECT RAISE(ABORT, 'refused by test'); END;`);
    const result = repo.setExamDate('ptce', '2027-03-15', NOW + 1);
    expect(result.ok ? 'ok' : result.error.code).toBe('database_error');
    const current = repo.getCurrentExam();
    expect(current.ok && current.exam?.examDate).toBeNull();
    expect(revision()).toEqual([{ revision: 2 }]);
  });

  it('queues nothing without an id generator (Diagnostics, and the sync itself)', async () => {
    const { repo, raw } = await setup();
    repo.saveExamSelection('ptce', '2027-03-15', NOW);
    expect(rows(raw, 'SELECT COUNT(*) AS n FROM outbox')).toEqual([{ n: 0 }]);
  });
});
