/**
 * R03 — Recover AI Traffic.
 *
 * Signal: AI referral traffic falling significantly: over two weeks against
 * the two before, or by 40% week over week (AT-013, spec §3.8).
 *
 * Version 2 (AC queue 0, 12-10): P09 (search and AI traffic falling together,
 * `cross_channel_risk`) and R11 (AI traffic falling with mentions,
 * `visibility_traffic_loss`) are folded in. Those two are site-wide: they name
 * no page to work on, only that the fall is wider. Here they are evidence
 * beside the pages that lost traffic, and never targets of their own: an
 * action with nothing but them names no page and stays a signal (the net
 * action rule, net-action.js).
 */

import { targetPayload } from './_helpers.js';

/** Signals about the whole site, not a page. */
const SITE_WIDE = new Set(['cross_channel_risk', 'visibility_traffic_loss']);

export default {
  id: 'recover_ai_traffic',
  code: 'R03',
  version: 2,
  category: 'recover',
  name: 'Recover AI Traffic',
  signalKinds: [
    'ai_traffic_drop',
    'ai_visits_weekly_drop',
    'cross_channel_risk',
    'visibility_traffic_loss',
  ],
  requires: ['ai_traffic'],
  optional: ['analytics'],
  enabled: true,
  tasks: [
    'analyze_ai_traffic',
    'analyze_gsc_demand',
    'analyze_visibility_change',
    'analyze_citations',
    'analyze_ga4_outcomes',
    'identify_target_pages',
    'identify_content_gaps',
    'optimize_content',
    'validate_ai_traffic',
    'measure_action_outcome',
  ],

  payload(byKind) {
    const pages = new Map([...byKind].filter(([kind]) => !SITE_WIDE.has(kind)));
    return targetPayload(pages, 'pages');
  },
};
