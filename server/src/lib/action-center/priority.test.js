import { describe, expect, it } from 'vitest';
import {
  confidenceOf,
  nightsSeenOf,
  pastSuccessOf,
  priorityColumns,
  priorityLevel,
  promptBreadthOf,
  promptIdsOf,
  scorePriority,
} from './priority.js';

/**
 * The priority score (AC-006): how soon to work on an action, 0–100, from
 * impact, demand, severity, business value, independent confirmation,
 * recoverability and recency — and never from how many signals repeat.
 */

const NOW = new Date('2026-10-15T00:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const action = (over = {}) => ({
  kind: 'recover_lost_citations',
  category: 'recover',
  impact: 'high',
  payload: {},
  ...over,
});
const signal = (over = {}) => ({
  kind: 'lost_citations',
  impact: 'high',
  source: ['ai_results'],
  detected_at: daysAgo(1),
  payload: {},
  ...over,
});
const demand = (entries) =>
  new Map(entries.map(([id, volume, intent]) => [id, { volume, intent }]));

describe('priorityLevel', () => {
  it('maps a score to the spec’s levels', () => {
    expect([100, 90, 89, 75, 74, 50, 49, 0].map(priorityLevel)).toEqual([
      'critical',
      'critical',
      'high',
      'high',
      'medium',
      'medium',
      'low',
      'low',
    ]);
  });
});

describe('scorePriority', () => {
  it('scores a recent loss on high-demand commercial prompts as critical', () => {
    const { score, level, reason } = scorePriority(
      {
        action: action({ payload: { targetEntity: 'prompts', targetCount: 7 } }),
        signals: [signal({ payload: { promptId: 'p1' } })],
        prompts: demand([['p1', 25_000, 'comparison']]),
      },
      NOW,
    );
    expect(score).toBeGreaterThanOrEqual(90);
    expect(level).toBe('critical');
    expect(reason).toMatchObject({
      change: 'lost',
      subject: { entity: 'prompts', count: 7 },
      demand: 'high',
      searches: 25_000,
      commercial: true,
      heldBefore: true,
      days: 1,
    });
  });

  /** The spec's fixture: quantity is not priority. */
  it('puts one high-demand commercial loss before forty-seven low-demand findings', () => {
    const tail = Array.from({ length: 47 }, (_, i) => [`t${i}`, 5, 'what-is']);
    const many = scorePriority(
      {
        action: action({ kind: 'create_content_for_demand', category: 'growth' }),
        signals: tail.map(([id]) =>
          signal({
            kind: 'uncovered_demand',
            payload: { entity: 'prompts', targets: [{ id, volume: 5 }] },
          }),
        ),
        prompts: demand(tail),
      },
      NOW,
    );
    const one = scorePriority(
      {
        action: action(),
        signals: [signal({ payload: { promptId: 'hot' } })],
        prompts: demand([['hot', 2000, 'comparison']]),
      },
      NOW,
    );
    expect(one.score).toBeGreaterThan(many.score);
  });

  it('counts the most demanded few targets, not all of them', () => {
    const fifty = Array.from({ length: 50 }, (_, i) => [`p${i}`, 100, 'other']);
    const five = Array.from({ length: 5 }, (_, i) => [`q${i}`, 1000, 'other']);
    const score = (list) =>
      scorePriority(
        {
          action: action({
            kind: 'expand_prompt_visibility',
            category: 'growth',
            impact: 'medium',
          }),
          signals: [
            signal({
              kind: 'prompt_visibility_gap',
              payload: { entity: 'prompts', targets: list.map(([id]) => ({ id })) },
            }),
          ],
          prompts: demand(list),
        },
        NOW,
      ).reason.factors.demand;
    expect(score(five)).toBeGreaterThan(score(fifty));
  });

  /** Impact is one factor of seven, not the whole answer. */
  it('can put a medium-impact loss on high demand before a high-impact gap nobody searches', () => {
    const loss = scorePriority(
      {
        action: action({ impact: 'medium' }),
        signals: [signal({ impact: 'medium', payload: { promptId: 'hot' } })],
        prompts: demand([['hot', 5000, 'best-top']]),
      },
      NOW,
    );
    const gap = scorePriority(
      {
        action: action({ kind: 'close_competitor_gap', category: 'compete' }),
        signals: [
          signal({
            kind: 'competitor_leads',
            payload: { promptId: 'cold' },
            detected_at: daysAgo(20),
          }),
        ],
        prompts: demand([['cold', 0, 'other']]),
      },
      NOW,
    );
    expect(loss.score).toBeGreaterThan(gap.score);
  });

  it('weighs independent kinds and sources, not repeats of one signal', () => {
    const once = scorePriority({ action: action(), signals: [signal()] }, NOW);
    const repeated = scorePriority(
      { action: action(), signals: Array.from({ length: 30 }, () => signal()) },
      NOW,
    );
    const confirmed = scorePriority(
      {
        action: action(),
        signals: [signal(), signal({ kind: 'lost_mentions', source: ['gsc'] })],
      },
      NOW,
    );
    expect(repeated.score).toBe(once.score);
    expect(confirmed.reason).toMatchObject({ kinds: 2, sources: 2 });
    expect(confirmed.score).toBeGreaterThan(once.score);
  });

  it('lets old evidence fade', () => {
    const fresh = scorePriority({ action: action(), signals: [signal()] }, NOW);
    const old = scorePriority(
      { action: action(), signals: [signal({ detected_at: daysAgo(30) })] },
      NOW,
    );
    expect(old.score).toBeLessThan(fresh.score);
    expect(old.reason.days).toBe(30);
  });

  it('ranks ground the brand held and lost above ground it never had', () => {
    const lost = scorePriority(
      {
        action: action({ impact: 'medium' }),
        signals: [signal({ kind: 'topic_drop', impact: 'medium' })],
      },
      NOW,
    ).reason;
    const never = scorePriority(
      {
        action: action({ category: 'growth', impact: 'medium' }),
        signals: [signal({ kind: 'topic_uncovered', impact: 'medium' })],
      },
      NOW,
    ).reason;
    expect(lost.heldBefore).toBe(true);
    expect(lost.factors.recoverability).toBeGreaterThan(never.factors.recoverability);
    expect(lost.factors.severity).toBeGreaterThan(never.factors.severity);
  });

  it('calls ground never held a gap, whatever its impact', () => {
    const { reason } = scorePriority(
      {
        action: action({ kind: 'create_content_for_demand', category: 'growth' }),
        signals: [signal({ kind: 'uncovered_demand' }), signal({ kind: 'competitor_leads' })],
      },
      NOW,
    );
    expect(reason).toMatchObject({ change: 'gap', heldBefore: false });
    expect(reason.factors.severity).toBe(0.5);
  });

  it("does not read an owned page's citations as its visits", () => {
    const { reason } = scorePriority(
      {
        action: action({ kind: 'recover_page_citations' }),
        signals: [
          signal({
            kind: 'owned_page_citation_lost',
            payload: { entity: 'pages', targets: [{ id: '/pricing', before: 6, now: 0 }] },
          }),
        ],
      },
      NOW,
    );
    expect(reason.demand).toBeNull();
  });

  it('weighs an action whose findings all resolved as having nothing open', () => {
    const { reason } = scorePriority({ action: action(), signals: [] }, NOW);
    expect(reason.change).toBeNull();
    expect(reason.factors.severity).toBe(0.3);
  });

  it('does not call unmeasured demand low', () => {
    const { reason } = scorePriority({ action: action(), signals: [signal()] }, NOW);
    expect(reason.demand).toBeNull();
    expect(reason.searches).toBeNull();
  });

  it('reads demand from search impressions and page sessions too', () => {
    const queries = scorePriority(
      {
        action: action({ kind: 'recover_search_demand', category: 'protect' }),
        signals: [
          signal({
            kind: 'gsc_decline',
            payload: { entity: 'queries', targets: [{ id: 'coffee', impressions: 4000 }] },
          }),
        ],
      },
      NOW,
    );
    const pages = scorePriority(
      {
        action: action({ kind: 'capture_ai_traffic', category: 'growth', impact: 'medium' }),
        signals: [
          signal({
            kind: 'page_opportunity',
            current_value: 900,
            payload: { landingPage: '/pricing', valueSignal: 'revenue' },
          }),
        ],
      },
      NOW,
    );
    expect(queries.reason.demand).toBe('high');
    expect(pages.reason).toMatchObject({ demand: 'high', commercial: true, change: 'opportunity' });
  });

  it('scores an action a person sent, from its own payload', () => {
    const improve = scorePriority(
      {
        action: action({
          kind: 'prompt_improve',
          category: 'compete',
          impact: 'medium',
          created_at: daysAgo(0),
          payload: {
            promptIds: ['p1'],
            platforms: [
              { id: 'gemini-web', state: 'not_mentioned' },
              { id: 'chatgpt-web', state: 'not_cited' },
            ],
          },
        }),
        prompts: demand([['p1', 300, 'recommendation']]),
      },
      NOW,
    );
    expect(improve.reason).toMatchObject({
      change: 'gap',
      subject: { entity: 'platforms', count: 2 },
      demand: 'medium',
      commercial: true,
      days: null,
    });
    const content = scorePriority(
      {
        action: action({
          kind: 'content_opportunity',
          category: 'growth',
          impact: 'high',
          created_at: daysAgo(0),
          payload: { promptIds: ['p1'], targetEntity: 'prompts', targetCount: 4 },
        }),
        prompts: demand([['p1', 300, 'how-to']]),
      },
      NOW,
    );
    expect(content.reason.subject).toEqual({ entity: 'prompts', count: 4 });
    expect(content.score).toBeGreaterThan(0);
    // A draft sent from the Content Editor's Start (CE-015) is the same work.
    const draft = scorePriority(
      {
        action: action({
          kind: 'content_draft',
          category: 'growth',
          impact: 'medium',
          created_at: daysAgo(0),
          payload: { promptIds: ['p1'], targetEntity: 'prompts', targetCount: 3 },
        }),
        prompts: demand([['p1', 300, 'how-to']]),
      },
      NOW,
    );
    expect(draft.reason).toMatchObject({ change: 'gap', subject: { entity: 'prompts', count: 3 } });
    expect(draft.score).toBeGreaterThan(0);
  });

  it('scores pages sent from AI Traffic on their list, sessions and value (AT-006)', () => {
    const sent = (reason, payload = {}) =>
      scorePriority(
        {
          action: action({
            kind: 'traffic_pages',
            category: reason === 'cited_not_clicked' ? 'fix' : 'growth',
            impact: 'medium',
            created_at: daysAgo(0),
            payload: {
              source: 'traffic_pages',
              reason,
              targetEntity: 'pages',
              targetCount: 2,
              targets: [
                { id: '/shop/beans', sessions: 240 },
                { id: '/guides/espresso', sessions: 0 },
              ],
              ...payload,
            },
          }),
        },
        NOW,
      );
    const cited = sent('cited_not_clicked');
    expect(cited.reason).toMatchObject({
      change: 'gap',
      subject: { entity: 'pages', count: 2 },
      // The pages' sessions are its demand.
      demand: expect.any(String),
    });
    expect(cited.reason.factors.severity).toBe(0.55);
    // Answers already cite it: more certain, and closer to done, than a page AI skips.
    const skipped = sent('no_ai_traffic');
    expect(skipped.reason.factors.severity).toBe(0.45);
    expect(cited.score).toBeGreaterThan(skipped.score);
    // Pages that make money are worth more.
    expect(sent('no_ai_traffic', { valueSignal: 'revenue' }).score).toBeGreaterThan(skipped.score);
    expect(sent('no_ai_traffic', { valueSignal: 'revenue' }).reason.commercial).toBe(true);
  });

  /** A page sent from a Site Audit report (learning D2): a fix on the site, near to hand. */
  it('scores a page sent from a Site Audit report as a site fix', () => {
    const sent = (checks) =>
      scorePriority(
        {
          action: action({
            kind: 'audit_page',
            category: 'fix',
            impact: 'medium',
            payload: { checks: Array.from({ length: checks }, (_, i) => ({ key: `c${i}` })) },
          }),
          signals: [],
        },
        NOW,
      );
    expect(sent(2).reason).toMatchObject({
      change: 'issue',
      subject: { entity: 'pages', count: 1 },
    });
    expect(sent(6).score).toBeGreaterThan(sent(2).score);
  });

  /** A finding sent from Chat (CHAT-09 §E): scored on creation like every person-sent action. */
  it('scores a finding sent from Chat by its category, on what it names', () => {
    const sent = (category) =>
      scorePriority(
        {
          action: action({
            kind: 'chat_finding',
            category,
            impact: 'medium',
            created_at: daysAgo(0),
            payload: { source: 'chat', targetEntity: 'prompts', targetCount: 2 },
          }),
          signals: [],
        },
        NOW,
      );
    expect(sent('recover').reason).toMatchObject({
      change: 'slipping',
      subject: { entity: 'prompts', count: 2 },
    });
    expect(sent('fix').reason.change).toBe('issue');
    expect(sent('growth').reason.change).toBe('gap');
    // Something slipping is more urgent than a gap.
    expect(sent('recover').score).toBeGreaterThan(sent('growth').score);
  });

  it('scores a live page linking products that no longer sell as a sure, quick fix (shopping path, part 7)', () => {
    const linked = scorePriority(
      {
        action: action({
          kind: 'shopping_links',
          category: 'fix',
          impact: 'medium',
          created_at: daysAgo(0),
          payload: { source: 'shopping_check', targetEntity: 'pages', targetCount: 1 },
        }),
      },
      NOW,
    );
    expect(linked.reason).toMatchObject({
      change: 'issue',
      subject: { entity: 'pages', count: 1 },
    });
    expect(linked.reason.factors).toMatchObject({ severity: 0.6, confidence: 0.9 });
  });

  it('scores the ChatGPT Business Hub setup as room to grow on one platform', () => {
    const setup = scorePriority(
      {
        action: action({
          kind: 'business_hub_setup',
          category: 'growth',
          impact: 'medium',
          created_at: daysAgo(0),
          payload: { source: 'business_hub', targetEntity: 'platforms', targetCount: 1 },
        }),
      },
      NOW,
    );
    expect(setup.reason).toMatchObject({
      change: 'opportunity',
      subject: { entity: 'platforms', count: 1 },
    });
    expect(setup.reason.factors).toMatchObject({ confidence: 0.6, recoverability: 0.8 });
    const reminder = scorePriority(
      {
        action: action({
          kind: 'business_hub_numbers',
          category: 'growth',
          impact: 'low',
          created_at: daysAgo(0),
          payload: { source: 'business_hub', targetEntity: 'platforms', targetCount: 1 },
        }),
      },
      NOW,
    );
    expect(reminder.reason.change).toBe('opportunity');
    expect(reminder.score).toBeLessThan(setup.score);
  });

  /** A topic gap sent from Visibility (VIS-010): scored by its gap, not as resolved findings. */
  describe('a topic gap sent from Visibility', () => {
    const topicGap = (gap, over = {}) =>
      action({
        kind: 'topic_competitor_gap',
        category: 'compete',
        impact: 'high',
        created_at: daysAgo(0),
        payload: {
          source: 'topic_competitor_gap',
          topicName: 'Coffee subscriptions',
          competitorName: 'Northbound Roasters',
          gap,
          promptIds: ['p1', 'p2'],
          targetEntity: 'prompts',
          targetCount: 12,
        },
        ...over,
      });
    const scored = (gap, { prompts = demand([['p1', 300, 'how-to']]), ...over } = {}) =>
      scorePriority({ action: topicGap(gap, over), signals: [], prompts }, NOW);

    it('grows with the gap', () => {
      const scores = [5, 15, 25, 35, 45].map((gap) => scored(gap).score);
      for (let i = 1; i < scores.length; i++) expect(scores[i]).toBeGreaterThan(scores[i - 1]);
      // From a resolved finding's severity at no gap, a gap's at 20 points, a
      // slip's at 30, and no further past 40.
      expect([0, 20, 30, 40, 60].map((gap) => scored(gap).reason.factors.severity)).toEqual([
        0.3, 0.5, 0.6, 0.7, 0.7,
      ]);
      // With the impact its send gives it (20+ points high, 10+ medium), the more so.
      expect(scored(23.4).score).toBeGreaterThan(scored(12, { impact: 'medium' }).score);
      expect(scored(12, { impact: 'medium' }).score).toBeGreaterThan(
        scored(6, { impact: 'low' }).score,
      );
    });

    it('names the gap, the rival and its prompts in "Why this priority?"', () => {
      const { reason } = scored(23.4);
      expect(reason).toMatchObject({
        change: 'gap',
        subject: { entity: 'prompts', count: 12 },
        competitorGap: { points: 23.4, competitor: 'Northbound Roasters' },
        days: null,
        kinds: 0,
      });
      expect(reason.factors).toMatchObject({ confidence: 0.6, recoverability: 0.6 });
      // Without a gap or a rival to name, a plain gap on its prompts.
      for (const payload of [{ gap: 0 }, { gap: null }, { competitorName: ' ' }]) {
        const plain = scorePriority(
          { action: topicGap(23.4, { payload: { ...topicGap(23.4).payload, ...payload } }) },
          NOW,
        );
        expect(plain.reason.change).toBe('gap');
        expect(plain.reason).not.toHaveProperty('competitorGap');
      }
    });

    it("weighs its prompts' demand and commercial intent, as other kinds do", () => {
      const quiet = scored(23.4, { prompts: demand([['p1', 20, 'what-is']]) });
      const searched = scored(23.4, { prompts: demand([['p1', 5000, 'what-is']]) });
      const buying = scored(23.4, { prompts: demand([['p1', 20, 'comparison']]) });
      expect(searched.score).toBeGreaterThan(quiet.score);
      expect(searched.reason).toMatchObject({ demand: 'high', searches: 5000 });
      expect(buying.score).toBeGreaterThan(quiet.score);
      expect(buying.reason.commercial).toBe(true);
      expect(quiet.reason.commercial).toBe(false);
    });
  });

  /** Scores as they were before topic gaps had a case of their own: nothing else moved. */
  it('leaves every other kind as it was', () => {
    const prompts = demand([
      ['p1', 300, 'recommendation'],
      ['p2', 1200, 'how-to'],
    ]);
    const sent = (kind, category, payload, impact = 'medium') =>
      action({ kind, category, impact, created_at: daysAgo(1), payload });
    const cases = [
      [
        sent('prompt_improve', 'compete', {
          promptIds: ['p1'],
          platforms: [
            { id: 'gemini-web', state: 'not_mentioned' },
            { id: 'chatgpt-web', state: 'not_cited' },
          ],
        }),
        69,
        'gap',
      ],
      [
        sent(
          'content_opportunity',
          'growth',
          { promptIds: ['p1', 'p2'], targetEntity: 'prompts', targetCount: 4 },
          'high',
        ),
        72,
        'gap',
      ],
      [
        sent('content_draft', 'growth', {
          promptIds: ['p2'],
          targetEntity: 'prompts',
          targetCount: 3,
        }),
        63,
        'gap',
      ],
      [
        sent('shopping_product', 'compete', {
          promptIds: ['p1'],
          targetEntity: 'prompts',
          targetCount: 2,
        }),
        63,
        'gap',
      ],
      [sent('shopping_links', 'fix', { targetEntity: 'pages', targetCount: 1 }), 62, 'issue'],
      [sent('bot_errors', 'fix', { botType: 'user', targetCount: 1 }), 64, 'issue'],
      [
        sent('business_hub_setup', 'growth', { targetEntity: 'platforms', targetCount: 1 }),
        53,
        'opportunity',
      ],
      [
        sent('traffic_pages', 'fix', {
          source: 'traffic_pages',
          reason: 'cited_not_clicked',
          targetEntity: 'pages',
          targetCount: 2,
          targets: [{ id: '/a', sessions: 240 }],
        }),
        60,
        'gap',
      ],
      [
        sent('chat_finding', 'recover', {
          source: 'chat',
          targetEntity: 'prompts',
          targetCount: 2,
          promptIds: ['p2'],
        }),
        66,
        'slipping',
      ],
      [sent('audit_page', 'fix', { checks: [{ key: 'a' }, { key: 'b' }] }), 57, 'issue'],
      // A kind with no case of its own still reads as having nothing open.
      [
        sent('topic_opportunity', 'growth', {
          promptIds: ['p1'],
          targetEntity: 'prompts',
          targetCount: 5,
        }),
        56,
        null,
      ],
      [sent('recover_lost_citations', 'recover', {}, 'high'), 59, null],
    ];
    for (const [sentAction, score, change] of cases) {
      const { score: now, reason } = scorePriority(
        { action: sentAction, signals: [], prompts },
        NOW,
      );
      expect({ kind: sentAction.kind, score: now, change: reason.change }).toEqual({
        kind: sentAction.kind,
        score,
        change,
      });
      expect(reason).not.toHaveProperty('competitorGap');
    }
    const backed = scorePriority(
      {
        action: action({ payload: { targetEntity: 'prompts', targetCount: 7 } }),
        signals: [signal({ payload: { promptId: 'p1' } })],
        prompts,
      },
      NOW,
    );
    // 83 before its 7 prompts counted toward confidence (+0.1, one point).
    expect(backed.score).toBe(84);
    expect(backed.reason.change).toBe('lost');
    expect(backed.reason).not.toHaveProperty('competitorGap');
  });

  it('stays within 0–100 and returns whole numbers', () => {
    for (const impact of ['high', 'medium', 'low', 'unknown']) {
      const { score } = scorePriority({ action: action({ impact }), signals: [] }, NOW);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });
});

describe('scorePriority with a measured demand level (PROMPT-014)', () => {
  const gap = (prompts) =>
    scorePriority(
      {
        action: action({
          kind: 'close_visibility_gap',
          category: 'growth',
          impact: 'medium',
          payload: { targetEntity: 'prompts', targetCount: 2 },
        }),
        signals: [signal({ kind: 'prompt_visibility_gap', payload: { promptIds: ['p1', 'p2'] } })],
        prompts,
      },
      NOW,
    );
  const withLevels = (p1, p2) =>
    new Map([
      ['p1', { volume: 40, intent: 'informational', level: p1 }],
      ['p2', { volume: 10, intent: 'informational', level: p2 }],
    ]);

  it('raises the score with High, a little with Medium, and leaves it with Low', () => {
    const none = gap(withLevels(null, null));
    const high = gap(withLevels('low', 'high'));
    const medium = gap(withLevels('medium', null));
    const low = gap(withLevels('low', 'low'));

    expect(high.score).toBeGreaterThan(medium.score);
    expect(medium.score).toBeGreaterThan(none.score);
    expect(low.score).toBe(none.score);
    // The demand factor is at least the level's.
    expect(high.reason.factors.demand).toBe(0.85);
    expect(medium.reason.factors.demand).toBe(0.55);
    expect(low.reason.factors.demand).toBe(none.reason.factors.demand);
  });

  it('says the highest level in "Why this priority?", and calls the demand high', () => {
    expect(gap(withLevels('low', 'high')).reason).toMatchObject({
      realDemand: 'high',
      demand: 'high',
    });
    // Low raises nothing, so it's no reason for the score.
    expect(gap(withLevels('low', 'low')).reason.realDemand).toBeNull();
    expect(gap(withLevels(null, null)).reason.realDemand).toBeNull();
  });

  it('never lowers a demand the volumes already put higher', () => {
    const busy = new Map([['p1', { volume: 25_000, intent: 'comparison', level: 'medium' }]]);
    const { reason } = gap(busy);
    expect(reason.factors.demand).toBe(1);
  });

  it('counts a level for a prompt with no volume analysis', () => {
    const { reason } = gap(new Map([['p2', { volume: null, intent: null, level: 'high' }]]));
    expect(reason).toMatchObject({ realDemand: 'high', demand: 'high', searches: null });
  });
});

/**
 * Past success (learning B4): a kind that has improved results at this
 * brand before sits a little higher, one that rarely has a little lower;
 * a couple of results barely move it, and none move nothing.
 */
describe('past success', () => {
  it('reads no history as the prior, moving nothing', () => {
    expect(pastSuccessOf(undefined)).toEqual({ rate: 0.5, points: 0, improved: 0, results: 0 });
  });

  it('pulls a few results toward the prior, and many less so', () => {
    expect(pastSuccessOf({ improved: 3, results: 3 }).points).toBeCloseTo(3.75);
    expect(pastSuccessOf({ improved: 0, results: 3 }).points).toBeCloseTo(-3.75);
    expect(pastSuccessOf({ improved: 10, results: 10 }).points).toBeCloseTo(6.67, 1);
    expect(pastSuccessOf({ improved: 1, results: 1 }).points).toBeLessThan(2);
  });

  it("moves the score by its kind's track here, and says so", () => {
    const signals = [signal()];
    const none = scorePriority({ action: action(), signals }, NOW);
    const worked = scorePriority(
      {
        action: action(),
        signals,
        track: new Map([['recover_lost_citations', { improved: 3, results: 3 }]]),
      },
      NOW,
    );
    const rarely = scorePriority(
      {
        action: action(),
        signals,
        track: new Map([['recover_lost_citations', { improved: 0, results: 3 }]]),
      },
      NOW,
    );

    expect(none.reason.pastSuccess).toBeNull();
    // No result behind it: no rate, rather than the prior read as one.
    expect(none.reason.factors).not.toHaveProperty('pastSuccess');
    expect(worked.reason.factors.pastSuccess).toBe(0.69);
    expect(worked.score).toBeGreaterThan(none.score);
    expect(rarely.score).toBeLessThan(none.score);
    expect(worked.reason.pastSuccess).toEqual({ improved: 3, results: 3, points: 3.75 });
  });

  it("reads its play's track first, once the play has a result here (AC plan P-4)", () => {
    const signals = [signal()];
    const played = action({ payload: { play: { id: 'comparison' } } });
    const track = new Map([
      ['recover_lost_citations', { improved: 0, results: 3 }],
      ['play:comparison', { improved: 3, results: 3 }],
    ]);
    const byPlay = scorePriority({ action: played, signals, track }, NOW);
    expect(byPlay.reason.pastSuccess).toEqual({
      improved: 3,
      results: 3,
      points: 3.75,
      play: 'comparison',
    });

    // No result for the play yet: the kind's.
    track.set('play:comparison', { improved: 0, results: 0 });
    const byKind = scorePriority({ action: played, signals, track }, NOW);
    expect(byKind.reason.pastSuccess).toEqual({ improved: 0, results: 3, points: -3.75 });
  });

  it("reads only its own kind's track", () => {
    const signals = [signal()];
    const other = scorePriority(
      {
        action: action(),
        signals,
        track: new Map([['fix_low_scores', { improved: 0, results: 9 }]]),
      },
      NOW,
    );
    expect(other.score).toBe(scorePriority({ action: action(), signals }, NOW).score);
    expect(other.reason.pastSuccess).toBeNull();
  });

  it('adds to the measured demand level rather than replacing it', () => {
    const gap = (prompts, track) =>
      scorePriority(
        {
          action: action({
            kind: 'close_visibility_gap',
            category: 'growth',
            impact: 'medium',
            payload: { targetEntity: 'prompts', targetCount: 1 },
          }),
          signals: [signal({ kind: 'prompt_visibility_gap', payload: { promptIds: ['p1'] } })],
          prompts,
          track,
        },
        NOW,
      );
    const level = (l) => new Map([['p1', { volume: 40, intent: 'informational', level: l }]]);
    const track = new Map([['close_visibility_gap', { improved: 3, results: 3 }]]);

    const neither = gap(level(null), new Map());
    const demand = gap(level('high'), new Map());
    const both = gap(level('high'), track);

    expect(demand.score).toBeGreaterThan(neither.score);
    expect(both.score).toBeGreaterThan(demand.score);
    expect(both.reason).toMatchObject({
      realDemand: 'high',
      pastSuccess: { improved: 3, results: 3, points: 3.75 },
    });
    expect(both.reason.factors.demand).toBe(0.85);
  });
});

describe('promptIdsOf', () => {
  it('finds the prompts payloads name, once each', () => {
    expect(
      promptIdsOf([
        { promptId: 'a' },
        { promptIds: ['a', 'b'] },
        { entity: 'prompts', targets: [{ id: 'c' }] },
        { targetEntity: 'prompts', targets: [{ id: 'd' }] },
        { entity: 'pages', targets: [{ id: '/pricing' }] },
        null,
      ]),
    ).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('priorityColumns', () => {
  it('names the columns the score is stored in', () => {
    expect(
      priorityColumns({ score: 94, level: 'critical', reason: { change: 'lost' } }, NOW),
    ).toEqual({
      priority_score: 94,
      priority_level: 'critical',
      priority_reason: { change: 'lost' },
      priority_updated_at: NOW.toISOString(),
    });
  });
});

describe('confidence: persistence and breadth', () => {
  // A signal first seen `first` days ago and seen again `last` days ago.
  const seen = (first, last = 0, over = {}) =>
    signal({ detected_at: daysAgo(first), last_detected_at: daysAgo(last), ...over });
  const prompts = (n) => ({
    entity: 'prompts',
    targets: Array.from({ length: n }, (_, i) => ({ id: `p${i}` })),
  });

  it('counts the nights a finding was seen, the longest of its signals', () => {
    expect(nightsSeenOf([seen(0)])).toBe(1);
    expect(nightsSeenOf([seen(2)])).toBe(3);
    expect(nightsSeenOf([seen(6), seen(1)])).toBe(7);
    // A night's run a few minutes later than the first still counts whole.
    const late = new Date(NOW.getTime() + 20 * 60_000).toISOString();
    expect(nightsSeenOf([seen(6, 0, { last_detected_at: late })])).toBe(7);
  });

  it('adds 0.1 from 3 nights and 0.2 from 7, nothing on 1', () => {
    expect(confidenceOf([seen(0)])).toMatchObject({ value: 0.3, nights: 1 });
    expect(confidenceOf([seen(1)]).value).toBe(0.3);
    expect(confidenceOf([seen(2)])).toMatchObject({ nights: 3 });
    expect(confidenceOf([seen(2)]).value).toBeCloseTo(0.4);
    expect(confidenceOf([seen(5)]).value).toBeCloseTo(0.4);
    expect(confidenceOf([seen(6)])).toMatchObject({ nights: 7 });
    expect(confidenceOf([seen(6)]).value).toBeCloseTo(0.5);
  });

  it('adds 0.1 at 5 prompts, not at 4', () => {
    expect(confidenceOf([signal({ payload: prompts(4) })])).toMatchObject({
      value: 0.3,
      breadth: 4,
    });
    const five = confidenceOf([signal({ payload: prompts(5) })]);
    expect(five.breadth).toBe(5);
    expect(five.value).toBeCloseTo(0.4);
  });

  it("counts prompts across signals and the action's own count, once each", () => {
    expect(
      promptBreadthOf([
        { promptId: 'a' },
        { promptIds: ['a', 'b'] },
        { entity: 'prompts', targets: [{ id: 'b' }, { id: 'c' }], targetIds: ['b', 'c', 'd'] },
        // Pages aren't prompts.
        { entity: 'pages', targets: [{ id: '/x' }] },
      ]),
    ).toBe(4);
    // The action counts the whole group past the ids its payload lists.
    expect(promptBreadthOf([{ promptId: 'a' }, { targetEntity: 'prompts', targetCount: 12 }])).toBe(
      12,
    );
    expect(promptBreadthOf([{ entity: 'pages', targets: [{ id: '/x' }] }])).toBeNull();
  });

  it('reaches Confirmed from one kind and one source seen for a week on 12 prompts', () => {
    const { reason } = scorePriority(
      {
        action: action({ payload: { targetEntity: 'prompts', targetCount: 12 } }),
        signals: [seen(8, 0, { payload: { promptId: 'p1' } })],
      },
      NOW,
    );
    expect(reason).toMatchObject({ kinds: 1, sources: 1, nights: 9, breadth: 12 });
    expect(reason.factors.confidence).toBe(0.6);
  });

  it('keeps the kinds and sources terms beside them, up to 1', () => {
    const { reason } = scorePriority(
      {
        action: action(),
        signals: [
          seen(10, 0, { payload: prompts(6) }),
          seen(1, 0, { kind: 'lost_mentions', source: ['gsc', 'ga4'] }),
        ],
      },
      NOW,
    );
    expect(reason).toMatchObject({ kinds: 2, sources: 3, nights: 11, breadth: 6 });
    expect(reason.factors.confidence).toBe(1);
  });

  it('reads a signal without last_detected_at as before: no nights, no bonus', () => {
    const { reason } = scorePriority({ action: action(), signals: [signal()] }, NOW);
    expect(reason).toMatchObject({ nights: null, breadth: null });
    expect(reason.factors.confidence).toBe(0.3);
  });

  it('leaves an action a person sent with its own confidence, and no nights or breadth', () => {
    const { reason } = scorePriority(
      {
        action: {
          kind: 'content_opportunity',
          category: 'growth',
          impact: 'medium',
          payload: { targetEntity: 'prompts', targetCount: 20 },
        },
        signals: [],
      },
      NOW,
    );
    expect(reason).toMatchObject({ kinds: 0, sources: 0, nights: null, breadth: null });
    expect(reason.factors.confidence).toBe(0.6);
  });
});
