import { describe, expect, it } from 'vitest';
import {
  MAP_MAX_SITES,
  MAP_MAX_TOPICS,
  MAP_PAD,
  MAP_PROMPTS_PER_TOPIC,
  MAP_ROW,
  MAP_SITES_PER_TOPIC,
  clipLabel,
  edgePath,
  layoutTopicMap,
  mapFocus,
  nodeRadius,
  topicMapFromParts,
  type TopicMapData,
  type TopicMapTopic,
} from './map';

const topic = (id: string, mentions: number, citations = 0): TopicMapTopic => ({
  id,
  name: `Topic ${id}`,
  mentions,
  citations,
  visibility: 50,
  promptCount: 3,
});

describe('topicMapFromParts', () => {
  it('keeps the most mentioned topics and says how many there were', () => {
    const topics = Array.from({ length: 30 }, (_, i) => topic(`t${i}`, i));
    const data = topicMapFromParts({
      topics,
      prompts: [],
      promptMentions: {},
      links: [],
      totals: [],
      ownDomains: [],
      kindOf: () => 'other',
    });
    expect(data.topics).toHaveLength(MAP_MAX_TOPICS);
    expect(data.topics[0].id).toBe('t29');
    expect(data.totalTopics).toBe(30);
  });

  it('orders ties by citations, then by name', () => {
    const data = topicMapFromParts({
      topics: [topic('b', 5, 1), topic('a', 5, 1), topic('c', 5, 9)],
      prompts: [],
      promptMentions: {},
      links: [],
      totals: [],
      ownDomains: [],
      kindOf: () => 'other',
    });
    expect(data.topics.map((t) => t.id)).toEqual(['c', 'a', 'b']);
  });

  it("keeps each shown topic's most mentioned prompts and drops the others", () => {
    const prompts = [
      ...Array.from({ length: 15 }, (_, i) => ({ id: `p${i}`, text: `q${i}`, topicId: 'a' })),
      { id: 'x', text: 'no topic', topicId: null },
      { id: 'y', text: 'hidden topic', topicId: 'zzz' },
    ];
    const promptMentions = Object.fromEntries(prompts.map((p, i) => [p.id, i]));
    const data = topicMapFromParts({
      topics: [topic('a', 3)],
      prompts,
      promptMentions,
      links: [],
      totals: [],
      ownDomains: [],
      kindOf: () => 'other',
    });
    expect(data.prompts).toHaveLength(MAP_PROMPTS_PER_TOPIC);
    expect(data.prompts[0]).toEqual({ id: 'p14', text: 'q14', topicId: 'a', mentions: 14 });
    expect(data.prompts.every((p) => p.topicId === 'a')).toBe(true);
  });

  it("keeps each topic's most cited sites and classifies each site once", () => {
    const links = Array.from({ length: 14 }, (_, i) => ({
      topicId: 'a',
      domain: `s${i}.com`,
      citations: i + 1,
    }));
    links.push({ topicId: 'b', domain: 's13.com', citations: 3 });
    links.push({ topicId: 'a', domain: 'zero.com', citations: 0 });
    links.push({ topicId: 'gone', domain: 'gone.com', citations: 9 });
    const seen: string[] = [];
    const data = topicMapFromParts({
      topics: [topic('a', 3), topic('b', 2)],
      prompts: [],
      promptMentions: {},
      links,
      totals: [],
      ownDomains: [],
      kindOf: (d) => {
        seen.push(d);
        return d === 's13.com' ? 'you' : 'competitor';
      },
    });
    expect(data.links.filter((l) => l.topicId === 'a')).toHaveLength(MAP_SITES_PER_TOPIC);
    expect(data.links[0]).toEqual({ topicId: 'a', domain: 's13.com', citations: 14 });
    expect(data.links.some((l) => l.domain === 'zero.com' || l.domain === 'gone.com')).toBe(false);
    expect(data.siteKinds['s13.com']).toBe('you');
    expect(seen.filter((d) => d === 's13.com')).toHaveLength(1);
  });

  it("counts the brand's subdomains as its site and joins every topic citing it", () => {
    const others = Array.from({ length: 12 }, (_, i) => ({
      topicId: 'b',
      domain: `s${i}.com`,
      citations: 50 + i,
    }));
    const data = topicMapFromParts({
      // Topic b's citations are the brand's own; its top sites leave the brand out.
      topics: [topic('a', 3, 9), topic('b', 2, 4)],
      prompts: [],
      promptMentions: {},
      links: [
        { topicId: 'a', domain: 'acme.com', citations: 7 },
        { topicId: 'a', domain: 'help.acme.com', citations: 2 },
        { topicId: 'a', domain: 'notacme.com', citations: 1 },
        ...others,
      ],
      totals: [
        { domain: 'acme.com', citations: 14 },
        { domain: 'help.acme.com', citations: 3 },
        { domain: 'notacme.com', citations: 1 },
      ],
      ownDomains: ['acme.com'],
      kindOf: (d) => (d.endsWith('.acme.com') || d === 'acme.com' ? 'you' : 'other'),
    });
    expect(data.links.filter((l) => l.domain === 'acme.com')).toEqual([
      { topicId: 'a', domain: 'acme.com', citations: 9 },
      { topicId: 'b', domain: 'acme.com', citations: 4 },
    ]);
    expect(data.siteTotals['acme.com']).toEqual({ citations: 17, topics: 2 });
    expect(data.siteTotals['notacme.com']).toEqual({ citations: 1, topics: 1 });
    const site = layoutTopicMap(data, 900).sites.find((s) => s.domain === 'acme.com')!;
    expect([site.citations, site.topicCount, site.topicIds]).toEqual([17, 2, ['a', 'b']]);
  });
});

const sample = (): TopicMapData => ({
  topics: [topic('a', 10, 30), topic('b', 6, 12), topic('c', 2, 4)],
  totalTopics: 3,
  prompts: [
    { id: 'pa1', text: 'a one', topicId: 'a', mentions: 5 },
    { id: 'pa2', text: 'a two', topicId: 'a', mentions: 2 },
    { id: 'pb1', text: 'b one', topicId: 'b', mentions: 4 },
  ],
  links: [
    { topicId: 'a', domain: 'mine.com', citations: 20 },
    { topicId: 'a', domain: 'rival.com', citations: 10 },
    { topicId: 'b', domain: 'rival.com', citations: 8 },
    { topicId: 'c', domain: 'forum.com', citations: 4 },
  ],
  siteKinds: { 'mine.com': 'you', 'rival.com': 'competitor', 'forum.com': 'other' },
  siteTotals: {},
});

describe('layoutTopicMap', () => {
  it('places topics evenly down the middle and sizes the map to its rows', () => {
    const layout = layoutTopicMap(sample(), 760);
    expect(layout.height).toBe(MAP_PAD * 2 + 2 * MAP_ROW);
    expect(layout.topics.map((t) => t.y)).toEqual([
      MAP_PAD,
      MAP_PAD + MAP_ROW,
      MAP_PAD + 2 * MAP_ROW,
    ]);
    expect(layout.columns.promptX).toBeLessThan(layout.columns.topicLeft);
    expect(layout.columns.topicRight).toBeLessThan(layout.columns.siteX);
    expect(layout.columns.siteX).toBeLessThan(760);
  });

  it('merges a site cited by several topics and orders sites by their topics', () => {
    const layout = layoutTopicMap(sample(), 760);
    expect(layout.sites.map((s) => s.domain)).toEqual(['mine.com', 'rival.com', 'forum.com']);
    const rival = layout.sites.find((s) => s.domain === 'rival.com')!;
    expect(rival.citations).toBe(18);
    expect(rival.topicIds).toEqual(['a', 'b']);
    expect(rival.kind).toBe('competitor');
    expect(layout.maxSiteCitations).toBe(20);
  });

  it("shows each topic's first prompt, or a picked topic's prompts", () => {
    expect(layoutTopicMap(sample(), 760).prompts.map((p) => p.id)).toEqual(['pa1', 'pb1']);
    const picked = layoutTopicMap(sample(), 760, 'a');
    expect(picked.prompts.map((p) => p.id)).toEqual(['pa1', 'pa2']);
    // A block one row apart, kept inside the map.
    expect(picked.prompts[1].y - picked.prompts[0].y).toBe(MAP_ROW);
    expect(picked.prompts[0].y).toBeGreaterThanOrEqual(MAP_PAD);
    // An unknown pick reads as none.
    expect(layoutTopicMap(sample(), 760, 'nope').prompts).toHaveLength(2);
  });

  it('draws a line for each prompt and each topic-site citation', () => {
    const layout = layoutTopicMap(sample(), 760);
    expect(layout.edges).toHaveLength(2 + 4);
    const edge = layout.edges.find((e) => e.from === 'a' && e.to === 'mine.com')!;
    expect(edge.weight).toBe(20);
    expect(edge.d.startsWith(`M${layout.columns.topicRight},`)).toBe(true);
  });

  it('caps the sites at the most cited', () => {
    const links = Array.from({ length: 40 }, (_, i) => ({
      topicId: 'a',
      domain: `s${i}.com`,
      citations: i + 1,
    }));
    const layout = layoutTopicMap({ ...sample(), links, siteKinds: {}, siteTotals: {} }, 760);
    expect(layout.sites).toHaveLength(MAP_MAX_SITES);
    expect(layout.sites.some((s) => s.domain === 's0.com')).toBe(false);
    expect(layout.sites.every((s) => s.kind === 'other')).toBe(true);
  });

  it('lays out a brand with one topic and nothing cited', () => {
    const layout = layoutTopicMap(
      {
        topics: [topic('a', 0)],
        totalTopics: 1,
        prompts: [],
        links: [],
        siteKinds: {},
        siteTotals: {},
      },
      500,
    );
    expect(layout.height).toBe(MAP_PAD * 2);
    expect(layout.topics[0].y).toBe(MAP_PAD);
    expect(layout.sites).toEqual([]);
  });
});

describe('mapFocus', () => {
  it("brings forward a topic's sites, or a site's topics", () => {
    const layout = layoutTopicMap(sample(), 760);
    expect(mapFocus(layout, null)).toBeNull();
    const t = mapFocus(layout, { topicId: 'b' })!;
    expect([...t.topics]).toEqual(['b']);
    expect([...t.sites]).toEqual(['rival.com']);
    const s = mapFocus(layout, { domain: 'rival.com' })!;
    expect([...s.topics]).toEqual(['a', 'b']);
  });
});

describe('helpers', () => {
  it('sizes nodes by area between the bounds', () => {
    expect(nodeRadius(0, 10, 3, 9)).toBe(3);
    expect(nodeRadius(10, 10, 3, 9)).toBe(9);
    expect(nodeRadius(5, 0, 3, 9)).toBe(3);
    expect(nodeRadius(2.5, 10, 3, 9)).toBeCloseTo(6);
  });

  it('draws an S-curve between columns', () => {
    expect(edgePath(0, 10, 100, 50)).toBe('M0,10 C50,10 50,50 100,50');
  });

  it('cuts long labels with an ellipsis', () => {
    expect(clipLabel('short', 10)).toBe('short');
    expect(clipLabel('a much longer label', 8)).toBe('a much…');
  });
});
