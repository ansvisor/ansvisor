// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BOARD_LIMITS, onePage } from './board';

const sov = (names: [string, number][]) =>
  names.map(([provider, value]) => ({ provider, sov: value }));

describe('the board report keeps to one page (growth plan item 17)', () => {
  const snapshot = {
    brandName: 'Brewline',
    insights: { totalMentions: 120 },
    shareOfVoice: {
      overallSov: 31,
      overallSovChange: 2.5,
      byPlatform: sov([
        ['perplexity', 12],
        ['chatgpt', 40],
        ['gemini', 22],
        ['copilot', 9],
        ['claude', 30],
        ['grok', 5],
        ['ai_mode', 18],
      ]),
    },
    aiTraffic: {
      totalVisits: 1840,
      change: 12.5,
      platformBreakdown: [
        { platform: 'chatgpt', visits: 900 },
        { platform: 'perplexity', visits: 500 },
        { platform: 'gemini', visits: 300 },
        { platform: 'claude', visits: 140 },
      ],
      topPages: [{ url: '/pricing', visits: 400 }],
    },
  };

  it('keeps the platforms with the largest share of voice, largest first', () => {
    const page = onePage(snapshot);
    expect(page.shareOfVoice.byPlatform.map((p) => p.provider)).toEqual([
      'chatgpt',
      'claude',
      'gemini',
      'ai_mode',
      'perplexity',
    ]);
    expect(page.shareOfVoice.byPlatform).toHaveLength(BOARD_LIMITS.sovPlatforms);
  });

  it('keeps the top AI traffic platforms and drops the page list', () => {
    const page = onePage(snapshot);
    expect(page.aiTraffic.platformBreakdown.map((p) => p.platform)).toEqual([
      'chatgpt',
      'perplexity',
      'gemini',
    ]);
    expect(page.aiTraffic.topPages).toEqual([]);
  });

  it('keeps every total, and leaves the snapshot it was given alone', () => {
    const page = onePage(snapshot);
    expect(page.shareOfVoice.overallSov).toBe(31);
    expect(page.aiTraffic.totalVisits).toBe(1840);
    expect(page.insights).toBe(snapshot.insights);
    expect(snapshot.shareOfVoice.byPlatform).toHaveLength(7);
    expect(snapshot.aiTraffic.topPages).toHaveLength(1);
  });

  it('leaves out what the report has no section for', () => {
    const bare: { brandName: string; aiTraffic?: undefined } = { brandName: 'Brewline' };
    expect(onePage(bare)).toEqual({ brandName: 'Brewline' });
  });
});
