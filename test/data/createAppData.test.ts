import { describe, expect, it } from '@jest/globals';

import { createAppData } from '@/data/appData';
import { freeFormsOnlyPolicy } from '@/data/services/accessPolicy';

import { fakeExamConfig } from '../fixtures/fakeExam.config';
import { createTestDatabase } from './testDb';

const now = new Date(2026, 11, 15, 12).getTime();

describe('createAppData', () => {
  it('binds every repository and the session service to the same database', async () => {
    const { db } = await createTestDatabase();
    const data = createAppData(db, {
      clock: () => now,
      newId: () => 'id-1',
      getExamConfig: (examId) => (examId === 'fake' ? fakeExamConfig : undefined),
      accessPolicy: freeFormsOnlyPolicy,
    });
    expect(data.userExams.getCurrentExam()).toEqual({ ok: true, exam: null });
    expect(data.userExams.setCurrentExam('fake', now)).toEqual({ ok: true });
    expect(data.userExams.getCurrentExam()).toMatchObject({ ok: true, exam: { examId: 'fake' } });
    expect(data.sessions.resumeActive('fake')).toEqual({ ok: true, resumed: null });
    expect(data.outbox.listDue(now, 10)).toMatchObject({ ok: true, events: [] });
  });
});
