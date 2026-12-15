import { describe, expect, it } from '@jest/globals';

import { fakeFieldConfig } from '../../../test/fixtures/fakeExam.config';
import { ICON_NAMES, ICONS } from '@/components/iconNames';

import { formatZodIssues } from '../schemas/common';
import { fieldConfigSchema } from '../schemas/fieldConfig';

function problemsOf(config: unknown): string[] {
  const result = fieldConfigSchema.safeParse(config);
  return result.success ? [] : formatZodIssues(result.error);
}

describe('fieldConfigSchema', () => {
  it('accepts the fake field fixture', () => {
    expect(problemsOf(fakeFieldConfig)).toEqual([]);
  });

  it('rejects an empty exam list', () => {
    expect(problemsOf({ ...fakeFieldConfig, examIds: [] })).toEqual([
      'examIds: a field must list at least one exam',
    ]);
  });

  it('rejects duplicate exam ids', () => {
    expect(problemsOf({ ...fakeFieldConfig, examIds: ['fake', 'fake'] })).toEqual([
      'examIds: exam id "fake" is listed more than once',
    ]);
  });

  it('rejects the same product id for two plans', () => {
    const productIds = { ...fakeFieldConfig.productIds, threeMonths: 'fake_1m' };
    expect(problemsOf({ ...fakeFieldConfig, productIds })).toEqual([
      'productIds: product id "fake_1m" is used for more than one plan',
    ]);
  });

  it('rejects a brand icon that is not an icon name, with a clear message', () => {
    expect(problemsOf({ ...fakeFieldConfig, brandIcon: 'rocket' })).toEqual([
      'brandIcon: brandIcon "rocket" is not an icon name in src/components/iconNames.ts',
    ]);
  });

  it.each([
    ['an old brand key that is not an icon name', 'pharmacy'],
    ['a Material glyph name instead of our semantic name', 'local-pharmacy'],
    ["another family's name", 'home-outline'],
    ['letter case that differs', 'Brand-Pharmacy'],
  ])('rejects %s as the brand icon', (_label, brandIcon) => {
    expect(problemsOf({ ...fakeFieldConfig, brandIcon })).toEqual([
      `brandIcon: brandIcon "${brandIcon}" is not an icon name in src/components/iconNames.ts`,
    ]);
  });

  it('accepts every name in the Icon map as the brand icon (the list is derived from it)', () => {
    expect(ICON_NAMES).toEqual(Object.keys(ICONS));
    for (const brandIcon of ICON_NAMES) {
      expect(problemsOf({ ...fakeFieldConfig, brandIcon })).toEqual([]);
    }
  });

  it('follows the Icon map: the allowed list is the map itself, not a copy', () => {
    const allowed = fieldConfigSchema.shape.brandIcon.options;
    expect(allowed).toEqual(Object.keys(ICONS));
  });

  it('rejects an invalid support email', () => {
    expect(problemsOf({ ...fakeFieldConfig, supportEmail: 'not-an-email' })).toEqual([
      'supportEmail: supportEmail must be a valid email address',
    ]);
  });

  it('rejects unknown keys such as a stray secret', () => {
    const problems = problemsOf({ ...fakeFieldConfig, apiKey: 'x' });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('apiKey');
  });
});
