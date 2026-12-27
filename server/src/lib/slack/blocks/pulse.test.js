import { describe, expect, it } from 'vitest';
import { pulseMessage } from './pulse.js';

/**
 * The Daily Pulse in Slack (#2139): the e-mail's numbers, highlights and
 * warnings in Block Kit, with the links to Visibility and the Pulse's
 * settings; Slack's markup escaped, lists capped.
 */

const METRICS = {
  windowDays: 1,
  kpis: {
    totalResults: 120,
    visibilityRate: 34,
    weekRate: 31.2,
    weekTrend: -2.14,
    mentions: 182,
    mentionsChange: 6,
    citations: 47,
    citationsChange: -4,
    sentimentPct: 71,
    sentimentChange: null,
    visiblePrompts: 17,
    promptCount: 50,
  },
  highlights: [
    {
      type: 'first_citation',
      url: 'https://northwind.test/pricing',
      label: 'northwind.test/pricing',
      promptText: 'best crm for <startups>',
    },
    { type: 'prompt_gain', promptText: 'crm & invoicing', gain: 3 },
    { type: 'competitor_overtaken', competitorName: 'Contoso', brandRate: 34, competitorRate: 30 },
    { type: 'new_engine', platform: 'perplexity-web' },
    { type: 'something_new' },
  ],
  warnings: [{ type: 'competitor_surge', competitorName: 'Fabrikam', from: 10, to: 22 }],
  degradedPlatforms: [],
};
const URLS = {
  insightsUrl: 'https://app.test/dashboard/insights',
  settingsUrl: 'https://app.test/dashboard/settings?tab=notifications',
};

const textOf = (blocks) => JSON.stringify(blocks);

describe('pulseMessage', () => {
  it('leaves Positive sentiment out when staff turned the brand’s sentiment off', () => {
    const { blocks } = pulseMessage({
      brandName: 'Northwind',
      metrics: { ...METRICS, kpis: { ...METRICS.kpis, sentimentPct: null, sentimentChange: null } },
      ...URLS,
    });
    const fields = blocks[2].fields.map((f) => f.text);
    expect(fields).toHaveLength(5);
    expect(fields.join('\n')).not.toContain('Positive sentiment');
  });

  it("says the day's numbers, highlights and warnings, with its links", () => {
    const { text, blocks } = pulseMessage({ brandName: 'Northwind', metrics: METRICS, ...URLS });
    expect(text).toBe(
      'Northwind Daily Pulse: visibility score 34/100, 7-day average 31.2/100 (down from 33.3)',
    );
    expect(blocks[0]).toEqual({
      type: 'header',
      text: { type: 'plain_text', text: 'Daily Pulse · Northwind' },
    });
    expect(blocks[1].elements[0].text).toBe(
      'How Northwind showed up in AI answers over the last 24 hours. A line that covers another period names it.',
    );
    expect(blocks[2].fields.map((f) => f.text)).toEqual([
      '*Visibility score*\n34/100',
      '*7-day average*\n31.2/100 ▼ down from 33.3 the 7 days before',
      '*Mentions*\n182 ▲ +6',
      '*Citations*\n47 ▼ -4',
      '*Positive sentiment*\n71%',
      '*Prompts with a mention*\n17 of 50\n50 prompts with answers in the last 24 hours',
    ]);
    expect(blocks[3].text.text).toBe(
      [
        '*Highlights*',
        '• First citation for <https://northwind.test/pricing|northwind.test/pricing> — “best crm for &lt;startups&gt;”',
        '• “crm &amp; invoicing” gained *+3* visibility score in the last 7 days, vs the 7 days before',
        '• You overtook *Contoso* on the leaderboard in the last 7 days (visibility score 34 vs 30)',
        '• First appearance on *Perplexity*',
      ].join('\n'),
    );
    expect(blocks[4].text.text).toBe(
      '*Needs attention*\n• *Fabrikam* surged from 10 (the 7 days before) to 22 (the last 7 days), on the prompts asked in both',
    );
    expect(blocks[5].text.text).toBe(
      '<https://app.test/dashboard/insights|Open Visibility>  ·  <https://app.test/dashboard/settings?tab=notifications|Pulse settings>',
    );
    // Links, not buttons: no interactivity address answers yet.
    expect(blocks.some((b) => b.type === 'actions')).toBe(false);
  });

  it('says Weekly Pulse for 7 days, and which platforms were degraded', () => {
    const { text, blocks } = pulseMessage({
      brandName: 'Northwind',
      metrics: {
        ...METRICS,
        windowDays: 7,
        highlights: [],
        warnings: [],
        degradedPlatforms: ['chatgpt-web', 'google-aio'],
      },
      ...URLS,
    });
    expect(text).toContain('Weekly Pulse');
    expect(blocks[0].text.text).toBe('Weekly Pulse · Northwind');
    expect(textOf(blocks)).toContain('over the last 7 days');
    expect(textOf(blocks)).toContain(
      'Data collection was degraded on ChatGPT, Google AI Overviews today',
    );
    expect(textOf(blocks)).not.toContain('Highlights');
    expect(textOf(blocks)).not.toContain('Needs attention');
  });

  it('shows five items of a list and how many more, and keeps a header short', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      type: 'lost_citations',
      promptText: `prompt ${i}`,
    }));
    const { blocks } = pulseMessage({
      brandName: 'N'.repeat(200),
      metrics: { ...METRICS, highlights: [], warnings: many },
      ...URLS,
    });
    expect(blocks[0].text.text).toHaveLength(150);
    const warnings = blocks.find((b) => b.text?.text?.startsWith('*Needs attention*'));
    expect(warnings.text.text.split('\n')).toHaveLength(7);
    expect(warnings.text.text).toContain('…and 3 more');
  });

  const LOST = {
    losses: 4,
    prompts: 3,
    lastWeekLost: 0,
    regained: 0,
    rival: { name: 'Contoso', count: 2 },
    top: [
      {
        text: 'crm & <invoicing>',
        platform: 'chatgpt-web',
        kind: 'gone',
        before: 2,
        now: null,
        rival: 'Contoso',
      },
      { text: 'best crm', platform: 'gemini-web', kind: 'dropped', before: 1, now: 4, rival: null },
      {
        text: 'crm for teams',
        platform: 'perplexity-web',
        kind: 'gone',
        before: 3,
        now: null,
        rival: 'Contoso',
      },
    ],
  };

  it('lists the week’s lost spots in a weekly Pulse, after the warnings, with a link', () => {
    const { blocks } = pulseMessage({
      brandName: 'Northwind',
      metrics: { ...METRICS, windowDays: 7, lost: LOST },
      ...URLS,
    });
    const at = blocks.findIndex((b) => b.text?.text?.startsWith('*Lost this week*'));
    expect(at).toBe(blocks.findIndex((b) => b.text?.text?.startsWith('*Needs attention*')) + 1);
    expect(blocks[at].text.text.split('\n')).toEqual([
      '*Lost this week*',
      'You lost 4 spots in AI answers, on 3 prompts: named in the 7 days before and, in the last 7 days, not named or named 2 or more places lower. *Contoso* took the most: 2 spots.',
      '• “crm &amp; &lt;invoicing&gt;” on *ChatGPT*: no longer names you · *Contoso* took your place',
      '• “best crm” on *Gemini*: from #1 to #4',
      '• “crm for teams” on *Perplexity*: no longer names you · *Contoso* took your place',
      '…and 1 more',
      '<https://app.test/dashboard/insights/lost|See what you lost>',
    ]);
  });

  it('says how many of the week before’s lost spots are back, when there were any', () => {
    const { blocks } = pulseMessage({
      brandName: 'Northwind',
      metrics: {
        ...METRICS,
        windowDays: 7,
        lost: { ...LOST, rival: null, lastWeekLost: 3, regained: 1 },
      },
      ...URLS,
    });
    const lost = blocks.find((b) => b.text?.text?.startsWith('*Lost this week*'));
    expect(lost.text.text.split('\n')[1]).toBe(
      'You lost 4 spots in AI answers, on 3 prompts: named in the 7 days before and, in the last 7 days, not named or named 2 or more places lower. 1 of the 3 spots lost the week before are back.',
    );
  });

  it('leaves Lost this week out of a daily Pulse, and out when nothing was lost', () => {
    const daily = pulseMessage({ brandName: 'N', metrics: { ...METRICS, lost: LOST }, ...URLS });
    expect(textOf(daily.blocks)).not.toContain('Lost this week');
    const none = pulseMessage({
      brandName: 'N',
      metrics: { ...METRICS, windowDays: 7, lost: null },
      ...URLS,
    });
    expect(textOf(none.blocks)).not.toContain('Lost this week');
  });
});

describe('Rivals this week in Slack', () => {
  it('puts the passes in one section in a weekly pulse, out of Highlights and Needs attention', () => {
    const { blocks } = pulseMessage({
      brandName: 'Northwind',
      metrics: {
        ...METRICS,
        windowDays: 7,
        warnings: [
          ...METRICS.warnings,
          { type: 'competitor_crossed', competitorName: 'Acme', competitorRate: 58, brandRate: 56 },
        ],
        rivals: {
          passedYou: [{ id: 'c1', name: 'Acme', theirs: 58, yours: 56 }],
          youPassed: [{ id: 'c2', name: 'Contoso', theirs: 30, yours: 34 }],
          recoverActionId: null,
        },
        leaderboard: {
          rank: 2,
          of: 4,
          prevRank: 2,
          next: { id: 'c1', name: 'Acme', rank: 1, gap: 2 },
          behind: null,
        },
      },
      ...URLS,
    });
    const text = textOf(blocks);
    expect(text).toContain('*Rivals this week*');
    expect(text).toContain("You're #2 of 4 on the leaderboard, as the week before.");
    expect(text).toContain('Passed you: *Acme*, 58 vs your 56');
    expect(text).toContain('You passed: *Contoso*, your 34 vs their 30');
    expect(text).toContain('Next to pass: *Acme* (#1), 2 ahead');
    expect(text).toContain(
      'https://app.test/dashboard/competitors?competitor=c1|Recover ground lost to Acme',
    );
    expect(text).not.toContain('crossed above');
    expect(text).not.toContain('You overtook');
    expect(text).toContain('Fabrikam');
  });
});
