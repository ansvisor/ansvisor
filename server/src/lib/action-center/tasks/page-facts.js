/**
 * What a page action's targets say about its pages (AC queue 1, 12-10): the
 * addresses it names, and what Site Audit or the nightly checks found on
 * them. That covers the AI bots robots.txt blocks, the status a cited page
 * returns and where it redirects, the canonical tag's problem, the
 * structured data types found, the content's age and its internal links.
 *
 * Read from the action's own targets, as the detectors stored them
 * (signals/library/detect.js): no fetch and no model. A technical task names
 * the pages and what is wrong on them from this, where before it named a
 * page only when there was exactly one.
 */

import { REPORTED_BOTS } from '../../audit/signals/trust.js';

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);
const unique = (values) => [...new Set(values.filter(Boolean))];
const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** A page's full address, or a path on the site. */
export const isAddress = (value) => /^https?:\/\//i.test(value) || value.startsWith('/');

/** A bot as robots.txt names it: "GPTBot" for `gptbot`. */
const BOT_NAMES = new Map(REPORTED_BOTS.map(({ key, name }) => [key, name]));
const botName = (key) => BOT_NAMES.get(str(key)) ?? str(key);

/**
 * `{ pages, total, issues, bots, firewall, types, ageDays, links, broken,
 * canonical, linkFrom }`, or null for an action that isn't about pages or
 * names none by address. `pages` are the addresses in the order the action
 * lists them, and `total` how many it counts, with those it keeps only by id.
 * `broken` and `canonical` are the first page's problem of that kind.
 *
 * With `work` (work-context.js, AC queue 1b): `issues` are the checks its
 * pages fail where its targets keep none (F01), and `linkFrom` the pages to
 * link to its first page from (F10).
 */
export function pageFacts(payload = {}, work = null) {
  if (str(payload.targetEntity) !== 'pages') return null;
  const targets = list(payload.targets).filter((target) => target && typeof target === 'object');
  const addressOf = (target) => [str(target.id), str(target.label)].find(isAddress) ?? '';
  const pages = unique(targets.map(addressOf));
  if (pages.length === 0) return null;

  const issues = [];
  const bots = [];
  const firewall = [];
  const types = [];
  let ageDays = null;
  let links = null;
  let broken = null;
  let canonical = null;
  for (const target of targets) {
    const url = addressOf(target);
    const found = list(target.issues);
    for (const issue of found) {
      issues.push(str(issue?.label) || str(issue?.check));
      const evidence = issue?.evidence ?? {};
      const blocked = list(evidence.bots).filter((bot) => bot?.robots === 'blocked');
      bots.push(
        ...(blocked.length
          ? blocked.map((bot) => str(bot.name) || botName(bot.key))
          : list(evidence.blockedBots).map(botName)),
      );
      firewall.push(...list(evidence.wafBlockedBots).map(botName));
      types.push(...list(evidence.types).map(str));
      const age = num(evidence.ageDays);
      if (age !== null) ageDays = Math.max(ageDays ?? 0, age);
      const count = num(evidence.internalLinks);
      if (count !== null) links = Math.min(links ?? count, count);
    }
    if (found.length === 0) issues.push(...list(target.checks).map(str));
    if (!broken && url && (num(target.status) !== null || str(target.redirectTo))) {
      broken = { url, status: num(target.status), redirectTo: str(target.redirectTo) || null };
    }
    if (!canonical && url && str(target.issue)) {
      canonical = {
        url,
        issue: str(target.issue),
        canonical: str(target.canonical) || null,
        to: str(target.to) || null,
      };
    }
  }

  if (issues.length === 0) issues.push(...list(work?.checks).map(str));
  return {
    pages,
    total: Math.max(pages.length, Number(payload.targetCount) || 0),
    issues: unique(issues),
    bots: unique(bots),
    firewall: unique(firewall),
    types: unique(types),
    ageDays,
    links,
    broken,
    canonical,
    linkFrom: unique(list(work?.linkFrom).map(str)),
  };
}

/** The robots.txt a page's site serves, for an absolute address; null otherwise. */
export function robotsTxtOf(url) {
  try {
    return new URL('/robots.txt', url).toString();
  } catch {
    return null;
  }
}
