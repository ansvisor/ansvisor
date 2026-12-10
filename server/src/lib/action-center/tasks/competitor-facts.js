/**
 * What a competitor action's signals say about the competitor (AC queue 3,
 * 12-10): how far ahead it is (its mentions, visibility or citations
 * against the brand's), the prompt it leads most on and where each side is
 * named there, the sources cited in the answers that name it and not the
 * brand, and what happened to its pages lately.
 *
 * Read from what the nightly pass already stored: the signal's figures, and
 * the evidence attached to a competitor signal (signals/record.js,
 * competitor-evidence.js: positions, winningSources, pageEvents). No fetch
 * and no model.
 */

import { platformLabel } from '../task-writer/evidence.js';

/** The signals about one competitor ahead of the brand. */
export const COMPETITOR_KINDS = Object.freeze(
  new Set([
    'competitor_leads',
    'competitor_momentum',
    'competitor_surge',
    'competitor_crossed',
    'competitor_overtaken',
    'competitor_citation_gap',
    'competitor_high_value_lead',
  ]),
);

/** Sources and page checks a step names. */
const LISTED_SOURCES = 3;
const LISTED_CHECKS = 3;

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);
const num = (value) =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null
    : Number(value);
const same = (a, b) => str(a).toLowerCase() === str(b).toLowerCase();

/**
 * How far ahead the competitor is, by what its signal measured: answers
 * that name each side (leads), its mentions this week and last (momentum),
 * its visibility score last week and this (surge), both scores (crossed) or
 * answers that cite each side (citations). Null without both figures.
 */
function figureOf(signal, payload) {
  const p = signal.payload ?? {};
  const previous = num(signal.previous_value);
  const current = num(signal.current_value);
  const pair = (kind, a, b, names) =>
    a === null || b === null ? null : { kind, [names[0]]: a, [names[1]]: b };
  switch (signal.kind) {
    case 'competitor_leads':
      return pair('mentions', current, previous, ['them', 'you']);
    case 'competitor_momentum':
      return pair('rose', previous, current, ['before', 'now']);
    case 'competitor_surge':
      return pair('surge', previous, current, ['before', 'now']);
    case 'competitor_crossed':
    case 'competitor_overtaken':
      return pair('crossed', num(p.competitorRate), num(p.brandRate), ['them', 'you']);
    case 'competitor_citation_gap':
      return pair(
        'cited',
        previous ?? num(p.competitorCitations) ?? num(payload.competitorCitations),
        current ?? num(payload.citationCount),
        ['them', 'you'],
      );
    default:
      return null;
  }
}

/**
 * `{ name, figure, lead, leads, sources, cited, changed }`, or null for an
 * action with no competitor signal or none it can name. `lead` is the
 * prompt it leads most on, `{ prompt, platform, them, you }` (positions: 1
 * is named first; `you` null where the brand isn't named); `leads` how many
 * prompts its evidence names it level or ahead on; `sources` the domains
 * cited most in the answers it wins, `{ domain, answers, read }`; `cited`
 * its page first cited lately, `changed` its page changed lately with the
 * Site Audit checks it gained.
 */
export function competitorFacts(payload = {}, signals = []) {
  const found = list(signals).filter((signal) => signal && COMPETITOR_KINDS.has(signal.kind));
  if (found.length === 0) return null;

  // A prompt action (C05) names the competitor leading each prompt.
  const leaders = list(payload.targets).map((target) => str(target?.competitor));
  const name =
    [
      ...list(payload.competitorNames).map(str),
      str(payload.competitorName),
      ...found.map((signal) => str(signal.payload?.competitorName)),
      ...found.flatMap((signal) =>
        list(signal.payload?.targets).map((target) => str(target?.competitor)),
      ),
      ...leaders,
    ].find(Boolean) ?? null;
  if (!name) return null;
  const signal =
    found.find((s) => same(s.payload?.competitorName, name)) ??
    found.find((s) => !str(s.payload?.competitorName)) ??
    null;
  if (!signal) {
    return { name, figure: null, lead: null, leads: 0, sources: [], cited: null, changed: null };
  }
  const p = signal.payload ?? {};

  const position = list(p.positions).find((row) => str(row?.promptText));
  const lead = position
    ? {
        prompt: str(position.promptText),
        platform: str(position.platform) ? platformLabel(str(position.platform)) : null,
        them: num(position.competitor?.now),
        you: num(position.you?.now),
      }
    : null;

  const sources = list(p.winningSources)
    .filter((source) => str(source?.domain))
    .slice(0, LISTED_SOURCES)
    .map((source) => ({
      domain: str(source.domain),
      answers: num(source.answers),
      read: num(source.answersRead),
    }));

  const events = list(p.pageEvents).filter(
    (event) => /^https?:\/\//i.test(str(event?.url)) && str(event?.at),
  );
  const firstCited = events.find((event) => event.kind === 'first_cited');
  const changed = events.find((event) => event.kind === 'changed');

  return {
    name,
    figure: figureOf(signal, payload),
    lead,
    leads: new Set(
      list(p.positions)
        .map((row) => str(row?.promptText))
        .filter(Boolean),
    ).size,
    sources,
    cited: firstCited ? { url: str(firstCited.url), day: str(firstCited.at).slice(0, 10) } : null,
    changed: changed
      ? {
          url: str(changed.url),
          day: str(changed.at).slice(0, 10),
          gained: list(changed.detail?.gained)
            .map((check) => str(check?.label) || str(check?.key) || str(check))
            .filter(Boolean)
            .slice(0, LISTED_CHECKS),
        }
      : null,
  };
}
