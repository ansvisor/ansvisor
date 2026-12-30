/**
 * The Topics tab's Map (#3476): topics, their prompts and the sites AI cites
 * for them, as three columns joined by lines. Pure: the server action shapes
 * its reads with topicMapFromParts, and the client lays the result out with
 * layoutTopicMap for the width it has.
 */

/** Topics the map shows at most, the most mentioned first. */
export const MAP_MAX_TOPICS = 20;
/** Sites a topic brings at most. */
export const MAP_SITES_PER_TOPIC = 10;
/** Sites read per topic: more than are drawn, so a site's topics are counted beyond its lines. */
export const MAP_SITES_READ = 50;
/** Sites the map shows at most, the most cited first; the brand's own is always among them. */
export const MAP_MAX_SITES = 25;
/** Prompts a picked topic shows at most. */
export const MAP_PROMPTS_PER_TOPIC = 12;

export type TopicMapSiteKind = 'you' | 'competitor' | 'other';

export interface TopicMapTopic {
  id: string;
  name: string;
  mentions: number;
  citations: number;
  /** The topic's AI Visibility Score for the period. */
  visibility: number;
  promptCount: number;
}

export interface TopicMapPrompt {
  id: string;
  text: string;
  topicId: string;
  mentions: number;
}

export interface TopicMapLink {
  topicId: string;
  domain: string;
  citations: number;
}

export interface TopicMapData {
  topics: TopicMapTopic[];
  /** All of the brand's topics, shown or not: the note says when some are left out. */
  totalTopics: number;
  /** Each shown topic's most mentioned prompts, MAP_PROMPTS_PER_TOPIC at most. */
  prompts: TopicMapPrompt[];
  /**
   * Each shown topic's most cited sites, MAP_SITES_PER_TOPIC at most, and the
   * brand's own site wherever it is cited.
   */
  links: TopicMapLink[];
  /** What each linked site is to the brand. */
  siteKinds: Record<string, TopicMapSiteKind>;
  /**
   * Each linked site's citations over the whole period, and the topics citing
   * it, drawn or not: the same figure as Overview and Citations show.
   */
  siteTotals: Record<string, { citations: number; topics: number }>;
}

const byCount =
  <T>(count: (item: T) => number, name: (item: T) => string) =>
  (a: T, b: T) =>
    count(b) - count(a) || name(a).localeCompare(name(b));

/**
 * The map's data from the reads behind it: the topics' period figures, the
 * brand's active prompts with their mentions, and each topic's top sites.
 * Keeps the MAP_MAX_TOPICS most mentioned topics and, for them, their
 * most mentioned prompts and their most cited sites. The brand's subdomains
 * count as its site, and a topic whose top sites leave it out still gets its
 * line: a topic's `citations` are the brand's own.
 */
export function topicMapFromParts(parts: {
  topics: TopicMapTopic[];
  prompts: { id: string; text: string; topicId: string | null }[];
  promptMentions: Record<string, number>;
  links: TopicMapLink[];
  /** Every cited site's citations over the period, whatever its topic. */
  totals: { domain: string; citations: number }[];
  kindOf: (domain: string) => TopicMapSiteKind;
  /** The brand's own sites. */
  ownDomains: string[];
}): TopicMapData {
  const kinds = new Map<string, TopicMapSiteKind>();
  const kindOf = (domain: string) => {
    if (!kinds.has(domain)) kinds.set(domain, parts.kindOf(domain));
    return kinds.get(domain)!;
  };
  // blog.acme.com under acme.com; the longest match when the brand has both.
  const siteOf = (domain: string) =>
    parts.ownDomains
      .filter((own) => domain === own || domain.endsWith(`.${own}`))
      .sort((a, b) => b.length - a.length)[0] ?? domain;
  const totals = new Map<string, number>();
  for (const { domain, citations } of parts.totals) {
    const site = siteOf(domain);
    totals.set(site, (totals.get(site) ?? 0) + citations);
  }
  const merged = new Map<string, TopicMapLink>();
  for (const link of parts.links) {
    if (link.citations <= 0) continue;
    const domain = siteOf(link.domain);
    const key = `${link.topicId} ${domain}`;
    const seen = merged.get(key);
    if (seen) seen.citations += link.citations;
    else merged.set(key, { ...link, domain });
  }
  // The own site cited most stands for the brand where a topic's list lacks it.
  const mainOwn = parts.ownDomains
    .filter((own) => totals.has(own))
    .sort((a, b) => totals.get(b)! - totals.get(a)!)[0];
  if (mainOwn) {
    const withOwn = new Set(
      [...merged.values()].filter((l) => kindOf(l.domain) === 'you').map((l) => l.topicId),
    );
    for (const t of parts.topics) {
      if (t.citations > 0 && !withOwn.has(t.id)) {
        merged.set(`${t.id} ${mainOwn}`, {
          topicId: t.id,
          domain: mainOwn,
          citations: t.citations,
        });
      }
    }
  }
  const topicsOf = new Map<string, number>();
  for (const { domain } of merged.values()) topicsOf.set(domain, (topicsOf.get(domain) ?? 0) + 1);

  const topics = [...parts.topics]
    .sort(
      (a, b) =>
        b.mentions - a.mentions || b.citations - a.citations || a.name.localeCompare(b.name),
    )
    .slice(0, MAP_MAX_TOPICS);
  const shown = new Set(topics.map((t) => t.id));

  const promptsByTopic = new Map<string, TopicMapPrompt[]>();
  for (const p of parts.prompts) {
    if (!p.topicId || !shown.has(p.topicId)) continue;
    const list = promptsByTopic.get(p.topicId) ?? [];
    list.push({
      id: p.id,
      text: p.text,
      topicId: p.topicId,
      mentions: parts.promptMentions[p.id] ?? 0,
    });
    promptsByTopic.set(p.topicId, list);
  }
  const prompts = topics.flatMap((t) =>
    (promptsByTopic.get(t.id) ?? [])
      .sort(
        byCount(
          (p) => p.mentions,
          (p) => p.text,
        ),
      )
      .slice(0, MAP_PROMPTS_PER_TOPIC),
  );

  const linksByTopic = new Map<string, TopicMapLink[]>();
  for (const link of merged.values()) {
    if (!shown.has(link.topicId)) continue;
    const list = linksByTopic.get(link.topicId) ?? [];
    list.push(link);
    linksByTopic.set(link.topicId, list);
  }
  const links = topics.flatMap((t) =>
    (linksByTopic.get(t.id) ?? [])
      .sort(
        byCount(
          (l) => l.citations,
          (l) => l.domain,
        ),
      )
      .filter((l, i) => i < MAP_SITES_PER_TOPIC || kindOf(l.domain) === 'you'),
  );
  const siteKinds: Record<string, TopicMapSiteKind> = {};
  const siteTotals: TopicMapData['siteTotals'] = {};
  for (const { domain, citations } of links) {
    siteKinds[domain] ??= kindOf(domain);
    siteTotals[domain] ??= {
      citations: totals.get(domain) ?? citations,
      topics: topicsOf.get(domain) ?? 1,
    };
  }

  return { topics, totalTopics: parts.topics.length, prompts, links, siteKinds, siteTotals };
}

// ─── Layout ──────────────────────────────────────────────────────────────────

/** A row's height, and the space above the first and below the last. */
export const MAP_ROW = 30;
export const MAP_PAD = 14;

export interface PlacedTopic extends TopicMapTopic {
  y: number;
  r: number;
}
export interface PlacedPrompt extends TopicMapPrompt {
  y: number;
  r: number;
}
export interface PlacedSite {
  domain: string;
  kind: TopicMapSiteKind;
  /** Over the whole period, the topics not drawn included. */
  citations: number;
  /** The topics citing it, drawn or not. */
  topicCount: number;
  /** The drawn topics joined to it. */
  topicIds: string[];
  y: number;
  r: number;
}
export interface PlacedEdge {
  from: string;
  to: string;
  /** Topic to site: its citations, which set the line's width; prompt to topic: 0. */
  weight: number;
  d: string;
}

export interface TopicMapColumns {
  /** The prompts' dots, their text ends left of them. */
  promptX: number;
  /** The topics' pills. */
  topicLeft: number;
  topicRight: number;
  /** The sites' dots, their names start right of them. */
  siteX: number;
}

export interface TopicMapLayout {
  width: number;
  height: number;
  columns: TopicMapColumns;
  topics: PlacedTopic[];
  prompts: PlacedPrompt[];
  sites: PlacedSite[];
  edges: PlacedEdge[];
  maxSiteCitations: number;
}

/** Where the columns stand in a given width (the mockup's proportions). */
export function mapColumns(width: number): TopicMapColumns {
  return {
    promptX: Math.round(width * 0.3),
    topicLeft: Math.round(width * 0.355),
    topicRight: Math.round(width * 0.62),
    siteX: Math.round(width * 0.76),
  };
}

/** A node's radius: lo for nothing, hi for the column's largest, by area. */
export function nodeRadius(value: number, max: number, lo: number, hi: number): number {
  if (max <= 0 || value <= 0) return lo;
  return lo + (hi - lo) * Math.sqrt(Math.min(1, value / max));
}

/** A horizontal S-curve from one column to the next. */
export function edgePath(x1: number, y1: number, x2: number, y2: number): string {
  const m = (x1 + x2) / 2;
  return `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}`;
}

/**
 * Places the map in `width`. Topics keep their order down the middle. Sites
 * are the shown topics' merged, MAP_MAX_SITES most cited and the brand's own, ordered by the
 * citation-weighted mean row of the topics citing them, so lines cross
 * little. On the left, each topic's most mentioned prompt beside it, or, with
 * a topic picked, that topic's prompts in a block centred on it.
 */
export function layoutTopicMap(
  data: TopicMapData,
  width: number,
  pickedTopicId: string | null = null,
): TopicMapLayout {
  const columns = mapColumns(width);
  const topicIndex = new Map(data.topics.map((t, i) => [t.id, i]));

  const siteMap = new Map<string, { citations: number; links: TopicMapLink[] }>();
  for (const link of data.links) {
    if (!topicIndex.has(link.topicId)) continue;
    const site = siteMap.get(link.domain) ?? { citations: 0, links: [] };
    site.citations += link.citations;
    site.links.push(link);
    siteMap.set(link.domain, site);
  }
  const sites = [...siteMap.entries()]
    .sort(([da, a], [db, b]) => b.citations - a.citations || da.localeCompare(db))
    .filter(([domain], i) => i < MAP_MAX_SITES || data.siteKinds[domain] === 'you')
    .map(([domain, site]) => {
      const bary =
        site.links.reduce((n, l) => n + (topicIndex.get(l.topicId) ?? 0) * l.citations, 0) /
        site.citations;
      const total = data.siteTotals[domain];
      return {
        domain,
        links: site.links,
        citations: total?.citations ?? site.citations,
        topicCount: total?.topics ?? site.links.length,
        bary,
      };
    })
    .sort(
      (a, b) => a.bary - b.bary || b.citations - a.citations || a.domain.localeCompare(b.domain),
    );

  const picked = pickedTopicId && topicIndex.has(pickedTopicId) ? pickedTopicId : null;
  const prompts = picked
    ? data.prompts.filter((p) => p.topicId === picked).slice(0, MAP_PROMPTS_PER_TOPIC)
    : data.topics.flatMap((t) => {
        const first = data.prompts.find((p) => p.topicId === t.id);
        return first ? [first] : [];
      });

  const rows = Math.max(data.topics.length, sites.length, prompts.length, 1);
  const span = (rows - 1) * MAP_ROW;
  const height = MAP_PAD * 2 + span;
  const spread = (n: number) => (i: number) => MAP_PAD + (n <= 1 ? span / 2 : (i * span) / (n - 1));
  const topicY = spread(data.topics.length);
  const siteY = spread(sites.length);
  const pickedY = picked ? topicY(topicIndex.get(picked)!) : 0;
  const promptY = picked
    ? (i: number) => {
        const block = (prompts.length - 1) * MAP_ROW;
        const top = Math.min(Math.max(pickedY - block / 2, MAP_PAD), MAP_PAD + span - block);
        return top + i * MAP_ROW;
      }
    : spread(prompts.length);

  const maxMentions = Math.max(0, ...data.topics.map((t) => t.mentions));
  const maxPromptMentions = Math.max(0, ...prompts.map((p) => p.mentions));
  const maxSiteCitations = Math.max(0, ...sites.map((s) => s.citations));

  const placedTopics = data.topics.map((t, i) => ({
    ...t,
    y: topicY(i),
    r: nodeRadius(t.mentions, maxMentions, 2.5, 6),
  }));
  const placedPrompts = prompts.map((p, i) => ({
    ...p,
    y: promptY(i),
    r: nodeRadius(p.mentions, maxPromptMentions, 3, 7),
  }));
  const placedSites: PlacedSite[] = sites.map((s, i) => ({
    domain: s.domain,
    kind: data.siteKinds[s.domain] ?? 'other',
    citations: s.citations,
    topicCount: s.topicCount,
    topicIds: s.links.map((l) => l.topicId),
    y: siteY(i),
    r: nodeRadius(s.citations, maxSiteCitations, 3.5, 9),
  }));

  const yOfTopic = new Map(placedTopics.map((t) => [t.id, t.y]));
  const edges: PlacedEdge[] = [
    ...placedPrompts.map((p) => ({
      from: p.id,
      to: p.topicId,
      weight: 0,
      d: edgePath(columns.promptX, p.y, columns.topicLeft, yOfTopic.get(p.topicId)!),
    })),
    ...placedSites.flatMap((s) =>
      siteMap.get(s.domain)!.links.map((l) => ({
        from: l.topicId,
        to: s.domain,
        weight: l.citations,
        d: edgePath(columns.topicRight, yOfTopic.get(l.topicId)!, columns.siteX, s.y),
      })),
    ),
  ];

  return {
    width,
    height,
    columns,
    topics: placedTopics,
    prompts: placedPrompts,
    sites: placedSites,
    edges,
    maxSiteCitations,
  };
}

/** What a pick brings forward: the picked node and what it is joined to. */
export function mapFocus(
  layout: TopicMapLayout,
  pick: { topicId: string } | { domain: string } | null,
): { topics: Set<string>; sites: Set<string> } | null {
  if (!pick) return null;
  if ('topicId' in pick) {
    return {
      topics: new Set([pick.topicId]),
      sites: new Set(
        layout.sites.filter((s) => s.topicIds.includes(pick.topicId)).map((s) => s.domain),
      ),
    };
  }
  const site = layout.sites.find((s) => s.domain === pick.domain);
  return { topics: new Set(site?.topicIds ?? []), sites: new Set([pick.domain]) };
}

/** Cuts text to `chars` characters, with an ellipsis when it was longer. */
export function clipLabel(text: string, chars: number): string {
  if (chars < 2) return text.slice(0, Math.max(0, chars));
  return text.length > chars ? `${text.slice(0, chars - 1).trimEnd()}…` : text;
}
