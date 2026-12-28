import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { examRegistry } from '@exams/index';
import { ptceExamConfig } from '@exams/ptce/exam.config';
import { defaultFieldId, fieldRegistry } from '@fields/index';
import { pharmacyFieldConfig } from '@fields/pharmacy/field.config';

import { loadActiveField } from '@/config/activeField';
import { formatZodIssues } from '@/config/schemas/common';
import { examConfigSchema } from '@/config/schemas/examConfig';
import { fieldConfigSchema } from '@/config/schemas/fieldConfig';

// Tests for the configs that ship in the app. They live outside /src so that /src never names a
// real exam or field (PRD 7.1).

describe('shipped exam configs', () => {
  it('PTCE config passes validation', () => {
    const result = examConfigSchema.safeParse(ptceExamConfig);
    expect(result.success ? [] : formatZodIssues(result.error)).toEqual([]);
  });

  /**
   * PTCB's PTCE Content Outline v1.4, effective 2026-01-06 (checked 2026-12-28, D14): the knowledge
   * areas of each outline domain, and the outline domain of each config domain.
   */
  const OUTLINE_AREAS = [
    ...['1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8'],
    ...['2.1', '2.2', '2.3', '2.4', '2.5', '2.6'],
    ...['3.1', '3.2', '3.3', '3.4', '3.5', '3.6'],
    ...['4.1', '4.2', '4.3', '4.4'],
  ];
  const OUTLINE_DOMAIN: Record<string, string> = {
    medications: '1',
    federal_requirements: '2',
    patient_safety: '3',
    order_entry: '4',
  };
  /** The outline's weights, as scored questions out of 80. */
  const OUTLINE_SCORED: Record<string, number> = {
    medications: 28, // 35%
    federal_requirements: 15, // 18.75%
    patient_safety: 19, // 23.75%
    order_entry: 18, // 22.5%
  };

  it('PTCE: each of the 24 outline areas is covered by exactly one subtopic, in its own domain', () => {
    expect(OUTLINE_AREAS).toHaveLength(24);
    const subtopics = ptceExamConfig.domains.flatMap((d) =>
      d.subtopics.map((s) => ({ domain: d.id, area: s.outlineArea })),
    );
    expect(subtopics).toHaveLength(24);
    expect(subtopics.map((s) => s.area).sort()).toEqual([...OUTLINE_AREAS].sort());
    for (const { domain, area } of subtopics) {
      expect(area?.split('.')[0]).toBe(OUTLINE_DOMAIN[domain]);
    }
  });

  it('PTCE: the outline is verified, with its domains, weights, counts and time', () => {
    expect(ptceExamConfig.blueprintVerified).toBe(true);
    expect(Object.fromEntries(ptceExamConfig.domains.map((d) => [d.id, d.scored]))).toEqual(
      OUTLINE_SCORED,
    );
    expect(ptceExamConfig.totalQuestions).toBe(90);
    expect(ptceExamConfig.totalQuestions - ptceExamConfig.unscoredQuestions).toBe(80);
    expect(ptceExamConfig.minutes).toBe(110);
  });

  it("PTCE: every former subtopic id is read as one of its own domain's subtopics", () => {
    const former = ptceExamConfig.domains.flatMap((d) =>
      (d.formerSubtopics ?? []).map((f) => [f.id, d.id, [...f.becameOneOf]] as const),
    );
    expect(former).toEqual([
      ['dosage-forms', 'medications', ['doses-forms', 'storage']],
      ['strengths-dosage', 'medications', ['doses-forms']],
      ['rx-intake', 'order_entry', ['calculations', 'lot-exp-ndc']],
      ['controlled-substances', 'federal_requirements', ['cs-prescriptions', 'cs-handling']],
      ['recordkeeping', 'federal_requirements', ['cs-prescriptions', 'cs-handling']],
      ['rems', 'federal_requirements', ['restricted-programs']],
    ]);
  });

  it('every exam in the registry passes validation and matches its key', () => {
    for (const [key, config] of Object.entries(examRegistry)) {
      const result = examConfigSchema.safeParse(config);
      expect(result.success ? [] : formatZodIssues(result.error)).toEqual([]);
      expect(config.id).toBe(key);
    }
  });
});

describe('shipped field configs', () => {
  it('Pharmacy field config passes validation', () => {
    const result = fieldConfigSchema.safeParse(pharmacyFieldConfig);
    expect(result.success ? [] : formatZodIssues(result.error)).toEqual([]);
  });

  it('every field in the registry matches its key and the default field exists', () => {
    for (const [key, config] of Object.entries(fieldRegistry)) {
      expect(config.id).toBe(key);
    }
    expect(Object.keys(fieldRegistry)).toContain(defaultFieldId);
  });
});

describe('default app configuration', () => {
  const original = process.env.EXPO_PUBLIC_FIELD_ID;

  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_FIELD_ID;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_FIELD_ID;
    else process.env.EXPO_PUBLIC_FIELD_ID = original;
  });

  it('loads Pharmacy with the PTCE when EXPO_PUBLIC_FIELD_ID is not set', () => {
    const loaded = loadActiveField();
    expect(loaded.field.id).toBe('pharmacy');
    expect(loaded.field.displayName).toBe('ExamTwin Pharmacy');
    expect(loaded.exams.map((exam) => exam.id)).toEqual(['ptce']);
  });

  it('loads Pharmacy when EXPO_PUBLIC_FIELD_ID is "pharmacy"', () => {
    process.env.EXPO_PUBLIC_FIELD_ID = 'pharmacy';
    expect(loadActiveField().field.id).toBe('pharmacy');
  });
});
