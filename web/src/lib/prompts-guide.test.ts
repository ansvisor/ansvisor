import { describe, expect, it } from 'vitest';
import type { GettingStartedFacts } from '@/lib/getting-started/steps';
import {
  PROMPTS_GUIDE_COUNTED,
  isPromptsGuideStep,
  promptsGuideDone,
  promptsGuideProgress,
  promptsGuideRecordKey,
  promptsGuideSkipped,
} from './prompts-guide';

const facts = (over: Partial<GettingStartedFacts> = {}): GettingStartedFacts => ({
  startedAt: null,
  dismissedAt: null,
  confirmedAt: null,
  records: {},
  recordedAt: {},
  kpiSetupAt: null,
  competitors: 0,
  topicPrompts: [],
  gsc: false,
  ga: false,
  firstAnswer: false,
  firstVisit: false,
  dataSuggestions: 0,
  dataTracked: 0,
  contentSuggestions: 0,
  contentPicked: 0,
  contentCreated: 0,
  contentRecent: 0,
  audits: 0,
  draftsCreated: 0,
  draftsOptimized: 0,
  sellsOnline: false,
  catalogSynced: false,
  ...over,
});

describe('the Prompts guide (UX-11)', () => {
  it('counts every step but the coming-soon ones', () => {
    expect(PROMPTS_GUIDE_COUNTED.map((s) => s.key)).not.toContain('mentions');
    expect(PROMPTS_GUIDE_COUNTED.map((s) => s.key)).not.toContain('ads');
    expect(PROMPTS_GUIDE_COUNTED).toHaveLength(8);
    expect(isPromptsGuideStep('ga')).toBe(true);
    expect(isPromptsGuideStep('ads')).toBe(false);
    expect(isPromptsGuideStep('kpis')).toBe(false);
  });

  it("keeps its records under keys the steps table takes, apart from Getting started's", () => {
    expect(promptsGuideRecordKey('moreTracking')).toBe('prompts_guide_more_tracking');
    expect(promptsGuideRecordKey('trafficCode')).toBe('prompts_guide_traffic_code');
    for (const { key } of PROMPTS_GUIDE_COUNTED) {
      expect(promptsGuideRecordKey(key)).toMatch(/^[a-z_]{1,40}$/);
    }
  });

  it('marks More tracking done from its record, and reads skips that are not done', () => {
    const read = facts({
      gsc: true,
      records: {
        prompts_guide_more_tracking: 'done',
        prompts_guide_gsc: 'skipped',
        prompts_guide_audit: 'skipped',
        gsc: 'skipped',
      },
    });
    expect([...promptsGuideDone(read)]).toEqual(['gsc', 'moreTracking']);
    // Search Console is done by the data, so its skip no longer counts as one.
    expect([...promptsGuideSkipped(read)]).toEqual(['audit']);
  });

  it('is finished once every counted step is done or skipped', () => {
    const keys = PROMPTS_GUIDE_COUNTED.map((s) => s.key);
    expect(promptsGuideProgress(new Set(keys.slice(0, 3)), new Set(keys.slice(3, 5)))).toEqual({
      complete: 5,
      total: 8,
      finished: false,
    });
    expect(promptsGuideProgress(new Set(keys.slice(0, 4)), new Set(keys.slice(4)))).toEqual({
      complete: 8,
      total: 8,
      finished: true,
    });
    expect(promptsGuideDone(null).size).toBe(0);
    expect(promptsGuideSkipped(null).size).toBe(0);
  });
});
