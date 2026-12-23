/**
 * Grouping an imported keyword file (#3645) before any model sees it: Prompts
 * › Suggestions › Import turns an SEO team's keyword list (up to 50,000) into
 * prompts, and a model call a keyword would cost far more than the prompts
 * are worth. So the keywords are grouped here, with no model, and only the
 * top groups are written, a few prompts each (the import's job).
 *
 *   1. Keywords a tracked prompt already covers (every word of the keyword is
 *      in the prompt) are left out: the brand asks that already.
 *   2. A keyword holding every word of one of the brand's topics goes to that
 *      topic, the most specific one when several fit.
 *   3. The others are grouped by the term they share most (a run of three,
 *      two or one words, the longer first), weighted by search volume. A group past
 *      MAX_GROUP_SIZE is split by its next terms; groups under
 *      MIN_GROUP_SIZE go to one "other" group, which is never written unless
 *      asked for.
 *   4. Groups are ranked by their keywords' volume (by their count when the
 *      file has none), and each import writes the top ones, as many as the
 *      plan's cap (importCaps).
 *
 * Words are compared folded (case, Turkish letters, punctuation aside), with
 * common words left out and a light stem (tents → tent, çadırlar → çadır).
 * Pure: the route and the job read and write, this decides.
 */

import { promptRepeatKey } from './topic-prompts-scale.js';

/** Keywords a group holds at most before it is split by its next term. */
export const MAX_GROUP_SIZE = 60;
/** Times a large group is split again, at most. */
export const MAX_SPLITS = 3;
/** Keywords a group needs; fewer go to the "other" group. */
export const MIN_GROUP_SIZE = 3;
/** Keywords of a group the model is shown, the most searched first. */
export const KEYWORDS_PER_GROUP_SHOWN = 30;
/** Groups one model call writes for. */
export const GROUPS_PER_CALL = 5;
/** Prompts the model writes a group: 3 or 5, the person's pick. */
export const PROMPTS_PER_GROUP = [3, 5];
/** Rounds of writing (the first and each "Write next") a brand may start a day. */
export const ROUNDS_PER_DAY = 3;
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

/** The model a keyword import's prompts are written with: the suggestions' own. */
export const keywordImportModelId = () =>
  process.env.PROMPT_SUGGESTION_MODEL || 'google/gemini-3-flash-preview';

/**
 * A typical call: five groups' keywords, topics and tracked prompts read,
 * and 25 prompts written with the keywords each covers (thinking included).
 */
export const KEYWORD_IMPORT_CALL = { inputTokens: 5_000, outputTokens: 3_000 };

/**
 * How many prompts an import writes on the plan, in groups: the plan's
 * tracked prompts at most (Starter 50, Growth 250), 500 on a larger or
 * unlimited plan; a free trial 100, a trial without a card 25.
 */
export function importCaps(plan, promptsPerGroup = 5) {
  const max = plan?.limits?.maxPrompts;
  let prompts;
  if (plan?.noCardTrial === true) prompts = 25;
  else if (plan?.trial === true) prompts = 100;
  else if (typeof max === 'number' && max > 0) prompts = Math.min(max, 500);
  else prompts = 500;
  const groups = Math.max(1, Math.floor(prompts / promptsPerGroup));
  return { prompts, groups, calls: Math.ceil(groups / GROUPS_PER_CALL) };
}

/**
 * Whether tracked prompts cover each keyword: every word of the keyword in
 * one prompt. An index from word to prompts keeps it quick at 50,000
 * keywords and 3,000 prompts.
 */
export function coveredByTracked(trackedTexts) {
  const index = new Map();
  trackedTexts.forEach((text, i) => {
    for (const w of new Set(keywordTokens(text))) {
      if (!index.has(w)) index.set(w, new Set());
      index.get(w).add(i);
    }
  });
  return (tokens) => {
    if (tokens.length === 0) return false;
    const sets = tokens.map((w) => index.get(w));
    if (sets.some((s) => !s)) return false;
    sets.sort((a, b) => a.size - b.size);
    for (const i of sets[0]) if (sets.every((s) => s.has(i))) return true;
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
 * goes to the best-ranked term it holds. A term needs MIN_GROUP_SIZE
 * keywords; a longer term ranks above a shorter one of the same weight.
 */
function groupByTerms(items, withVolume, exclude = new Set(), split = false) {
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
    .filter(([, s]) => s.count >= MIN_GROUP_SIZE && (!split || s.count < items.length))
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
  return label.charAt(0).toLocaleUpperCase() + label.slice(1);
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
  const { byTerm, rest } = groupByTerms(items, withVolume, used, true);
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

/**
 * A keyword file's groups. `keywords`: [{ text, volume }], unique. `topics`:
 * the brand's active topics, [{ id, name }]. `trackedTexts`: the brand's
 * tracked prompts. Returns the groups ranked best first (the "other" group
 * last, `other: true`), and how many keywords tracked prompts cover.
 */
export function groupKeywords(keywords, { topics = [], trackedTexts = [] } = {}) {
  const withVolume = keywords.some((k) => typeof k.volume === 'number' && k.volume > 0);
  const covered = coveredByTracked(trackedTexts);
  const topicWords = topics
    .map((t) => ({ topic: { id: t.id, name: t.name }, words: [...new Set(keywordTokens(t.name))] }))
    .filter((t) => t.words.length > 0)
    // The most specific topic (the most words) wins a keyword two topics fit.
    .sort((a, b) => b.words.length - a.words.length || a.topic.name.localeCompare(b.topic.name));

  let coveredCount = 0;
  const byTopic = new Map();
  const loose = [];
  for (const k of keywords) {
    const tokens = keywordTokens(k.text);
    if (covered(tokens)) {
      coveredCount++;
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
  const other = [...rest];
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

  const ranked = rankGroups(groups);
  if (other.length)
    ranked.push({ ...makeGroup(OTHER_GROUP, 'Other', null, other, withVolume), other: true });
  return { groups: ranked, covered: coveredCount, withVolume };
}

/** Groups best first: by their keywords' volume, else by how many keywords; then by name. */
export function rankGroups(groups) {
  return [...groups].sort(
    (a, b) =>
      (b.volume ?? 0) - (a.volume ?? 0) || b.size - a.size || a.label.localeCompare(b.label),
  );
}

/**
 * The groups a round writes: the best ones not written yet, never the
 * "other" group unless it was picked by name, at most `max`.
 */
export function nextGroups(groups, { written = new Set(), max }) {
  return groups.filter((g) => !g.other && !written.has(g.key)).slice(0, Math.max(0, max));
}

/** Groups in the batches one model call each writes. */
export function callBatches(groups) {
  const batches = [];
  for (let i = 0; i < groups.length; i += GROUPS_PER_CALL)
    batches.push(groups.slice(i, i + GROUPS_PER_CALL));
  return batches;
}
