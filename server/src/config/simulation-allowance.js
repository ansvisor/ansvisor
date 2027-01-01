/**
 * Prompts a workspace may simulate a month, by plan (owner, 2026-12-31). The
 * one place they are set; web/src/lib/simulation/allowance.ts keeps a copy
 * for the staff's page, held to this by its test.
 */
export const MONTHLY_SIMULATED_PROMPTS = {
  starter: 10,
  growth: 50,
  // Set for each customer by Ansvisor staff.
  enterprise: 0,
  agency_10: 250,
  agency_25: 500,
};
