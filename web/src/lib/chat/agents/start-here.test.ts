import { describe, expect, it } from 'vitest';
import { SITE_TYPES } from '@/lib/content/page-types';
import { AGENT_PRESETS, presetsOnInstall } from './catalog';
import { START_HERE, startHerePresets } from './start-here';

/**
 * Ready to use's "Start here" row: three ready-to-use agents by the brand's
 * site type, each one a first run can start with no connection to make, and
 * each one this install offers with every flag off.
 */
describe('START_HERE', () => {
  it('names three different agents for every site type', () => {
    for (const type of SITE_TYPES) {
      expect(START_HERE[type]).toHaveLength(3);
      expect(new Set(START_HERE[type]).size).toBe(3);
    }
  });

  it('names only ready agents with no required connection, offered with every flag off', () => {
    const offered = presetsOnInstall();
    for (const id of Object.values(START_HERE).flat()) {
      const preset = offered.find((p) => p.id === id);
      expect(preset, id).toBeDefined();
      expect(preset?.status, id).toBe('ready');
      expect(preset?.connections.some((c) => c.required) ?? true, id).toBe(false);
    }
  });

  it("puts the site type's own pack agent first, where one is ready", () => {
    for (const type of SITE_TYPES) {
      const [first] = START_HERE[type];
      expect(AGENT_PRESETS.find((p) => p.id === first)?.businessTypes, type).toContain(type);
    }
  });
});

describe('startHerePresets', () => {
  it("gives the site type's three, in order", () => {
    expect(startHerePresets('ecommerce', AGENT_PRESETS).map((p) => p.id)).toEqual([
      'product-answer-pages',
      'seasonal-prompt-planner',
      'competitor-watch',
    ]);
    expect(startHerePresets('b2b', AGENT_PRESETS).map((p) => p.id)).toEqual([
      'alternatives-comparison-pages',
      'integration-questions',
      'competitor-watch',
    ]);
  });

  it('leaves out an agent the list doesn’t offer', () => {
    const without = AGENT_PRESETS.filter((p) => p.id !== 'integration-questions');
    expect(startHerePresets('b2b', without).map((p) => p.id)).toEqual([
      'alternatives-comparison-pages',
      'competitor-watch',
    ]);
  });

  it('has none without a site type', () => {
    expect(startHerePresets(null, AGENT_PRESETS)).toEqual([]);
    expect(startHerePresets('marketplace', AGENT_PRESETS)).toEqual([]);
  });
});
