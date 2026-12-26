import { z } from 'zod';

/**
 * PATCH /api/stripe/subscription's body. Apart from plan-purchase.ts:
 * the menu and the page's frame use that one, and would bring the validation library with every page.
 */
export const planRequestSchema = z.object({
  newPlanId: z.enum(['starter', 'growth']).optional(),
  interval: z.enum(['month', 'year']).optional(),
  reactivate: z.boolean().optional(),
  /** End a free trial today on the chosen plan and period; the card on file pays at once. */
  buyNow: z.boolean().optional(),
  promoCode: z.string().trim().max(64).optional(),
});

export type PlanRequest = z.infer<typeof planRequestSchema>;
