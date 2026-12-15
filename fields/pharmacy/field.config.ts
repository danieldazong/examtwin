/**
 * ExamTwin Pharmacy field app config (PRD 7.1). Public identifiers only, never secrets.
 * supportEmail is a placeholder until the examtwin.com domain is confirmed.
 */
import type { FieldConfig } from '@/config/schemas/fieldConfig';

export const pharmacyFieldConfig = {
  id: 'pharmacy',
  displayName: 'ExamTwin Pharmacy',
  brandIcon: 'brand-pharmacy',
  examIds: ['ptce'],
  entitlementId: 'pharmacy_full',
  productIds: {
    oneMonth: 'examtwin_pharmacy_1m',
    threeMonths: 'examtwin_pharmacy_3m',
    twelveMonths: 'examtwin_pharmacy_12m',
  },
  supportEmail: 'support@examtwin.com',
} satisfies FieldConfig;
