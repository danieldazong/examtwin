import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { fakeExamConfig, fakeFieldConfig } from '../../../test/fixtures/fakeExam.config';
import {
  ConfigValidationError,
  loadActiveField,
  loadFieldConfig,
  type ConfigRegistries,
} from '../activeField';

/** Test-only registries, so the real configs are never edited. */
function registries(overrides: Partial<ConfigRegistries> = {}): ConfigRegistries {
  return {
    fields: { fakefield: fakeFieldConfig },
    exams: { fake: fakeExamConfig },
    defaultFieldId: 'fakefield',
    ...overrides,
  };
}

/** Runs fn and returns the ConfigValidationError it throws. Fails the test if it does not throw one. */
function captureError(fn: () => unknown): ConfigValidationError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ConfigValidationError) return error;
    throw error;
  }
  throw new Error('expected a ConfigValidationError, but nothing was thrown');
}

describe('loadFieldConfig', () => {
  it('loads and validates a field and its exams', () => {
    const loaded = loadFieldConfig('fakefield', registries());
    expect(loaded.field.id).toBe('fakefield');
    expect(loaded.exams.map((exam) => exam.id)).toEqual(['fake']);
  });

  it('uses the default field when no id is given', () => {
    expect(loadFieldConfig(undefined, registries()).field.id).toBe('fakefield');
  });

  it('uses the default field when the id is empty or blank', () => {
    expect(loadFieldConfig('  ', registries()).field.id).toBe('fakefield');
  });

  it('throws a clear error for an unknown field id', () => {
    const error = captureError(() => loadFieldConfig('nursing', registries()));
    expect(error.message).toBe(
      'Invalid app configuration for field "nursing":\n' +
        '- EXPO_PUBLIC_FIELD_ID asks for field "nursing", which is not in the field registry. Known fields: "fakefield"',
    );
  });

  it('does not match inherited object keys as field ids', () => {
    expect(() => loadFieldConfig('constructor', registries())).toThrow(ConfigValidationError);
  });

  it('cuts a very long field id short in the error message', () => {
    const longId = 'x'.repeat(500);
    const error = captureError(() => loadFieldConfig(longId, registries()));
    expect(error.message).not.toContain(longId);
    expect(error.message).toContain('x'.repeat(64));
  });

  it('throws a clear error when the field lists a missing exam id', () => {
    const fields = { fakefield: { ...fakeFieldConfig, examIds: ['fake', 'missing'] } };
    const error = captureError(() => loadFieldConfig('fakefield', registries({ fields })));
    expect(error.problems).toEqual([
      'field "fakefield" lists exam "missing", which is not in the exam registry',
    ]);
  });

  it('lists every problem in an invalid exam', () => {
    const exams = { fake: { ...fakeExamConfig, minutes: 0, totalQuestions: 1.5 } };
    const error = captureError(() => loadFieldConfig('fakefield', registries({ exams })));
    expect(error.problems).toEqual([
      'exam "fake": totalQuestions: must be a whole number',
      'exam "fake": minutes: must be greater than 0',
    ]);
    expect(error.message).toContain('- exam "fake": minutes: must be greater than 0');
  });

  it('reports problems in several exams together', () => {
    const fields = { fakefield: { ...fakeFieldConfig, examIds: ['fake', 'missing', 'broken'] } };
    const exams = {
      fake: fakeExamConfig,
      broken: { ...fakeExamConfig, id: 'broken', minutes: -5 },
    };
    const error = captureError(() => loadFieldConfig('fakefield', registries({ fields, exams })));
    expect(error.problems).toEqual([
      'field "fakefield" lists exam "missing", which is not in the exam registry',
      'exam "broken": minutes: must be greater than 0',
    ]);
  });

  it('rejects an exam that belongs to a different field', () => {
    const exams = { fake: { ...fakeExamConfig, field: 'otherfield' } };
    const error = captureError(() => loadFieldConfig('fakefield', registries({ exams })));
    expect(error.problems).toEqual(['exam "fake" belongs to field "otherfield", not "fakefield"']);
  });

  it('rejects a registry key that does not match the exam id', () => {
    const exams = { fake: { ...fakeExamConfig, id: 'renamed' } };
    const error = captureError(() => loadFieldConfig('fakefield', registries({ exams })));
    expect(error.problems).toEqual([
      'exam registry key "fake" does not match the config id "renamed"',
    ]);
  });

  it('rejects an invalid field config with every problem listed', () => {
    const fields = { fakefield: { ...fakeFieldConfig, examIds: [], supportEmail: 'nope' } };
    const error = captureError(() => loadFieldConfig('fakefield', registries({ fields })));
    expect(error.problems).toEqual([
      'field "fakefield": examIds: a field must list at least one exam',
      'field "fakefield": supportEmail: supportEmail must be a valid email address',
    ]);
  });
});

describe('loadActiveField', () => {
  const original = process.env.EXPO_PUBLIC_FIELD_ID;

  beforeEach(() => {
    delete process.env.EXPO_PUBLIC_FIELD_ID;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_FIELD_ID;
    else process.env.EXPO_PUBLIC_FIELD_ID = original;
  });

  it('reads EXPO_PUBLIC_FIELD_ID', () => {
    process.env.EXPO_PUBLIC_FIELD_ID = 'fakefield';
    expect(loadActiveField(registries({ defaultFieldId: 'unused' })).field.id).toBe('fakefield');
  });

  it('throws a clear error for an unknown EXPO_PUBLIC_FIELD_ID', () => {
    process.env.EXPO_PUBLIC_FIELD_ID = 'unknown';
    expect(() => loadActiveField(registries())).toThrow(
      'EXPO_PUBLIC_FIELD_ID asks for field "unknown", which is not in the field registry',
    );
  });
});
