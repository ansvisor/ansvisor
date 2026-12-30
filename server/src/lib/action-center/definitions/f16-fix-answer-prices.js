/**
 * F16 — Fix Prices AI Shows Wrong (#4232).
 *
 * Signal: products AI answers show, with a link to the brand's own site, at
 * another price than its catalog's, on several days of the week
 * (shopping_price_differences, 00798). A person checks that the product
 * page, its structured data and the product feed give the same price.
 * Ansvisor changes nothing in a store or a feed.
 */

import { targetPayload } from './_helpers.js';

export default {
  id: 'fix_answer_prices',
  code: 'F16',
  version: 1,
  category: 'fix',
  name: 'Fix Prices AI Shows Wrong',
  signalKinds: ['answer_price_mismatch'],
  requires: ['tracking'],
  optional: [],
  enabled: true,
  tasks: ['check_product_prices', 'measure_action_outcome'],

  payload(byKind) {
    return targetPayload(byKind, 'pages');
  },
};
