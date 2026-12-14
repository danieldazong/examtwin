/**
 * Static exam registry, keyed by exam id. Every exam the apps can carry is imported here by
 * name; there are no dynamic imports by string. Entries are validated by the loader
 * (src/config/activeField.ts) and by the config tests.
 */
import { ptceExamConfig } from './ptce/exam.config';

export const examRegistry = {
  ptce: ptceExamConfig,
} as const;
