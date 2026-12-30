/**
 * P11 — Strengthen a Second Cited Page (#4265).
 *
 * Signal: one page in 40% or more of the answers that cite the brand, over 30
 * days and in each half of them. The work is on the page named second: the
 * brand's other page the same prompts cite most, so a change to the first
 * doesn't take most of its citations with it.
 */

import { first, targetPayload } from './_helpers.js';

export default {
  id: 'strengthen_second_page',
  code: 'P11',
  version: 1,
  category: 'protect',
  name: 'Strengthen a Second Cited Page',
  signalKinds: ['citations_on_one_page'],
  requires: ['tracking'],
  optional: [],
  enabled: true,
  tasks: [
    'analyze_citations',
    'optimize_content',
    'publish_content',
    'add_internal_links',
    'validate_citations',
    'measure_action_outcome',
  ],

  payload(byKind) {
    const found = first(byKind, 'citations_on_one_page')?.payload ?? {};
    return targetPayload(byKind, 'prompts', {
      // The page to work on; the one the brand depends on is only named.
      pages: found.secondUrl ? [found.secondUrl] : [],
      mainPage: found.url ?? null,
    });
  },
};
