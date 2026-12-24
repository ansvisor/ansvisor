import type { AuditSignal, GoogleEligibility } from '@/lib/actions/audits';

/**
 * The checks a page fails, as the Action Center's page check reads them
 * (learning D2; server action-center/from-audit.js): a fail, and a warning
 * only for JSON-LD validity, whose warning is a broken block; and the
 * Google AI Overviews & AI Mode eligibility checks it fails, sent with them.
 */
export function failingChecks(
  signals: Pick<AuditSignal, 'key' | 'status'>[],
  google: Pick<GoogleEligibility, 'checks'> | null = null,
): number {
  return (
    signals.filter(
      (s) => s.status === 'fail' || (s.status === 'warn' && s.key === 'json-ld-validity'),
    ).length + (google?.checks ?? []).filter((c) => c.status === 'fail').length
  );
}
