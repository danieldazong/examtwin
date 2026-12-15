import { z } from 'zod';

import { ICON_NAMES } from '@/components/iconNames';

import { findDuplicates, nonEmptyText, slugSchema } from './common';

const productIdSchema = z
  .string()
  .regex(
    /^[a-z0-9]+(?:[._][a-z0-9]+)*$/,
    'store product ids use lowercase letters, digits, "_" or "."',
  );

const productIdsSchema = z.strictObject({
  oneMonth: productIdSchema,
  threeMonths: productIdSchema,
  twelveMonths: productIdSchema,
});

/**
 * The brand mark a field shows in the app header (the exam picker design shows the field's icon
 * next to the app name). It must be one of the app's semantic icon names: the allowed list is
 * derived from the Icon component's map (src/components/iconNames.ts), never copied by hand, so a
 * name with no bundled glyph can never pass validation (PROMPT 011).
 */
const brandIconSchema = z.enum(ICON_NAMES, {
  error: (issue) =>
    `brandIcon "${String(issue.input)}" is not an icon name in src/components/iconNames.ts`,
});

/**
 * Validates one field app config (D6). Objects are strict, so an unknown key (for example a
 * stray API key) is rejected: field configs hold public identifiers only, never secrets.
 */
export const fieldConfigSchema = z
  .strictObject({
    id: slugSchema,
    displayName: nonEmptyText(),
    brandIcon: brandIconSchema,
    examIds: z.array(slugSchema).min(1, 'a field must list at least one exam'),
    entitlementId: slugSchema,
    productIds: productIdsSchema,
    supportEmail: z.email('supportEmail must be a valid email address'),
  })
  .superRefine((config, ctx) => {
    for (const duplicate of findDuplicates(config.examIds)) {
      ctx.addIssue({
        code: 'custom',
        path: ['examIds'],
        message: `exam id "${duplicate}" is listed more than once`,
      });
    }
    for (const duplicate of findDuplicates(Object.values(config.productIds))) {
      ctx.addIssue({
        code: 'custom',
        path: ['productIds'],
        message: `product id "${duplicate}" is used for more than one plan`,
      });
    }
  });

export type FieldConfig = z.infer<typeof fieldConfigSchema>;
