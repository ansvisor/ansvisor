/**
 * Prompts a workspace may simulate a month, by plan (owner, 2026-12-31). The
 * one place they are set; web/src/lib/simulation/allowance.ts keeps a copy
 * for the staff's page, held to this by its test.
 */
export const MONTHLY_SIMULATED_PROMPTS = {
  // Proposed, not decided yet.
  starter: 20,
  growth: 100,
  // Set for each customer by Ansvisor staff.
  enterprise: 0,
  agency_10: 250,
  agency_25: 500,
};
