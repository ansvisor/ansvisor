/**
 * G22 — Be Named Every Time (owner, 30 Dec 2026).
 *
 * Signal: a topic's prompts where AI names the brand on some days and leaves
 * it out on others (unsteady_prompts, 00803). The brand is already close, so
 * a stronger page is the quicker win. Prompts named steadily in the last 7
 * days are never in it, and the signal ends by itself once they are.
 */

import { targetPayload } from './_helpers.js';

export default {
  id: 'steady_topic_visibility',
  code: 'G22',
  version: 1,
  category: 'growth',
  name: 'Be Named Every Time',
  signalKinds: ['topic_unsteady'],
  requires: ['tracking', 'topics'],
  optional: ['search_console'],
  enabled: true,
  tasks: [
    'analyze_ai_responses',
    'identify_target_pages',
    'identify_content_gaps',
    { branch: [['optimize_content'], ['create_content_brief', 'create_content_draft']] },
    'publish_content',
    'validate_ai_visibility',
    'measure_action_outcome',
  ],

  payload(byKind) {
    const topics = (byKind.get('topic_unsteady') ?? [])
      .map((signal) => signal.payload?.topicName)
      .filter(Boolean);
    return {
      ...targetPayload(byKind, 'prompts'),
      ...(topics.length === 1 ? { topicName: topics[0] } : {}),
    };
  },
};
