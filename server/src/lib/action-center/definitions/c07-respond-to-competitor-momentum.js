/**
 * C07 — Respond to Competitor Momentum.
 *
 * Signal: A competitor’s mentions growing fast: week over week in the
 * library's read, or a jump in the weekly pulse.
 *
 * Version 2 (AC queue 0, 12-10): P04 (defend against competitor gains, the
 * pulse's `competitor_surge`) is merged in. Both say one competitor is gaining
 * and plan the same work, so a gaining competitor gets one action. Its impact
 * is still the strongest signal's: a surge keeps it high.
 */

import { competitorNames, targetPayload } from './_helpers.js';

export default {
  id: 'respond_to_competitor_momentum',
  code: 'C07',
  version: 2,
  category: 'compete',
  name: 'Respond to Competitor Momentum',
  signalKinds: ['competitor_momentum', 'competitor_surge'],
  requires: ['tracking', 'competitors'],
  optional: ['search_console', 'analytics'],
  enabled: true,
  tasks: [
    'analyze_competitor_visibility',
    'analyze_competitor_citations',
    'analyze_competitor_content',
    'cluster_prompts',
    'analyze_gsc_demand',
    'analyze_ga4_outcomes',
    'prioritize_targets',
    'identify_content_gaps',
    { branch: [['optimize_content'], ['create_content_brief', 'create_content_draft']] },
    'validate_competitive_gap',
    'measure_action_outcome',
  ],

  payload(byKind) {
    return { ...targetPayload(byKind, 'competitors'), competitorNames: competitorNames(byKind) };
  },
};
