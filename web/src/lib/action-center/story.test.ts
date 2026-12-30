import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import type { Signal } from '@/lib/signals/map';
import { actionStory, goalDatePassed, storyFamily, type StoryFamily } from './story';
import { affectedOf } from './affected';
import { goalStart, goalTarget } from './goal';

// Days are read where the reader is; pin it so the fixtures' days hold anywhere.
process.env.TZ = 'UTC';

// The real English copy, behind the plain (key, values) shape the helpers take.
const story = createTranslator({
  locale: 'en',
  messages,
  namespace: 'actionCenter.actionsPage.drawer.story',
});
const t = (key: string, values?: Record<string, string | number>) =>
  story(key as Parameters<typeof story>[0], values);
const format = {
  day: (date: Date) => date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
  list: (items: string[]) =>
    new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(items),
};

const signal = (over: Partial<Signal> = {}): Signal =>
  ({
    id: 's1',
    category: 'citation',
    kind: 'lost_citations',
    impact: 'high',
    status: 'new',
    source: ['ai_results'],
    detectedAt: '2026-10-09T12:00:00Z',
    lastDetectedAt: '2026-10-09T12:00:00Z',
    resolvedAt: null,
    previousValue: null,
    currentValue: null,
    changeValue: null,
    payload: {},
    kpiKeys: [],
    actionId: 'a1',
    where: { platforms: [], regions: [], topics: [] },
    ...over,
  }) as Signal;

const tell = (signals: Signal[], opts: { dueDate?: string | null } = {}) =>
  actionStory(
    {
      signals,
      createdAt: '2026-10-09T12:00:00Z',
      dueDate: opts.dueDate ?? null,
    },
    t,
    format,
  );

/** Seven prompts in one topic losing their citations, as in the spec. */
const lostSeven = Array.from({ length: 7 }, (_, i) =>
  signal({
    id: `s${i}`,
    detectedAt:
      i === 0 ? '2026-10-02T12:00:00Z' : i === 6 ? '2026-10-09T12:00:00Z' : '2026-10-05T12:00:00Z',
    // Seen again every night since: not when they were lost.
    lastDetectedAt: '2026-10-15T12:00:00Z',
    payload: {
      promptId: `p${i}`,
      promptText: `Prompt ${i}`,
      lostUrls: [{ url: 'https://www.acme.example/blog/best-tools', position: 2 }],
    },
    where: {
      platforms: i % 2 ? ['chatgpt-web'] : ['gemini-web', 'google-aio'],
      regions: ['US'],
      topics: ['AI Rank Tracker'],
    },
  }),
);

describe('actionStory', () => {
  it('names the prompts, their topic, the domain, the platforms and the days', () => {
    const told = tell(lostSeven)!;

    expect(told.family).toBe('citationLoss');
    expect(told.why).toBe(
      '7 prompts in AI Rank Tracker lost their citations to acme.example on Gemini, Google AI Overviews, and ChatGPT between Oct 2 and Oct 9.',
    );
    // 70% of 7, rounded up; 30 days after the action was raised.
    expect(told.goal).toBe('Citations back on ≥5 of 7 prompts by Nov 8.');
  });

  it('dates the goal by the due date when the action has one', () => {
    expect(tell(lostSeven, { dueDate: '2026-11-20' })!.goal).toBe(
      'Citations back on ≥5 of 7 prompts by Nov 20.',
    );
  });

  it("counts a grouped signal's prompts and agrees with them", () => {
    const grouped = signal({
      category: 'visibility',
      kind: 'prompt_visibility_gap',
      payload: {
        entity: 'prompts',
        targets: [{ id: 'p1', label: 'One' }],
      },
      currentValue: 60,
    });
    const told = tell([grouped])!;
    expect(told.why).toBe('Your brand is missing from AI answers to 60 prompts on Oct 9.');
    expect(told.goal).toBe('In AI answers to ≥10 of 60 prompts by Nov 8.');
  });

  it('quotes a single prompt and agrees with it', () => {
    const told = tell([lostSeven[6]])!;
    expect(told.why).toBe(
      '“Prompt 6” in AI Rank Tracker lost its citations to acme.example on Gemini and Google AI Overviews on Oct 9.',
    );
    expect(told.goal).toBe('Citations back on “Prompt 6” in AI Rank Tracker by Nov 8.');
  });

  it('names the competitor ahead and the prompts it leads on', () => {
    const told = tell([
      signal({
        category: 'competitor',
        kind: 'competitor_leads',
        payload: {
          competitorName: 'Profound',
          positions: [
            {
              promptId: 'p1',
              promptText: 'One',
              platform: 'chatgpt-web',
              competitor: { now: 1, before: 2 },
              you: { now: 4, before: 3 },
            },
            {
              promptId: 'p2',
              promptText: 'Two',
              platform: 'chatgpt-web',
              competitor: { now: 1, before: 1 },
              you: { now: null, before: null },
            },
          ],
        },
      }),
    ])!;
    expect(told.why).toBe('Profound is ahead of you on 2 prompts on ChatGPT on Oct 9.');
    expect(told.goal).toBe('Ahead of Profound on ≥1 of 2 prompts by Nov 8.');
  });

  it("quotes the pages' AI visits before and after, and asks them back", () => {
    const told = tell(
      [
        signal({
          category: 'traffic',
          kind: 'ai_traffic_drop',
          detectedAt: '2026-10-02T12:00:00Z',
          payload: {
            entity: 'pages',
            targets: [
              { id: '/subscriptions', label: '/subscriptions', before: 40, now: 32 },
              { id: '/gifts', label: '/gifts', before: 30, now: 18 },
            ],
          },
        }),
      ],
      { dueDate: '2026-11-20' },
    )!;
    expect(told.why).toBe('AI visits to 2 pages fell from 70 to 50 on Oct 2.');
    expect(told.goal).toBe('AI visits to 2 pages back to 70 by Nov 20.');
  });

  it('names an audit finding and asks every page fixed', () => {
    const told = tell([
      signal({
        category: 'technical',
        kind: 'crawler_blocked',
        payload: {
          entity: 'pages',
          targets: [
            {
              id: 'https://acme.example/pricing',
              label: 'https://acme.example/pricing',
              issues: [{ check: 'robots_ai_bots', label: 'robots.txt blocks AI bots' }],
            },
          ],
        },
      }),
    ])!;
    // By its address: a page elsewhere keeps its site.
    expect(told.why).toBe(
      'Site Audit flagged acme.example/pricing: robots.txt blocks AI bots on Oct 9.',
    );
    expect(told.goal).toBe('Issues fixed on acme.example/pricing by Nov 8.');
  });

  it("tells AI Traffic's page findings by what visitors and bots found, not as Site Audit's (AT-013)", () => {
    const broken = tell([
      signal({
        category: 'technical',
        kind: 'broken_citation_target',
        payload: {
          entity: 'pages',
          targets: [
            { id: '/old-menu', label: '/old-menu', visits: 2, redirectTo: '/menu' },
            { id: '/gift-box', label: '/gift-box', visits: 1, redirectTo: '/gifts' },
          ],
        },
        currentValue: 2,
      }),
    ])!;
    expect(broken.family).toBe('brokenLinks');
    expect(broken.why).toBe("AI visitors landed on 2 pages on Oct 9, and they don't exist.");
    expect(broken.goal).toBe('Working redirects for both pages by Nov 8.');

    // Found by the site reads alone (#3523): no visitor landed on them.
    const read = tell([
      signal({
        category: 'technical',
        kind: 'broken_citation_target',
        payload: {
          entity: 'pages',
          targets: [
            {
              id: '/old-menu',
              label: '/old-menu',
              visits: 0,
              status: '404',
              redirectTo: '/menu',
              foundBy: 'site_read',
            },
          ],
        },
        currentValue: 1,
      }),
    ])!;
    expect(read.family).toBe('brokenLinks');
    expect(read.why).toBe('AI answers cite /old-menu, and our last read found it gone on Oct 9.');
    expect(read.goal).toBe('Working redirects for /old-menu by Nov 8.');

    const unread = tell([
      signal({
        category: 'technical',
        kind: 'cited_page_uncrawled',
        payload: {
          entity: 'pages',
          targets: [{ id: '/guides/espresso', label: '/guides/espresso' }],
        },
        currentValue: 1,
      }),
    ])!;
    expect(unread.family).toBe('uncrawledPages');
    expect(unread.why).toBe(
      'AI answers cite /guides/espresso, and no AI search bot read it in the last 30 days.',
    );
    expect(unread.goal).toBe('AI search bots reading /guides/espresso again by Nov 8.');
  });

  it('quotes a brand-wide rate when nothing narrower is affected', () => {
    const told = tell([
      signal({
        category: 'visibility',
        kind: 'sharp_drop',
        previousValue: 34,
        currentValue: 18,
        where: { platforms: ['gemini-web'], regions: [], topics: [] },
      }),
    ])!;
    expect(told.why).toBe('Your AI visibility fell from 34% to 18% on Gemini on Oct 9.');
    expect(told.goal).toBe('AI visibility back to 34% on Gemini by Nov 8.');
  });

  it('tells the story most of the signals share', () => {
    const competitor = signal({
      id: 'c1',
      category: 'competitor',
      kind: 'competitor_momentum',
      payload: { competitorName: 'Profound' },
    });
    expect(tell([competitor, ...lostSeven.slice(0, 2)])!.family).toBe('citationLoss');
  });

  it('is null for an action no signal supports', () => {
    expect(tell([])).toBeNull();
  });
});

describe('what the review found', () => {
  const leads = (over: Partial<Signal> = {}) =>
    signal({
      id: 'c1',
      category: 'competitor',
      kind: 'competitor_leads',
      payload: {
        positions: ['p8', 'p9'].map((id) => ({
          promptId: id,
          promptText: id,
          platform: 'chatgpt-web',
          competitor: { now: 1, before: 1 },
          you: { now: 3, before: 3 },
        })),
      },
      ...over,
    });

  it("counts only the lead family's prompts", () => {
    const told = tell([...lostSeven.slice(0, 3), leads()])!;
    expect(told.family).toBe('citationLoss');
    expect(told.why).toMatch(/^3 prompts in AI Rank Tracker lost their citations/);
    expect(told.goal).toBe('Citations back on all 3 prompts by Nov 8.');
  });

  it('writes an unnamed competitor in lower case mid-sentence', () => {
    expect(tell([leads()])!.why).toBe(
      'A competitor is ahead of you on 2 prompts on ChatGPT on Oct 9.',
    );
    const ahead = tell([leads({ kind: 'competitor_overtaken' })])!;
    expect(ahead.why).toBe('You moved ahead of a competitor on 2 prompts on ChatGPT on Oct 9.');
    expect(ahead.goal).toBe('Still ahead of a competitor on both prompts through Nov 8.');
  });

  it('does not put the prompts in a topic only some of them are in', () => {
    const other = signal({
      ...lostSeven[1],
      id: 'x',
      payload: { promptId: 'px', promptText: 'Elsewhere' },
      where: { platforms: ['chatgpt-web'], regions: [], topics: [] },
    });
    expect(tell([lostSeven[0], other])!.why).toMatch(/^2 prompts lost their citations/);
  });

  it('tells a topic by its rate, not by the prompts it had when found', () => {
    const told = tell([
      signal({
        category: 'visibility',
        kind: 'topic_gap',
        currentValue: 30,
        payload: { entity: 'topics', prompts: 12, targets: [{ id: 't1', label: 'Office coffee' }] },
      }),
    ])!;
    expect(told.why).toBe('Your AI visibility on prompts in Office coffee is 30%.');
    // The next step from 30%.
    expect(told.goal).toBe('AI visibility on prompts in Office coffee at 40% by Nov 8.');
  });

  it('formats every sentence, for each kind of subject', () => {
    const errors: string[] = [];
    const strict = createTranslator({
      locale: 'en',
      messages,
      namespace: 'actionCenter.actionsPage.drawer.story',
      onError: (error) => errors.push(error.message),
    });
    const copy = messages.actionCenter.actionsPage.drawer.story;
    for (const group of ['why', 'goal'] as const) {
      for (const key of Object.keys(copy[group])) {
        for (const entity of ['prompts', 'pages', 'topics', 'sources']) {
          for (const count of [1, 2]) {
            const text = strict(`${group}.${key}` as Parameters<typeof strict>[0], {
              subject: 'S',
              count,
              entity,
              domain: '',
              platforms: '',
              when: '',
              fromTo: '',
              competitor: 'C',
              named: count === 1 ? 'yes' : 'no',
              competitors: count,
              issues: '',
              scope: 'SC',
              date: 'D',
              hasFrom: 'yes',
              from: '3',
              hasVisits: count === 1 ? 'yes' : 'no',
              before: 1,
              now: 2,
              hasRate: count === 1 ? 'yes' : 'no',
              target: 40,
              points: 10,
            });
            expect(text).not.toContain(`${group}.${key}`);
          }
        }
      }
    }
    expect(errors).toEqual([]);
  });
});

describe('storyFamily', () => {
  it.each<[Signal['category'], string, StoryFamily]>([
    ['citation', 'owned_page_citation_lost', 'citationLoss'],
    ['citation', 'competitor_citation_gap', 'citationGap'],
    ['citation', 'third_party_citation_gap', 'sourceLinks'],
    ['citation', 'authority_citation_gap', 'sourcePresence'],
    ['citation', 'competitor_cited_source', 'sourcePresence'],
    ['traffic', 'page_opportunity', 'trafficGap'],
    ['citation', 'first_citation', 'citationGain'],
    ['visibility', 'lost_mentions', 'visibilityLoss'],
    ['visibility', 'topic_gap', 'visibilityGap'],
    ['visibility', 'prompt_gain', 'visibilityGain'],
    ['mention', 'uncited_mentions', 'mentionGap'],
    ['competitor', 'competitor_surge', 'competitorBehind'],
    ['competitor', 'competitor_overtaken', 'competitorAhead'],
    ['traffic', 'ai_traffic_slipping', 'trafficLoss'],
    ['traffic', 'ai_landing_underperforming', 'trafficGap'],
    ['traffic', 'ai_landing_page_winner', 'trafficGain'],
    ['traffic', 'gsc_decline', 'searchLoss'],
    ['traffic', 'gsc_low_ctr', 'searchGap'],
    ['technical', 'weak_entity', 'technicalIssue'],
  ])('reads %s/%s as %s', (category, kind, family) => {
    expect(storyFamily({ category, kind } as Signal)).toBe(family);
  });

  it('has a Why and a Goal for every family, with and without a subject', () => {
    const families: StoryFamily[] = [
      'citationLoss',
      'citationGap',
      'citationGain',
      'visibilityLoss',
      'visibilityGap',
      'visibilityGain',
      'mentionLoss',
      'mentionGap',
      'competitorBehind',
      'competitorAhead',
      'trafficLoss',
      'trafficGap',
      'trafficGain',
      'searchLoss',
      'searchGap',
      'technicalIssue',
    ];
    const copy = messages.actionCenter.actionsPage.drawer.story;
    for (const family of families) {
      for (const key of [family, `${family}All`]) {
        expect(copy.why).toHaveProperty(key);
        expect(copy.goal).toHaveProperty(key);
      }
    }
  });
});

describe('actionStory over the Affected tab’s set (UX audit AC-20, AC-23)', () => {
  it('counts and scopes the goal over the set it is given', () => {
    // The drawer's Affected set: the first five of the seven, as the tab lists them.
    const affected = affectedOf(lostSeven.slice(0, 5));
    const told = actionStory(
      {
        signals: lostSeven,
        createdAt: '2026-10-09T12:00:00Z',
        dueDate: null,
        affected,
      },
      t,
      format,
    )!;
    // Five prompts and the goal out of five; no estimated AI searches (owner, 2026-12-14).
    expect(told.why).toMatch(/^5 prompts in AI Rank Tracker lost/);
    expect(told.why).not.toContain('AI searches');
    expect(told.goal).toBe('Citations back on ≥4 of 5 prompts by Nov 8.');
  });
});

describe('a passed goal date (UX audit AC-21, decision D9)', () => {
  const now = new Date(2026, 10, 19, 15, 0);
  it('is flagged on an open action once the day has gone, never moved', () => {
    const told = tell(lostSeven)!;
    // Raised Oct 9: the goal day is Nov 8, as the sentence says, and stays so.
    expect(told.goal).toBe('Citations back on ≥5 of 7 prompts by Nov 8.');
    expect(goalDatePassed(told, 'in_progress', now)).toBe(true);
    expect(goalDatePassed(told, 'on_hold', now)).toBe(true);
  });

  it('is not flagged on its day, before it, or on a closed action', () => {
    const due = (dueDate: string) => tell(lostSeven, { dueDate })!;
    expect(goalDatePassed(due('2026-11-19'), 'new', now)).toBe(false);
    expect(goalDatePassed(due('2026-11-25'), 'new', now)).toBe(false);
    expect(goalDatePassed(due('2026-11-01'), 'completed', now)).toBe(false);
    expect(goalDatePassed(due('2026-11-01'), 'dismissed', now)).toBe(false);
    expect(goalDatePassed(null, 'new', now)).toBe(false);
  });
});

describe('the day a goal without a due date is counted from', () => {
  const raised = '2026-10-09T12:00:00Z';
  const now = new Date('2026-12-28T12:00:00Z');
  const moved = (to: string, createdAt: string) => ({
    event: 'status_changed',
    data: { to },
    createdAt,
  });
  const start = (status: string, events: ReturnType<typeof moved>[] = []) =>
    goalStart({ status, createdAt: raised }, events, now).toISOString().slice(0, 10);

  it('is today while nobody has started, so an old New action is never late', () => {
    expect(start('new')).toBe('2026-12-28');
    // Started once and set back to New: not started again.
    expect(start('new', [moved('in_progress', '2026-10-20T09:00:00Z')])).toBe('2026-12-28');
    const told = actionStory(
      { signals: lostSeven, createdAt: raised, status: 'new', dueDate: null },
      t,
      format,
    )!;
    expect(goalDatePassed(told, 'new')).toBe(false);
  });

  it('is the day work started, and stays it', () => {
    const events = [
      moved('in_progress', '2026-11-20T09:00:00Z'),
      moved('on_hold', '2026-12-01T09:00:00Z'),
      moved('in_progress', '2026-12-10T09:00:00Z'),
    ];
    expect(start('in_progress', events)).toBe('2026-11-20');
    const again = [
      ...events,
      moved('new', '2026-12-12T09:00:00Z'),
      moved('in_progress', '2026-12-15T09:00:00Z'),
    ];
    expect(start('in_progress', again)).toBe('2026-12-15');
  });

  it('is the day it was raised when its History doesn’t say', () => {
    expect(start('in_progress')).toBe('2026-10-09');
    expect(start('completed', [moved('completed', '2026-11-20T09:00:00Z')])).toBe('2026-10-09');
  });

  it('never replaces a due date', () => {
    const told = actionStory(
      { signals: lostSeven, createdAt: raised, status: 'new', dueDate: '2026-11-01' },
      t,
      format,
    )!;
    expect(told.goal).toContain('by Nov 1.');
    expect(goalDatePassed(told, 'new', now)).toBe(true);
  });
});

describe('goals that are real and reachable', () => {
  /** A site AI answers cite: `prompts` counts its own, five of them named. */
  const site = (kind: string, i: number, prompts: number) =>
    signal({
      id: `site${i}`,
      kind: kind as Signal['kind'],
      previousValue: 1,
      currentValue: 900,
      changeValue: 40,
      payload: {
        entity: 'sources',
        domain: `site${i}.example`,
        prompts,
        targets: [{ id: `site${i}.example`, label: `site${i}.example` }],
        // The same prompts on every site: one prompt's answers cite them all.
        examplePrompts: ['p1', 'p2'].map((id) => ({ id, text: id, answers: 9 })),
      },
    });
  const sites = (kind: string, count: number, prompts: number) =>
    Array.from({ length: count }, (_, i) => site(kind, i, prompts));

  it('tells widely cited sites by the sites, never by prompts summed over them', () => {
    // 12 sites of about 466 prompts each read "5,596 prompts" on a brand with 500.
    const signals = sites('authority_citation_gap', 12, 466);
    const affected = affectedOf(signals);
    expect(affected.promptTotal).toBe(0);
    expect(affected.prompts).toHaveLength(2);
    expect(affected.sourceTotal).toBe(12);

    const told = tell(signals, { dueDate: '2027-01-05' })!;
    expect(told.why).toBe('AI answers often cite 12 sites and rarely name you.');
    expect(told.goal).toBe('Named on ≥3 of 12 sites by Jan 5.');
  });

  it('asks to be named on some of the sites that never name the brand', () => {
    const told = tell([
      ...sites('third_party_presence_gap', 5, 30),
      site('competitor_cited_source', 5, 30),
      site('competitor_winning_source', 6, 30),
      site('competitor_winning_source', 7, 30),
    ])!;
    expect(told.why).toBe("AI answers cite 8 sites and don't name you.");
    expect(told.goal).toBe('Named on ≥2 of 8 sites by Nov 8.');
  });

  it('asks for links from the sites that name the brand, and names a single one', () => {
    expect(tell(sites('third_party_citation_gap', 8, 33))!.goal).toBe(
      'Links to your pages from ≥2 of 8 sites by Nov 8.',
    );
    expect(tell(sites('third_party_citation_gap', 1, 33))!.goal).toBe(
      'Links to your pages from site0.example by Nov 8.',
    );
  });

  it('counts the sites the title counts, once some are no longer open', () => {
    const signals = sites('third_party_presence_gap', 2, 30);
    const payload = { targetEntity: 'sources', targetCount: 5 };
    expect(affectedOf(signals, payload).sourceTotal).toBe(5);
    const kept = Array.from({ length: 5 }, (_, i) => ({
      type: 'sources',
      key: `site${i}.example`,
      label: null,
      removed: false,
    }));
    expect(affectedOf(signals, payload, kept).sources).toHaveLength(5);
  });

  const topic = (kind: string, name: string, previousValue: number, currentValue: number) =>
    signal({
      category: 'visibility',
      kind: kind as Signal['kind'],
      previousValue,
      currentValue,
      // Tracked when found: 41 of them were removed or paused since.
      payload: { entity: 'topics', prompts: 62, targets: [{ id: name, label: name }] },
    });

  it('wins a topic back to the rate it had, whatever its prompts are now', () => {
    const told = tell([topic('topic_drop', 'Office coffee', 40, 19)], { dueDate: '2027-01-05' })!;
    expect(told.why).toBe(
      'Your AI visibility on prompts in Office coffee fell from 40% to 19% on Oct 9.',
    );
    expect(told.goal).toBe('AI visibility on prompts in Office coffee back to 40% by Jan 5.');
    expect(told.why + told.goal).not.toContain('62');
  });

  it('gives several topics no single rate', () => {
    const drops = tell([topic('topic_drop', 'A', 40, 19), topic('topic_drop', 'B', 60, 20)])!;
    expect(drops.why).toBe('Your AI visibility on prompts in 2 topics fell on Oct 9.');
    expect(drops.goal).toBe('AI visibility on prompts in 2 topics back to where it was by Nov 8.');
    const gaps = tell([topic('topic_gap', 'A', 30, 30), topic('topic_uncovered', 'B', 0, 0)])!;
    expect(gaps.goal).toBe('AI visibility on prompts in 2 topics up 10 points by Nov 8.');
  });

  it('asks pages with no AI visits for their first ones', () => {
    const page = (path: string) =>
      signal({
        id: path,
        category: 'traffic',
        kind: 'page_opportunity',
        currentValue: 300,
        payload: {
          landingPage: path,
          referrals: [{ page: path, source: null, sessions: 0, before: 0, platforms: [] }],
        },
      });
    const told = tell([page('/pricing'), page('/gifts')])!;
    expect(told.family).toBe('trafficGap');
    expect(told.why).toBe('2 pages get no AI visits.');
    expect(told.goal).toBe('First AI visits to ≥1 of 2 pages by Nov 8.');
    expect(tell([page('/pricing')])!.goal).toBe('First AI visits to /pricing by Nov 8.');
  });

  it('never counts more unnamed prompts than the action has left', () => {
    const told = actionStory(
      {
        signals: [
          signal({
            category: 'mention',
            kind: 'uncited_mentions',
            currentValue: 60,
            payload: { promptIds: ['p1', 'p2'] },
          }),
        ],
        createdAt: '2026-10-09T12:00:00Z',
        dueDate: null,
        payload: { targetEntity: 'prompts', targetCount: 20 },
      },
      t,
      format,
    )!;
    expect(told.goal).toBe('Cited, not just named, on ≥4 of 20 prompts by Nov 8.');
  });
});

describe('goalTarget', () => {
  it.each([
    ['visibilityGap', 1, 1],
    ['visibilityGap', 12, 3],
    ['visibilityGap', 500, 10],
    ['citationLoss', 7, 5],
    ['citationLoss', 60, 42],
    ['mentionLoss', 1, 1],
    ['trafficLoss', 10, 7],
    ['visibilityGain', 7, 7],
    ['technicalIssue', 4, 4],
    ['visibilityGap', 0, 0],
  ] as [StoryFamily, number, number][])('%s of %i asks for %i', (family, count, target) => {
    expect(goalTarget(family, count)).toBe(target);
  });
});
