/**
 * TEST FIXTURE: the PTCE config as it was at 46cbc8c, before PROMPT 026 (13 subtopics). Used only
 * to make a phone with real old data. Never part of the app.
 *
 * PTCE exam config (PRD section 2).
 *
 * PROVISIONAL SUBTOPICS: the subtopic lists below come from the approved designs, not from PTCB.
 * They must be mapped to the 24 knowledge areas of PTCB's PTCE Content Outline v1.4 (effective
 * 2026-01-06) before any content goes live. The domain weights and scored counts were checked
 * against that outline on 2026-12-28 and match (D14).
 * blueprintVerified MUST stay false until the subtopics are approved by the owner.
 */
import type { ExamConfig } from '@/config/schemas/examConfig';

export const ptceConfigBefore026 = {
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
