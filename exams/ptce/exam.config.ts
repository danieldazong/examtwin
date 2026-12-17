/**
 * PTCE exam config (PRD section 2).
 *
 * PROVISIONAL SUBTOPICS: the subtopic lists below come from the approved designs, not from PTCB.
 * They must be checked against PTCB's official 2026 PTCE Content Outline before any content goes
 * live. The domain scored counts are also unconfirmed (PRD section 2, open question).
 * blueprintVerified MUST stay false until that check is done and approved by the owner.
 */
import type { ExamConfig } from '@/config/schemas/examConfig';

export const ptceExamConfig = {
  id: 'ptce',
  field: 'pharmacy',
  name: 'PTCE',
  fullName: 'Pharmacy Technician Certification Exam',
  examBody: 'Pharmacy Technician Certification Board',
  examBodyShort: 'PTCB',
  format: 'fixed',
  totalQuestions: 90,
  unscoredQuestions: 10,
  minutes: 110,
  optionsPerQuestion: 4,
  simulationsCount: 40,
  freeSimulations: [1, 2],
  readinessBands: { ready: 75, close: 65 },
  calculatorAllowed: true,
  blueprintVerified: false,
  disclaimer:
    'PTCB, PTCE and CPhT are trademarks of the Pharmacy Technician Certification Board. This app is not affiliated with or endorsed by PTCB. Practice questions are original and are not actual exam questions. Results are estimates and do not predict your official score.',
  freeTier: { dailyPracticeQuestions: 10, flashcardsPerDomain: 50 },
  domains: [
    {
      id: 'medications',
      name: 'Medications',
      scored: 28,
      subtopics: [
        { id: 'brand-generic', name: 'Brand and generic names and therapeutic classes' },
        { id: 'interactions', name: 'Drug interactions and contraindications' },
        { id: 'dosage-forms', name: 'Dosage forms, routes and storage' },
        { id: 'strengths-dosage', name: 'Strengths, doses and duration' },
        { id: 'side-effects', name: 'Side effects and adverse effects' },
      ],
    },
    {
      id: 'patient_safety',
      name: 'Patient Safety and Quality Assurance',
      scored: 19,
      subtopics: [
        { id: 'high-alert-lasa', name: 'High-alert medications and look-alike/sound-alike drugs' },
        { id: 'error-prevention', name: 'Error prevention and Medication Guides' },
      ],
    },
    {
      id: 'order_entry',
      name: 'Order Entry and Processing',
      scored: 18,
      subtopics: [
        { id: 'calculations', name: 'Pharmacy calculations and days supply' },
        { id: 'rx-intake', name: 'Prescription intake and verification' },
      ],
    },
    {
      id: 'federal_requirements',
      name: 'Federal Requirements',
      scored: 15,
      subtopics: [
        { id: 'controlled-substances', name: 'Controlled substance schedules and DEA forms' },
        { id: 'recordkeeping', name: 'Recordkeeping, transfers and HIPAA' },
        { id: 'rems', name: 'Restricted drug programs (REMS)' },
        { id: 'dscsa', name: 'DSCSA and drug supply chain security' },
      ],
    },
  ],
} satisfies ExamConfig;
