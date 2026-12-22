import { describe, expect, it } from 'vitest';
import { actionSource, matchesWorker } from './source';

describe('actionSource', () => {
  it('names the page a person sent the action from', () => {
    expect(actionSource({ kind: 'audit_page' })).toBe('audit');
    expect(actionSource({ kind: 'content_opportunity' })).toBe('content');
    expect(actionSource({ kind: 'content_draft' })).toBe('content');
    expect(actionSource({ kind: 'topic_opportunity' })).toBe('content');
    expect(actionSource({ kind: 'prompt_improve' })).toBe('prompts');
    expect(actionSource({ kind: 'topic_competitor_gap' })).toBe('prompts');
    expect(actionSource({ kind: 'traffic_pages' })).toBe('traffic');
    expect(actionSource({ kind: 'mention_review' })).toBe('mentions');
    expect(actionSource({ kind: 'shopping_product' })).toBe('products');
  });

  it('tells Chat apart from an action added by hand', () => {
    expect(actionSource({ kind: 'chat_finding', payload: { source: 'chat' } })).toBe('chat');
    expect(actionSource({ kind: 'chat_finding', payload: { source: 'ads' } })).toBe('chat');
    expect(actionSource({ kind: 'chat_finding', payload: { source: 'manual' } })).toBe('manual');
  });

  it('reads every other kind as a Signal', () => {
    expect(actionSource({ kind: 'f14-fix-canonical-tags' })).toBe('signals');
    expect(actionSource({ kind: 'business_hub_setup' })).toBe('signals');
  });
});

describe('matchesWorker', () => {
  it('filters by whether an agent works on the action', () => {
    expect(matchesWorker({ agentWork: true }, 'all')).toBe(true);
    expect(matchesWorker({ agentWork: true }, 'agent')).toBe(true);
    expect(matchesWorker({ agentWork: false }, 'agent')).toBe(false);
    expect(matchesWorker({}, 'people')).toBe(true);
    expect(matchesWorker({ agentWork: true }, 'people')).toBe(false);
  });
});
