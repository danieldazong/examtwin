/**
 * PTCE exam config (PRD section 2).
 *
 * Checked against PTCB's PTCE Content Outline v1.4, effective 2026-01-06, on 2026-12-28 (D14):
 * the four domains and their weights (35%, 18.75%, 23.75%, 22.5% of 80 scored questions), 90
 * questions with 80 scored, 110 minutes, and the 24 knowledge areas. Each subtopic is one area,
 * named in our own words (owner approved, 2026-12-28) and stored with its area number.
 * name: the short name every screen shows (at most 40 characters, PROMPT 026.1). description: the
 * longer wording of the area, for question writers and reviewers; never shown in the app.
 *
 * Domains stay in the app's order (not the outline's), which the screens already use.
 * formerSubtopics: the subtopic ids used before PROMPT 026, so data saved with them is still read.
 * PTCB's guidebook (checked 2026-12-28, D14): four answers per question; unscored questions are not
 * identified and are spread through the exam. Not checked against PTCB: see D14 (the calculator, the
 * readiness bands, simulation counts and navigation are the app's own).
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
  blueprintVerified: true,
  disclaimer:
    'PTCB, PTCE and CPhT are trademarks of the Pharmacy Technician Certification Board. This app is not affiliated with or endorsed by PTCB. Practice questions are original and are not actual exam questions. Results are estimates and do not predict your official score.',
  freeTier: { dailyPracticeQuestions: 10, flashcardsPerDomain: 50 },
  domains: [
    {
      id: 'medications',
      name: 'Medications',
      scored: 28,
      subtopics: [
        {
          id: 'brand-generic',
          name: 'Brand and generic names',
          description: 'Brand and generic names and drug classes',
          outlineArea: '1.1',
        },
        {
          id: 'duplication',
          name: 'Therapeutic duplication',
          description: 'Therapeutic duplication',
          outlineArea: '1.2',
        },
        {
          id: 'interactions',
          name: 'Interactions',
          description: 'Interactions and contraindications',
          outlineArea: '1.3',
        },
        {
          id: 'doses-forms',
          name: 'Doses and dosage forms',
          description: 'Strengths, doses, dosage forms, routes and length of therapy',
          outlineArea: '1.4',
        },
        {
          id: 'side-effects',
          name: 'Side effects and allergies',
          description: 'Side effects, adverse effects and allergies',
          outlineArea: '1.5',
        },
        {
          id: 'indications',
          name: 'What medications are used for',
          description: 'What each medication is used for',
          outlineArea: '1.6',
        },
        {
          id: 'stability',
          name: 'Drug stability',
          description: 'Stability: suspensions, insulins, reconstituted drugs, vaccines',
          outlineArea: '1.7',
        },
        {
          id: 'storage',
          name: 'Drug storage',
          description: 'Storage: temperature, light, restricted access',
          outlineArea: '1.8',
        },
      ],
      formerSubtopics: [
        {
          id: 'dosage-forms',
          name: 'Dosage forms, routes and storage',
          becameOneOf: ['doses-forms', 'storage'],
        },
        {
          id: 'strengths-dosage',
          name: 'Strengths, doses and duration',
          becameOneOf: ['doses-forms'],
        },
      ],
    },
    {
      id: 'patient_safety',
      name: 'Patient Safety and Quality Assurance',
      scored: 19,
      subtopics: [
        {
          id: 'high-alert-lasa',
          name: 'High-alert and look-alike drugs',
          description: 'High-alert and look-alike/sound-alike drugs',
          outlineArea: '3.1',
        },
        {
          id: 'error-prevention',
          name: 'Preventing errors',
          description: 'Preventing errors: Tall Man, zeros, bar codes, abbreviations',
          outlineArea: '3.2',
        },
        {
          id: 'pharmacist-referral',
          name: 'When to call the pharmacist',
          description:
            'When the pharmacist must step in: DUR, adverse events, OTC advice, adherence',
          outlineArea: '3.3',
        },
        {
          id: 'event-reporting',
          name: 'Reporting errors and events',
          description: 'Reporting errors and events: MedWatch, VAERS, root-cause analysis',
          outlineArea: '3.4',
        },
        {
          id: 'rx-error-types',
          name: 'Types of prescription errors',
          description: 'Kinds of prescription errors: dose, quantity, patient, drug, route',
          outlineArea: '3.5',
        },
        {
          id: 'infection-control',
          name: 'Infection control',
          description: 'Infection prevention and cleaning',
          outlineArea: '3.6',
        },
      ],
    },
    {
      id: 'order_entry',
      name: 'Order Entry and Processing',
      scored: 18,
      subtopics: [
        {
          id: 'calculations',
          name: 'Calculations and sig codes',
          description: 'Calculations, conversions, sig codes, abbreviations and days supply',
          outlineArea: '4.1',
        },
        {
          id: 'admin-supplies',
          name: 'Supplies and equipment',
          description: 'Equipment and supplies for giving medications',
          outlineArea: '4.2',
        },
        {
          id: 'lot-exp-ndc',
          name: 'Lot numbers, expiration and NDC',
          description: 'Lot numbers, expiration dates and NDC numbers',
          outlineArea: '4.3',
        },
        {
          id: 'returns',
          name: 'Returns and expired stock',
          description: 'Returning dispensable, non-dispensable and expired stock',
          outlineArea: '4.4',
        },
      ],
      formerSubtopics: [
        {
          id: 'rx-intake',
          name: 'Prescription intake and verification',
          becameOneOf: ['calculations', 'lot-exp-ndc'],
        },
      ],
    },
    {
      id: 'federal_requirements',
      name: 'Federal Requirements',
      scored: 15,
      subtopics: [
        {
          id: 'hazardous-waste',
          name: 'Handling and disposal',
          description: 'Storing, handling and disposing of hazardous and other waste',
          outlineArea: '2.1',
        },
        {
          id: 'cs-prescriptions',
          name: 'Controlled substance prescriptions',
          description: 'Controlled substance prescriptions and DEA schedules',
          outlineArea: '2.2',
        },
        {
          id: 'cs-handling',
          name: 'Handling controlled substances',
          description:
            'Ordering, receiving, storing, dispensing, returning and destroying controlled substances, and their loss or theft',
          outlineArea: '2.3',
        },
        {
          id: 'restricted-programs',
          name: 'Restricted programs (REMS)',
          description: 'Restricted programs: REMS, pseudoephedrine',
          outlineArea: '2.4',
        },
        { id: 'recalls', name: 'FDA recalls', description: 'FDA recalls', outlineArea: '2.5' },
        {
          id: 'dscsa',
          name: 'Drug tracing (DSCSA)',
          description: 'DSCSA: serial numbers, tracing, quarantine',
          outlineArea: '2.6',
        },
      ],
      formerSubtopics: [
        {
          id: 'controlled-substances',
          name: 'Controlled substance schedules and DEA forms',
          becameOneOf: ['cs-prescriptions', 'cs-handling'],
        },
        {
          id: 'recordkeeping',
          name: 'Recordkeeping, transfers and HIPAA',
          becameOneOf: ['cs-prescriptions', 'cs-handling'],
        },
        {
          id: 'rems',
          name: 'Restricted drug programs (REMS)',
          becameOneOf: ['restricted-programs'],
        },
      ],
    },
  ],
} satisfies ExamConfig;
