/**
 * G06 — Capture Query Fan-Out Opportunities.
 *
 * Signal: Fan-out queries the engines ran across several prompts, with no
 * brand presence, whether or not a competitor's pages answer them.
 *
 * Version 2 (AC queue 0, 12-10): C06 (competitor fan-outs) is merged in. Both
 * name the same queries and plan the same content; the competitor steps apply
 * where the brand tracks competitors.
 */

import { targetPayload } from './_helpers.js';

export default {
  id: 'capture_fanout_opportunities',
  code: 'G06',
  version: 2,
  category: 'growth',
  name: 'Capture Query Fan-Out Opportunities',
  signalKinds: ['fanout_gap', 'competitor_fanout_gap'],
  requires: ['tracking'],
  optional: ['competitors'],
  enabled: true,
  tasks: [
    'analyze_fanout_gap',
    'analyze_competitor_visibility',
    'cluster_prompts',
    'prioritize_targets',
    'map_prompts_to_content',
    'identify_content_gaps',
    { branch: [['optimize_content'], ['create_content_brief', 'create_content_draft']] },
    'publish_content',
    'validate_ai_visibility',
    'validate_competitive_gap',
    'measure_action_outcome',
  ],

  payload(byKind) {
    return targetPayload(byKind, 'queries');
  },
};
