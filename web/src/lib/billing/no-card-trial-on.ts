import { NO_CARD_TRIAL } from '@/config/plans';

/**
 * Whether the plan step offers the no-card trial: NO_CARD_TRIAL=on|off, else
 * the config. Apart from no-card-trial.ts, which re-exports it, so the public
 * plan facts (lib/public-plans.ts) read it without that module's imports.
 */
export function noCardTrialOn(env: Record<string, string | undefined> = process.env): boolean {
  const value = env.NO_CARD_TRIAL?.trim().toLowerCase();
  if (value === 'on') return true;
  if (value === 'off') return false;
  return NO_CARD_TRIAL.enabled;
}
