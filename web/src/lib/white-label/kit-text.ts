import { z } from 'zod';
import { COMPANY_NAME_MAX, FOOTER_MAX, HEX, normalizeHex } from './kit';

/** One line of text, trimmed; empty is no value. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value))
    .nullable()
    .transform((value) => value || null);

/**
 * The kit's words and color, as Settings › White label saves them. Apart from
 * kit.ts: the menu and the page's frame use that one, and would bring the validation library with every page.
 */
export const kitTextSchema = z.object({
  companyName: line(COMPANY_NAME_MAX),
  footerText: line(FOOTER_MAX),
  accentColor: z
    .string()
    .regex(HEX)
    .nullable()
    .transform((value) => (value ? normalizeHex(value) : null)),
});

export type KitTextInput = z.input<typeof kitTextSchema>;
