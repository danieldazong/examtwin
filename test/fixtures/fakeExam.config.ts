/**
 * Test-only exam that differs from the PTCE in every count. It lives outside /exams and is never
 * imported by app code, so it is not part of the app bundle.
 */
import type { ExamConfig } from '@/config/schemas/examConfig';
import type { FieldConfig } from '@/config/schemas/fieldConfig';

export const fakeExamConfig = {
  id: 'fake',
  field: 'fakefield',
  name: 'Fake Exam',
  fullName: 'Fake Exam for Testing',
  examBody: 'Fake Exam Board',
  format: 'fixed',
  totalQuestions: 20,
  unscoredQuestions: 0,
  minutes: 30,
  optionsPerQuestion: 4,
  simulationsCount: 3,
  freeSimulations: [1],
  readinessBands: { ready: 80, close: 60 },
  calculatorAllowed: false,
  blueprintVerified: true,
  disclaimer: 'Test fixture only. Not a real exam.',
  freeTier: { dailyPracticeQuestions: 5, flashcardsPerDomain: 10 },
  domains: [
    {
      id: 'alpha',
      name: 'Alpha',
      scored: 12,
      subtopics: [
        { id: 'alpha-one', name: 'Alpha one', outlineArea: '1.1' },
        { id: 'alpha-two', name: 'Alpha two', outlineArea: '1.2' },
      ],
    },
    {
      id: 'beta',
      name: 'Beta',
      scored: 8,
      subtopics: [
        { id: 'beta-one', name: 'Beta one', outlineArea: '2.1' },
        { id: 'beta-two', name: 'Beta two', outlineArea: '2.2' },
      ],
    },
  ],
} satisfies ExamConfig;

export const fakeFieldConfig = {
  id: 'fakefield',
  displayName: 'Fake Field',
  brandIcon: 'brand-pharmacy',
  examIds: ['fake'],
  entitlementId: 'fakefield_full',
  productIds: {
    oneMonth: 'fake_1m',
    threeMonths: 'fake_3m',
    twelveMonths: 'fake_12m',
  },
  supportEmail: 'support@example.com',
} satisfies FieldConfig;
