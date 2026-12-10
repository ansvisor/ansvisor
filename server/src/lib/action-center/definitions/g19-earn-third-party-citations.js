/**
 * G19 — Earn Third-Party Citations.
 *
 * Signal: Sources AI answers cite where the brand appears, but rarely: used
 * when answers discuss the brand, which could reference its own pages, or
 * busy sources the brand seldom appears beside.
 *
 * Version 2 (AC queue 0, 12-10): G07 (authority citations) is merged in. Both
 * come from `classifySource` in signals/library/classify.js, split only by how
 * many answers cite the source; the work is the same.
 */

import { targetPayload } from './_helpers.js';

export default {
  id: 'earn_third_party_citations',
  code: 'G19',
  version: 2,
  category: 'growth',
  name: 'Earn Third-Party Citations',
  signalKinds: ['third_party_citation_gap', 'authority_citation_gap'],
  requires: ['tracking'],
  optional: ['competitors'],
  enabled: true,
  tasks: [
    'analyze_citations',
    'analyze_third_party_sources',
    'analyze_competitor_citations',
    'identify_citation_gaps',
    'identify_target_sources',
    'identify_inclusion_path',
    'strengthen_reference_asset',
    'prepare_outreach',
    'execute_outreach',
    'track_third_party_status',
    'validate_third_party_citation',
    'measure_action_outcome',
  ],

  payload(byKind) {
    return targetPayload(byKind, 'sources');
  },
};
