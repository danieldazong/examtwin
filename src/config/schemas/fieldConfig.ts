import { z } from 'zod';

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
 * Validates one field app config (D6). Objects are strict, so an unknown key (for example a
 * stray API key) is rejected: field configs hold public identifiers only, never secrets.
 */
export const fieldConfigSchema = z
  .strictObject({
    id: slugSchema,
    displayName: nonEmptyText(),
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
