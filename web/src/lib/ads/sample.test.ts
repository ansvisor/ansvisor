import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import {
  ADS_SAMPLE_PROMPTS,
  sampleAccounts,
  sampleCampaigns,
  sampleOpportunities,
  sampleOpportunity,
  sampleOverview,
  type AdsSampleWords,
} from './sample';
import { ADS_PERIODS } from './tabs';

/** Early access's example: its tabs agree with each other. */

const NOW = Date.parse('2027-01-02T10:00:00Z');
const w: AdsSampleWords = {
  topic: (k) => k,
  prompt: (k) => k,
  search: (k) => k,
  answer: (k, n) => `${k} ${n.first} ${n.second} ${n.third}`,
  ad: (topic, part) => `${topic} ${part}`,
};
const { rows } = sampleOpportunities(w, '30d', NOW);

describe("Ads' example", () => {
  it.each(ADS_PERIODS)('counts the rows and adds up the campaigns over %s', (period) => {
    const overview = sampleOverview(period);
    const { campaigns } = sampleCampaigns(w, period, NOW);
    const spent = campaigns.reduce((sum, c) => sum + c.spend, 0);
    expect(overview.total).toBe(rows.length);
    expect(overview.bar.earned).toBe(rows.filter((r) => r.weCited).length);
    expect(overview.bar.earned + overview.bar.neither).toBe(overview.total);
    expect(overview.cost!.spend[0].amount).toBeCloseTo(spent, 2);
    expect(overview.cost!.perSignup!.amount).toBeCloseTo(spent / overview.signups!, 2);
    for (const c of campaigns) expect(c.cpc).toBeCloseTo(c.spend / c.clicks, 2);
  });

  it('decides as the rule does, with one decision a person changed', () => {
    for (const r of rows) {
      const pays = r.leader !== 'us' && (r.volume ?? 0) >= 1000;
      expect(r.recommended, r.promptId).toBe(pays ? 'earn_pay' : 'earn');
      expect(r.decision).toBe(r.override?.decision ?? r.recommended);
    }
    expect(rows.filter((r) => r.override)).toHaveLength(1);
    expect(new Set(rows.map((r) => r.decision))).toEqual(new Set(['earn', 'pay', 'earn_pay']));
  });

  it('lists the most searched first, and answers agree with who AI picks', () => {
    const volumes = rows.map((r) => r.volume ?? -1);
    expect(volumes).toEqual([...volumes].sort((a, b) => b - a));
    for (const r of rows) {
      const { answers } = sampleOpportunity(r.promptId as never, w, NOW);
      const first = r.leader === 'us' ? 'Nike' : r.leaderName;
      for (const a of answers) expect(a.excerpt.split(' ')[1], r.promptId).toBe(first);
      expect(answers[0].mentionPosition).toBe(r.leader === 'us' ? 1 : r.ourPosition);
    }
  });

  it('has words for every prompt, and names only ChatGPT Ads', () => {
    const { prompts, waiting } = en.simulation.sample;
    for (const key of ADS_SAMPLE_PROMPTS) expect({ ...prompts, ...waiting }).toHaveProperty(key);
    expect(sampleAccounts(NOW).map((a) => a.platform)).toEqual(['chatgpt']);
  });
});
