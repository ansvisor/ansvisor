/**
 * Grouping a person's keyword list (#3645) before any model sees it: Prompts
 * › Suggestions turns an SEO team's own keywords (up to 50,000) into
 * prompts, and a model call a keyword would cost far more than the prompts
 * are worth. So the keywords are grouped here, with no model, and only the
 * top groups are written, a few prompts each (the import's job).
 *
 *   1. Keywords a tracked prompt already covers (every word of the keyword is
 *      in the prompt) are left out: the brand asks that already. So are the
 *      ones an earlier round wrote prompts for (keyword_uses, 00758).
 *   2. A keyword holding every word of one of the brand's topics goes to that
 *      topic, the most specific one when several fit.
 *   3. The others are grouped by the term they share most (a run of three,
 *      two or one words, the longer first), weighted by search volume. A group past
 *      MAX_GROUP_SIZE is split by its next terms; groups under
 *      MIN_GROUP_SIZE go to one "other" group, which is never written unless
 *      asked for. A short list's go to small groups instead, so each of its
 *      keywords is written for (smallGroups).
 *   4. Groups are ranked by their keywords' volume (by their count when the
 *      file has none), and each import writes the top ones, as many as the
 *      plan's cap (importCaps).
 *
 * Words are compared folded (case, Turkish letters, punctuation aside), with
 * common words left out and a light stem (tents → tent, çadırlar → çadır).
 * Pure: the route and the job read and write, this decides.
 */

import { FUNNEL_STAGES } from './suggestion-funnel-stage.js';
import { promptRepeatKey } from './topic-prompts-scale.js';

/** Keywords a group holds at most before it is split by its next term. */
export const MAX_GROUP_SIZE = 60;
/** Times a large group is split again, at most. */
export const MAX_SPLITS = 3;
/** Keywords a group needs; fewer go to the "other" group. */
export const MIN_GROUP_SIZE = 3;
/**
 * A list of this many keywords or fewer is short: someone typed it, and every
 * keyword on it matters.
 */
export const SHORT_LIST = 100;
/** Keywords of a group the model is shown, the most searched first. */
export const KEYWORDS_PER_GROUP_SHOWN = 30;
/** Groups one model call writes for. */
export const GROUPS_PER_CALL = 5;
/** Prompts one model call writes, at most. */
export const PROMPTS_PER_CALL = 25;
/** Groups one call writes for when each gets only a prompt or two. */
const SMALL_GROUPS_PER_CALL = 10;
/** Prompts written from one part of a group; a group that wants more is written in parts. */
const PROMPTS_PER_PART = 15;
/** Groups a round offers, at most. */
export const MAX_OFFERED_GROUPS = 200;
/** Prompts a round may write for each keyword, when the person asks for some of every one. */
export const PROMPTS_PER_KEYWORD = [1, 2, 3];
/** The lengths a round's prompts may have: all of them together, or one. */
export const PROMPT_LENGTHS = ['mix', 'short', 'medium', 'detailed'];
/** Prompts the model writes a group: 3 or 5, the person's pick. */
export const PROMPTS_PER_GROUP = [3, 5];
/** Rounds of writing (the first and each "Write next") a brand may start a day; the plan's AI budget holds what they cost. */
export const ROUNDS_PER_DAY = 10;
/**
 * Lists a brand may send to be grouped a day. Grouping uses no AI and counts
 * toward no round, so it has its own limit; a list that wasn't written
 * leaves when the next one is grouped (keyword-import-job.js).
 */
export const IMPORTS_PER_DAY = 10;
/** A keyword import's suggestions' source (prompt_suggestions.source, 00666). */
export const KEYWORD_IMPORT_SOURCE = 'keyword_import';
/**
 * Whether a suggestion is a keyword import's, still within its import's 30
 * days: a refresh keeps it (prompt-suggestion-refresh.js), as it keeps
 * ChatGPT Business Hub's, and the list shows it apart from the batch.
 */
export function isLiveKeywordImportRow(row, now = Date.now()) {
  return row?.source === KEYWORD_IMPORT_SOURCE && new Date(row.expires_at).getTime() > now;
}

/** The "other" group's key. */
export const OTHER_GROUP = 'other';
/**
 * The key of the row that holds the keywords a list left out, as a tracked
 * prompt covers them (`covered`) or prompts were written for them before. No
 * round offers it; a person may pick from it (keyword-picks.js).
 */
export const LEFT_OUT_GROUP = 'left_out';

/**
 * The angles many prompts of one picked keyword are written from, each with
 * the funnel stage it fits.
 */
export const PICK_ANGLES = [
  { stage: 'learn', angle: 'the first things someone new to the subject asks' },
  { stage: 'compare', angle: 'which types, models or options there are, and how they differ' },
  {
    stage: 'choose',
    angle: 'what the person is looking for, asked for outright, with the details that matter',
  },
  { stage: 'compare', angle: 'what it costs: prices, budgets, running costs, ways to pay' },
  { stage: 'choose', angle: 'one place at a time: a city, a district, a region' },
  { stage: 'choose', angle: 'one kind of person or use at a time: a family, a first-time buyer' },
  { stage: 'learn', angle: 'how to do it safely: checks, papers, mistakes and scams to avoid' },
];
/** Prompts of one keyword before a second angle is taken. */
const PROMPTS_PER_ANGLE = 5;
/** Prompts of a picked keyword already asked that a part is told of. */
const ASKED_SHOWN = 60;

/**
 * Words that say nothing about the subject: never a group's term, never
 * needed for a keyword to count as covered. English and Turkish, the
 * languages most brands track in; others keep every word, which only makes
 * their groups narrower.
 */
const STOPWORDS = new Set(
  [
    // English
    'a an and are as at be best buy by can cheap cheapest do does for from good how i in is it',
    'me my near of on online or price prices review reviews should the to top vs what where',
    'which who why will with without you your near me',
    // Turkish (folded, as promptRepeatKey folds them)
    've veya ile icin bir bu su o da de mi mu ne nasil nedir neden hangi en iyi ucuz fiyat',
    'fiyati fiyatlari yorum yorumlar satin al alma online gibi kadar daha cok var mi',
  ]
    .join(' ')
    .split(' '),
);

/** A word's light stem: a plural, or a Turkish plural (with its possessive), off. */
export function stem(word) {
  if (/^\d+$/.test(word) || word.length <= 3) return word;
  if (word.length > 6 && /(lari|leri)$/.test(word)) return word.slice(0, -4);
  if (word.length > 5 && /(lar|ler)$/.test(word)) return word.slice(0, -3);
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(ches|shes|sses|xes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us')) return word.slice(0, -1);
  return word;
}

/** A text's words as they are compared: folded, common words out, stemmed. */
export function keywordTokens(text) {
  return promptRepeatKey(text)
    .split(' ')
    .filter((w) => w && !STOPWORDS.has(w))
    .map(stem);
}

/**
 * A keyword as its words alone, without order, endings and common words:
 * "used cars", "used car" and "car used" are one. What a brand's used
 * keywords are kept by (keyword_uses, 00758).
 */
export function keywordKey(text) {
  const words = [...new Set(keywordTokens(text))].sort().join(' ');
  return (words || promptRepeatKey(text)).slice(0, 300);
}

/** The model a keyword import's prompts are written with: the suggestions' own. */
export const keywordImportModelId = () =>
  process.env.PROMPT_SUGGESTION_MODEL || 'google/gemini-3-flash-preview';

/**
 * A typical call: five groups' keywords, topics and tracked prompts read,
 * and 25 prompts written with the keywords each covers (thinking included).
 */
export const KEYWORD_IMPORT_CALL = { inputTokens: 5_000, outputTokens: 3_000 };

/**
 * How many prompts an import writes a round on the plan, in groups (owner,
 * 2026-12-28), as Find New Prompts' suggestionCountMax: 50 in a trial or on
 * a plan that tracks up to 50 prompts, 250 on one that tracks 1,000 or more
 * or has no limit, else 100.
 */
export function importCaps(plan, promptsPerGroup = 5) {
  const max = plan?.limits?.maxPrompts;
  const trial = plan?.noCardTrial === true || plan?.trial === true;
  let prompts = 100;
  if (trial || (max > 0 && max <= 50)) prompts = 50;
  else if (!(max > 0) || max >= 1000) prompts = 250;
  const groups = Math.max(1, Math.floor(prompts / promptsPerGroup));
  return { prompts, groups, calls: Math.ceil(groups / GROUPS_PER_CALL) };
}

/**
 * How much of a prompt a keyword's words must be for the prompt to cover it.
 * A long prompt about one case ("a clean automatic car for sale in Izmir
 * under 900,000 for a student") holds the words of "car for sale" too, and
 * the most searched keywords, the short ones, were left out as covered with
 * no prompt asking them (28 Dec 2026).
 */
const MIN_COVERED_SHARE = 1 / 3;

/**
 * Whether tracked prompts cover each keyword: every word of the keyword in
 * one prompt, which isn't about something much narrower (MIN_COVERED_SHARE). An index from word to prompts keeps it quick at 50,000
 * keywords and 3,000 prompts.
 */
export function coveredByTracked(trackedTexts) {
  const index = new Map();
  const sizes = [];
  trackedTexts.forEach((text, i) => {
    const words = new Set(keywordTokens(text));
    sizes[i] = words.size;
    for (const w of words) {
      if (!index.has(w)) index.set(w, new Set());
      index.get(w).add(i);
    }
  });
  return (tokens) => {
    if (tokens.length === 0) return false;
    const own = new Set(tokens).size;
    const sets = tokens.map((w) => index.get(w));
    if (sets.some((s) => !s)) return false;
    sets.sort((a, b) => a.size - b.size);
    for (const i of sets[0])
      if (own >= sizes[i] * MIN_COVERED_SHARE && sets.every((s) => s.has(i))) return true;
    return false;
  };
}

/** A keyword's weight in a group: its volume, else 1, so a file without volumes counts keywords. */
const weightOf = (k, withVolume) => (withVolume ? Math.max(0, k.volume ?? 0) : 1);

/** The terms of a keyword's words: each three- and two-word run, and each word. */
function termsOf(tokens) {
  const terms = new Set(tokens);
  for (let i = 0; i + 1 < tokens.length; i++) {
    terms.add(`${tokens[i]} ${tokens[i + 1]}`);
    if (i + 2 < tokens.length) terms.add(`${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`);
  }
  return terms;
}

/** A term's weight bonus: a longer term names a group better. */
const termBonus = (term) => [1, 1.5, 2][term.split(' ').length - 1] ?? 2;

/**
 * Keywords grouped by the terms they share, best term first: each keyword
 * goes to the best-ranked term it holds. A term needs `min`
 * keywords; a longer term ranks above a shorter one of the same weight.
 */
function groupByTerms(
  items,
  withVolume,
  exclude = new Set(),
  { split = false, min = MIN_GROUP_SIZE } = {},
) {
  const stats = new Map();
  for (const item of items) {
    for (const term of item.terms) {
      if (exclude.has(term)) continue;
      const s = stats.get(term) ?? { count: 0, weight: 0 };
      s.count++;
      s.weight += weightOf(item, withVolume);
      stats.set(term, s);
    }
  }
  const ranked = [...stats.entries()]
    // Splitting a group, a term every keyword holds tells none apart.
    .filter(([, s]) => s.count >= min && (!split || s.count < items.length))
    .map(([term, s]) => ({ term, score: (s.weight + s.count) * termBonus(term) }))
    .sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));
  const rank = new Map(ranked.map((r, i) => [r.term, i]));

  const byTerm = new Map();
  const rest = [];
  for (const item of items) {
    let best = null;
    for (const term of item.terms) {
      const r = rank.get(term);
      if (r !== undefined && (best === null || r < rank.get(best))) best = term;
    }
    if (best === null) rest.push(item);
    else {
      if (!byTerm.has(best)) byTerm.set(best, []);
      byTerm.get(best).push(item);
    }
  }
  return { byTerm, rest };
}

/**
 * The AI assistants people search about, as they write their own names. Those
 * of two words only together: "ai" alone is a word in some languages.
 */
const AI_NAMES = [
  'ChatGPT',
  'OpenAI',
  'Claude',
  'Gemini',
  'Perplexity',
  'Copilot',
  'Grok',
  'DeepSeek',
  'Mistral',
  'GPT',
  'Google AI',
  'Meta AI',
  'AI Overviews',
  'AI Overview',
  'AI Mode',
].map((name) => ({
  name,
  // "chat gpt" and "deep seek" are how many type them.
  pattern: new RegExp(
    `(^|[^\\p{L}\\p{N}])${name.replace('ChatGPT', 'chat ?gpt').replace('DeepSeek', 'deep ?seek').replace('OpenAI', 'open ?ai')}(?![\\p{L}\\p{N}])`,
    'giu',
  ),
}));

/** A name with the AI assistants in it spelled their way: "Chatgpt ads" → "ChatGPT ads". */
export function withAiNames(label) {
  return AI_NAMES.reduce((text, { name, pattern }) => text.replace(pattern, `$1${name}`), label);
}

/** A term as a group's name: its words as the keywords most often spell them. */
function termLabel(term, items) {
  const words = term.split(' ');
  const spelled = words.map((w) => {
    const seen = new Map();
    for (const item of items) {
      for (const raw of item.text.split(/\s+/)) {
        if (stem(promptRepeatKey(raw)) === w)
          seen.set(raw.toLowerCase(), (seen.get(raw.toLowerCase()) ?? 0) + 1);
      }
    }
    return [...seen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? w;
  });
  const label = spelled.join(' ');
  return withAiNames(label.charAt(0).toLocaleUpperCase() + label.slice(1));
}

/** A group as it is kept: its keywords most searched first, and their totals. */
function makeGroup(key, label, topic, items, withVolume) {
  const keywords = [...items]
    .sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0) || a.text.localeCompare(b.text))
    .map(({ text, volume }) => ({ text, volume }));
  const volume = withVolume
    ? keywords.reduce((sum, k) => sum + Math.max(0, k.volume ?? 0), 0)
    : null;
  return { key, label, topic, keywords, volume, size: keywords.length };
}

/**
 * A group past MAX_GROUP_SIZE, split by the next terms its keywords share,
 * and each part past it again, MAX_SPLITS deep at most. Keywords no such
 * term takes stay in the group itself.
 */
function splitLarge(key, label, topic, items, withVolume, used, depth = 0, base = label) {
  if (items.length <= MAX_GROUP_SIZE || depth >= MAX_SPLITS) {
    return [makeGroup(key, label, topic, items, withVolume)];
  }
  const { byTerm, rest } = groupByTerms(items, withVolume, used, { split: true });
  const groups = [];
  const left = [...rest];
  for (const [term, members] of byTerm) {
    if (members.length < MIN_GROUP_SIZE) left.push(...members);
    else {
      groups.push(
        ...splitLarge(
          `${key}|${term}`,
          `${base} · ${termLabel(term, members)}`,
          topic,
          members,
          withVolume,
          new Set([...used, term]),
          depth + 1,
          base,
        ),
      );
    }
  }
  if (left.length) groups.push(makeGroup(key, label, topic, left, withVolume));
  return groups;
}

/** A keyword as a short name: its first words, the common ones out. */
export function keywordLabel(item) {
  const tokens = keywordTokens(item.text);
  const label = tokens.length ? termLabel(tokens.slice(0, 3).join(' '), [item]) : item.text;
  return withAiNames(label.charAt(0).toLocaleUpperCase() + label.slice(1));
}

/**
 * The keywords no group took, in small groups of their own: two sharing a
 * term together, the others one a group, or a few together when `room` (the
 * groups a round still has) is short, never more than get a prompt each.
 * Those past the room stay left, unless `all`.
 */
function smallGroups(items, withVolume, { room, promptsPerGroup, all }) {
  const { byTerm, rest } = groupByTerms(items, withVolume, new Set(), { min: 2 });
  const single = [...rest];
  const groups = [];
  for (const [term, members] of byTerm) {
    if (members.length < 2) single.push(...members);
    else
      groups.push(
        ...splitLarge(
          `few:${term}`,
          termLabel(term, members),
          null,
          members,
          withVolume,
          new Set([term]),
        ).map((g) => ({ ...g, few: true })),
      );
  }
  single.sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
  const left = Math.max(1, room - groups.length);
  const size = Math.min(promptsPerGroup, Math.max(1, Math.ceil(single.length / left)));
  const taken = all ? single.length : Math.min(single.length, left * size);
  for (let i = 0; i < taken; i += size) {
    const part = single.slice(i, Math.min(i + size, taken));
    const label = part.map(keywordLabel).join(', ');
    groups.push({
      ...makeGroup(`few:#${i}`, label.slice(0, 200), null, part, withVolume),
      few: true,
    });
  }
  return { groups, rest: single.slice(taken) };
}

/**
 * A keyword file's groups. `keywords`: [{ text, volume }], unique. `topics`:
 * the brand's active topics, [{ id, name }]. `trackedTexts`: the brand's
 * tracked prompts. `maxGroups` and `promptsPerGroup`: what a round writes at
 * most, for a list with keywords no group takes. Returns the groups ranked best first (the "other" group
 * last, `other: true`), how many keywords tracked prompts cover and how many
 * are used, and those keywords (`leftOut`).
 */
export function groupKeywords(
  keywords,
  {
    topics = [],
    trackedTexts = [],
    usedKeys = new Set(),
    maxGroups = 50,
    promptsPerGroup = 5,
  } = {},
) {
  const withVolume = keywords.some((k) => typeof k.volume === 'number' && k.volume > 0);
  const covered = coveredByTracked(trackedTexts);
  const topicWords = topics
    .map((t) => ({ topic: { id: t.id, name: t.name }, words: [...new Set(keywordTokens(t.name))] }))
    .filter((t) => t.words.length > 0)
    // The most specific topic (the most words) wins a keyword two topics fit.
    .sort((a, b) => b.words.length - a.words.length || a.topic.name.localeCompare(b.topic.name));

  let coveredCount = 0;
  let usedCount = 0;
  const leftOut = [];
  const byTopic = new Map();
  const loose = [];
  for (const k of keywords) {
    const tokens = keywordTokens(k.text);
    if (covered(tokens)) {
      coveredCount++;
      leftOut.push({ text: k.text, volume: k.volume ?? null, covered: true });
      continue;
    }
    if (usedKeys.size > 0 && usedKeys.has(keywordKey(k.text))) {
      usedCount++;
      leftOut.push({ text: k.text, volume: k.volume ?? null });
      continue;
    }
    const item = { ...k, tokens, terms: termsOf(tokens) };
    const own = new Set(tokens);
    const fit = topicWords.find((t) => t.words.every((w) => own.has(w)));
    if (fit) {
      if (!byTopic.has(fit.topic.id)) byTopic.set(fit.topic.id, { fit, items: [] });
      byTopic.get(fit.topic.id).items.push(item);
    } else loose.push(item);
  }

  const groups = [];
  for (const { fit, items } of byTopic.values()) {
    groups.push(
      ...splitLarge(
        `topic:${fit.topic.id}`,
        fit.topic.name,
        fit.topic,
        items,
        withVolume,
        new Set(fit.words),
      ),
    );
  }

  const { byTerm, rest } = groupByTerms(loose, withVolume);
  let other = [...rest];
  for (const [term, members] of byTerm) {
    if (members.length < MIN_GROUP_SIZE) other.push(...members);
    else
      groups.push(
        ...splitLarge(
          `term:${term}`,
          termLabel(term, members),
          null,
          members,
          withVolume,
          new Set([term]),
        ),
      );
  }

  const short = keywords.length - coveredCount - usedCount <= SHORT_LIST;
  if (other.length && (short || groups.length === 0)) {
    const few = smallGroups(other, withVolume, {
      room: maxGroups - groups.length,
      promptsPerGroup,
      all: short,
    });
    groups.push(...few.groups);
    other = few.rest;
  }

  const ranked = rankGroups(groups);
  if (other.length)
    ranked.push({ ...makeGroup(OTHER_GROUP, 'Other', null, other, withVolume), other: true });
  return { groups: ranked, covered: coveredCount, used: usedCount, leftOut, withVolume };
}

/** Groups best first: by their keywords' volume, else by how many keywords; then by name. */
export function rankGroups(groups) {
  return [...groups].sort(
    (a, b) =>
      (b.volume ?? 0) - (a.volume ?? 0) || b.size - a.size || a.label.localeCompare(b.label),
  );
}

/**
 * Whether a waiting group starts ticked in the step before writing: one
 * passed over in an earlier round doesn't, and the "other" group only when
 * the list made no group besides it (`realGroups` 0), as a short list does.
 */
export function startsTicked(group, realGroups) {
  return !group.skipped && (!group.other || realGroups === 0);
}

/** Groups in the batches one model call each writes. */
export function callBatches(groups) {
  const batches = [];
  for (let i = 0; i < groups.length; i += GROUPS_PER_CALL)
    batches.push(groups.slice(i, i + GROUPS_PER_CALL));
  return batches;
}

/**
 * A round's groups as the parts its calls write: each the keywords it is
 * written from and the prompts it wants. `perKeyword`: that many for every
 * keyword, the most searched first, as many keywords as `want` pays for;
 * keywords that say the same are written for once.
 */
export function roundParts(groups, { perKeyword = null, stages = FUNNEL_STAGES } = {}) {
  const parts = [];
  for (const group of groups) {
    if (group.picked) {
      parts.push(...pickedParts(group, stages));
      continue;
    }
    if (perKeyword) {
      const seen = new Set();
      const each = group.keywords.filter((k) => {
        const key = keywordKey(k.text);
        return !seen.has(key) && seen.add(key);
      });
      const kept = each.slice(0, Math.floor(group.want / perKeyword));
      const size = Math.floor(PROMPTS_PER_PART / perKeyword);
      for (let i = 0; i < kept.length; i += size) {
        const keywords = kept.slice(i, i + size);
        parts.push({ ...group, keywords, want: keywords.length * perKeyword });
      }
      continue;
    }
    // A part each PROMPTS_PER_PART, the keywords dealt out among them.
    const count = Math.ceil(group.want / PROMPTS_PER_PART);
    for (let i = 0; i < count; i++) {
      const want = Math.floor(group.want / count) + (i < group.want % count ? 1 : 0);
      const keywords = group.keywords.filter((_, at) => at % count === i);
      parts.push({ ...group, keywords: keywords.length ? keywords : group.keywords, want });
    }
  }
  return parts;
}

/** A picked keyword's parts: one, or for many prompts one an angle among `stages`, in turn. */
function pickedParts(group, stages) {
  const angles = PICK_ANGLES.filter((a) => stages.includes(a.stage));
  const count = Math.max(
    Math.min(angles.length, Math.ceil(group.want / PROMPTS_PER_ANGLE)),
    Math.ceil(group.want / PROMPTS_PER_PART),
  );
  return Array.from({ length: count }, (_, i) => ({
    ...group,
    asked: (group.asked ?? []).slice(-ASKED_SHOWN),
    want: Math.floor(group.want / count) + (i < group.want % count ? 1 : 0),
    ...(count > 1 && angles[i % angles.length]),
  }));
}

/**
 * A round's parts cut to `most` prompts, the first ones first: what is left of
 * the month's allowance (prompt-writing.js) can be less than was asked. Of
 * the part it ends in, the rest is written; `perKeyword`, only whole keywords.
 */
export function withinMost(parts, most, perKeyword = null) {
  const kept = [];
  let left = most;
  for (const part of parts) {
    if (left <= 0) break;
    if (part.want <= left) {
      kept.push(part);
      left -= part.want;
      continue;
    }
    const each = perKeyword && !part.picked ? Math.floor(left / perKeyword) : null;
    if (each === null) kept.push({ ...part, want: left });
    else if (each > 0)
      kept.push({ ...part, keywords: part.keywords.slice(0, each), want: each * perKeyword });
    break;
  }
  return kept;
}

/** The parts in the calls that write them: PROMPTS_PER_CALL prompts and SMALL_GROUPS_PER_CALL parts at most. */
export function partBatches(parts) {
  const batches = [];
  let batch = [];
  let prompts = 0;
  for (const part of parts) {
    if (
      batch.length > 0 &&
      (prompts + part.want > PROMPTS_PER_CALL || batch.length >= SMALL_GROUPS_PER_CALL)
    ) {
      batches.push(batch);
      batch = [];
      prompts = 0;
    }
    batch.push(part);
    prompts += part.want;
  }
  if (batch.length) batches.push(batch);
  return batches;
}
