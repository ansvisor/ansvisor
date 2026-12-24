/**
 * F01 — Fix Low AI-Readiness Pages.
 *
 * Signal: Pages whose Site Audit score is below threshold.
 *
 * Version 2: the task plan now follows the specification's library, and the
 * payload names its targets.
 *
 * Version 3 (AC queue 0, 12-10): the fallback among the fixes. A low score is
 * what a specific problem looks like from the outside; a page another fix
 * names tonight (its crawler access, structured data, canonical tag…) is that
 * fix's to work on, with the reason the score is low. So F01 lists only the
 * low-scoring pages nothing more specific covers, and with none left it names
 * no page and stays a signal (the net action rule, net-action.js).
 */

import { targetPayload } from './_helpers.js';

export default {
  id: 'fix_low_scores',
  code: 'F01',
  version: 3,
  category: 'fix',
  name: 'Fix Low AI-Readiness Pages',
  signalKinds: ['audit_low_score'],
  requires: ['site_audits'],
  optional: [],
  enabled: true,
  // Its targets go only where no other fix names them tonight (generate.js).
  fallback: true,
  tasks: [
    'analyze_site_audit',
    'prioritize_targets',
    { branch: [['fix_technical_issue'], ['optimize_content']] },
    'validate_technical_fix',
    'measure_action_outcome',
  ],

  payload(byKind, { covered } = {}) {
    // The count is the list the action keeps (AC-009), as g01's.
    const base = targetPayload(byKind, 'pages', {}, { except: covered });
    return { ...base, pageCount: base.targetCount };
  },
};
