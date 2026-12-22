import { describe, expect, it } from 'vitest';
import { AGENT_PRESETS, isOperatorPreset } from '@/lib/chat/agents/catalog';
import { ACTION_CATEGORIES, ACTION_KINDS } from './registry';
import { DO_IT_CATEGORY_PRESETS, DO_IT_KIND_PRESETS, doItPresetId } from './do-it-for-me';

/**
 * Do it for me (growth plan item 18): the ready-made agent for an action's
 * type, by its kind first, then its category; none for Growth and the rest
 * of Fix, which keep Run agent's picker.
 */

describe('the ready-made agent for an action', () => {
  it('picks each category’s agent: the one its Signals trigger', () => {
    expect(doItPresetId({ kind: 'recover_lost_citations', category: 'recover' })).toBe(
      'citation-winback',
    );
    expect(doItPresetId({ kind: 'close_competitor_gap', category: 'compete' })).toBe(
      'competitor-watch',
    );
    expect(doItPresetId({ kind: 'protect_valuable_citations', category: 'protect' })).toBe(
      'content-freshness',
    );
    for (const [category, id] of Object.entries(DO_IT_CATEGORY_PRESETS)) {
      const preset = AGENT_PRESETS.find((p) => p.id === id)!;
      expect(preset.triggers).toContainEqual({ kind: 'signal', category });
    }
  });

  it('picks a kind’s own agent before its category’s', () => {
    expect(doItPresetId({ kind: 'capture_fanout_opportunities', category: 'growth' })).toBe(
      'fanout-gap-filler',
    );
    expect(doItPresetId({ kind: 'fix_outdated_content', category: 'fix' })).toBe(
      'content-freshness',
    );
    expect(doItPresetId({ kind: 'fix_crawler_access', category: 'fix' })).toBe('technical-fixer');
  });

  it('has none for Growth, the rest of Fix, or a kind it doesn’t know', () => {
    expect(doItPresetId({ kind: 'create_content_for_topics', category: 'growth' })).toBeNull();
    expect(doItPresetId({ kind: 'fix_low_scores', category: 'fix' })).toBeNull();
    expect(doItPresetId({ kind: 'constructor', category: 'growth' })).toBeNull();
    expect(doItPresetId({ kind: 'toString', category: 'fix' })).toBeNull();
  });

  it('names only ready agents that run on one action with no connection to make', () => {
    const ids = [...Object.values(DO_IT_KIND_PRESETS), ...Object.values(DO_IT_CATEGORY_PRESETS)];
    for (const id of ids) {
      const preset = AGENT_PRESETS.find((p) => p.id === id);
      expect(preset, id).toBeDefined();
      expect(preset!.status).toBe('ready');
      // An AEO Operator never runs on one action; a required connection would stop the run.
      expect(isOperatorPreset(preset!)).toBe(false);
      expect(preset!.connections.filter((c) => c.required)).toEqual([]);
      // Never Full auto: one yes to one run isn't choosing it.
      expect(preset!.mode).not.toBe('full_auto');
    }
    // Only real kinds and categories.
    for (const kind of Object.keys(DO_IT_KIND_PRESETS)) {
      expect(ACTION_KINDS as readonly string[]).toContain(kind);
    }
    for (const category of Object.keys(DO_IT_CATEGORY_PRESETS)) {
      expect(ACTION_CATEGORIES as readonly string[]).toContain(category);
    }
  });
});
