/**
 * F17 — Link Sold-Out Products AI Recommends (#4233).
 *
 * Signal: products AI answers showed on several days of the week that the
 * brand's catalog has no variant of in stock (shopping_sold_out_products,
 * 00799). A person links each one's page to similar products in stock, which
 * the step names. Ansvisor changes nothing in a store or a feed.
 */

import { targetPayload } from './_helpers.js';

export default {
  id: 'link_sold_out_products',
  code: 'F17',
  version: 1,
  category: 'fix',
  name: 'Link Sold-Out Products AI Recommends',
  signalKinds: ['sold_out_recommended'],
  requires: ['tracking'],
  optional: [],
  enabled: true,
  tasks: ['link_in_stock_products', 'measure_action_outcome'],

  payload(byKind) {
    return targetPayload(byKind, 'pages');
  },
};
