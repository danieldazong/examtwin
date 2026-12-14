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

  it('PTCE blueprint is not marked verified while subtopics are provisional', () => {
    expect(ptceExamConfig.blueprintVerified).toBe(false);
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
