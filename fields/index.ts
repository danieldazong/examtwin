/**
 * Static field registry, keyed by field id, plus the field used when EXPO_PUBLIC_FIELD_ID is not
 * set. No dynamic imports by string. Entries are validated by src/config/activeField.ts.
 */
import { pharmacyFieldConfig } from './pharmacy/field.config';

export const fieldRegistry = {
  pharmacy: pharmacyFieldConfig,
} as const;

export const defaultFieldId = 'pharmacy';
