/**
 * G18 — Earn Third-Party Brand Presence.
 *
 * Signal: Sources AI answers cite where the brand never appears, whether or
 * not a competitor does.
 *
 * Version 2 (AC queue 0, 12-10): C03 (sources cited beside competitors) and
 * C08 (sources competitors win) are merged in. All three are one read,
 * `classifySource` in signals/library/classify.js, split by how often a
 * competitor appears there; the work is the same, so a brand got up to three
 * actions saying one thing. The signal kinds still say which it is, and the
 * competitor steps apply where the brand tracks competitors.
 */

import { targetPayload } from './_helpers.js';

export default {
  id: 'earn_third_party_presence',
  code: 'G18',
  version: 2,
  category: 'growth',
  name: 'Earn Third-Party Brand Presence',
  signalKinds: ['third_party_presence_gap', 'competitor_cited_source', 'competitor_winning_source'],
  requires: ['tracking'],
  optional: ['competitors'],
  enabled: true,
  tasks: [
    'analyze_third_party_sources',
    'analyze_competitor_citations',
    'analyze_competitor_content',
    'identify_target_sources',
    'identify_inclusion_path',
    'prepare_contribution',
    'prepare_outreach',
    'execute_outreach',
    'track_third_party_status',
    'validate_third_party_presence',
    'validate_competitive_gap',
    'measure_action_outcome',
  ],

  payload(byKind) {
    return targetPayload(byKind, 'sources');
  },
};
