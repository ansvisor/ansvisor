import { describe, expect, it } from 'vitest';
import { PLANS } from '@/config/plans';
import { breakdownForPlan, planEngineKeys, trackedEngineKeys } from './plan-engines';

const row = (platform: string, brandScore = 40, competitorScore = 30) => ({
  platform,
  brandScore,
  competitorScore,
  diff: brandScore - competitorScore,
});

describe('the Platform Breakdown keeps to the plan (UX audit CP-04)', () => {
  it("reads Growth's scraped engines, Copilot (Bing AI Mode) among them, and not Claude", () => {
    const keys = planEngineKeys(PLANS.growth.limits.allowedScrapers, []);
    expect([...keys].sort()).toEqual([
      'copilot',
      'google',
      'googleAiMode',
      'googleAio',
      'openai',
      'xai',
    ]);
    // Starter: ChatGPT and Gemini only.
    expect([...planEngineKeys(PLANS.starter.limits.allowedScrapers, [])].sort()).toEqual([
      'google',
      'openai',
    ]);
  });

  it('leaves out engines outside the plan, names them, and adds the tracked ones without answers', () => {
    const keys = planEngineKeys(PLANS.growth.limits.allowedScrapers, []);
    const { rows, notInPlan } = breakdownForPlan(
      [row('ChatGPT'), row('Claude', 0, 0), row('Gemini'), row('Google AI Mode')],
      keys,
      trackedEngineKeys(['chatgpt-web', 'gemini-web', 'google-aimode', 'grok-web', 'claude-web']),
    );
    expect(rows.map((r) => [r.platform, !!r.noAnswers])).toEqual([
      ['ChatGPT', false],
      ['Gemini', false],
      ['Google AI Mode', false],
      ['Grok', true],
    ]);
    expect(notInPlan).toEqual(['Claude']);
  });

  it('lists only the engines with answers while the tracked ones are unknown', () => {
    const keys = planEngineKeys(PLANS.growth.limits.allowedScrapers, []);
    expect(breakdownForPlan([row('ChatGPT')], keys, null).rows.map((r) => r.platform)).toEqual([
      'ChatGPT',
    ]);
  });

  it('keeps every row with no plan (self-hosted), and adds the tracked ones', () => {
    const tracked = trackedEngineKeys(['grok-web', 'chatgpt-web', 'chatgpt-shopping']);
    expect(
      breakdownForPlan([row('ChatGPT')], null, tracked).rows.map((r) => [
        r.platform,
        !!r.noAnswers,
      ]),
    ).toEqual([
      ['ChatGPT', false],
      ['Grok', true],
    ]);
    const { rows, notInPlan } = breakdownForPlan([row('Claude'), row('ChatGPT')], null, null);
    expect(rows.map((r) => r.platform)).toEqual(['Claude', 'ChatGPT']);
    expect(notInPlan).toEqual([]);
  });
});
