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
      newId: () => '00000000-0000-4000-8000-000000000001',
      getExamConfig: (examId) => (examId === 'fake' ? fakeExamConfig : undefined),
      accessPolicy: freeFormsOnlyPolicy,
    });
    expect(data.userExams.getCurrentExam()).toEqual({ ok: true, exam: null });
    expect(data.userExams.setCurrentExam('fake', now)).toEqual({ ok: true });
    expect(data.userExams.getCurrentExam()).toMatchObject({ ok: true, exam: { examId: 'fake' } });
    expect(data.sessions.resumeActive('fake')).toEqual({ ok: true, resumed: null });
    // The chosen exam is queued for the server (PROMPT 021); nothing else is.
    expect(data.outbox.listDue(now, 10)).toMatchObject({
      ok: true,
      events: [{ event: { eventType: 'profile.update', currentExamId: 'fake', revision: 2 } }],
      invalid: [],
    });
  });
});
