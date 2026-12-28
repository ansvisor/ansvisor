/**
 * Keywords a person picks from their list to have prompts written for, used
 * ones too: the rounds leave used keywords out (00758), and this is how one
 * is used again, for as many as 100 prompts.
 *
 * The keywords are the import's own, read by it: its groups' and the ones it
 * left out as already tracked or used (LEFT_OUT_GROUP). Each picked keyword
 * becomes a group of its own for writeRound, under its group's topic and
 * catalog item. Many prompts of one keyword are written from different angles
 * (PICK_ANGLES), a part for each, and told what the brand asks already, so
 * they don't repeat each other.
 */

import supabaseAdmin from '../config/supabase.js';
import { KEYWORD_IMPORT_SOURCE, LEFT_OUT_GROUP, keywordKey } from './keyword-groups.js';
import { assignTopics } from './keyword-topics.js';
import { promptRepeatKey } from './topic-prompts-scale.js';
import {
  brandTopics,
  groupTopics,
  matchOf,
  readAll,
  readMatches,
  usedKeywords,
} from './keyword-import-job.js';

/** Keywords one pick takes at most. */
export const MAX_PICKS = 100;
/** Prompts one keyword gets at most. */
export const MAX_PER_PICK = 100;
/** Keywords one search answers with. */
export const SHOWN = 100;

/** The import's groups with their keywords, best first. */
const readGroups = (imp) =>
  readAll(() =>
    supabaseAdmin
      .from('keyword_import_groups')
      .select(
        'id, key, label, other, status, prompts, rounds, keywords, catalog_category_id, catalog_product_id',
      )
      .eq('import_id', imp.id)
      .order('rank'),
  );

/** The prompts the brand has from its keyword lists: a prompt's text and its keywords' keys. */
async function writtenPrompts(brandId) {
  const rows = await readAll(() =>
    supabaseAdmin
      .from('prompt_suggestions')
      .select('id, suggested_text, source_data')
      .eq('brand_id', brandId)
      .eq('source', KEYWORD_IMPORT_SOURCE)
      .order('id'),
  );
  return rows.map((r) => ({
    text: r.suggested_text,
    keys: new Set((r.source_data?.keywords ?? []).map(keywordKey)),
  }));
}

/**
 * The import's keywords, most searched first, those with `q` in them and of
 * `state` ('all', 'used' or 'unused'): `total` of them, and the first SHOWN,
 * each with the `prompts` written for it and whether it is `used`.
 */
export async function listKeywords(imp, { q = '', state = 'all' } = {}) {
  const [groups, used, prompts] = await Promise.all([
    readGroups(imp),
    usedKeywords(imp.brand_id),
    writtenPrompts(imp.brand_id),
  ]);
  const counts = new Map();
  for (const p of prompts) for (const key of p.keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  const search = promptRepeatKey(q);
  const found = groups
    .flatMap((g) => (g.keywords ?? []).map((k) => ({ ...k, covered: k.covered === true })))
    .filter((k) => !search || promptRepeatKey(k.text).includes(search))
    .map((k) => {
      const key = keywordKey(k.text);
      return {
        text: k.text,
        volume: k.volume ?? null,
        prompts: counts.get(key) ?? 0,
        used: k.covered || used.has(key),
        // By a tracked prompt, so none may be written for it here.
        covered: k.covered,
      };
    })
    .filter((k) => state === 'all' || k.used === (state === 'used'))
    .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));
  return { total: found.length, keywords: found.slice(0, SHOWN) };
}

/**
 * The picked keywords as writeRound takes them: `groups`, one a keyword, and
 * `settling`, the import's groups they are from, each with its unused
 * keywords. `picks`: [{ text, prompts }]. Null when one isn't the import's.
 */
export async function pickedGroups(imp, picks) {
  const [rows, used, prompts, topics] = await Promise.all([
    readGroups(imp),
    usedKeywords(imp.brand_id),
    writtenPrompts(imp.brand_id),
    brandTopics(imp.brand_id),
  ]);
  const byText = new Map();
  for (const group of rows)
    for (const keyword of group.keywords ?? []) byText.set(keyword.text, { keyword, group });
  const found = picks.map((p) => byText.get(p.text));
  if (found.includes(undefined)) return null;

  const { byGroup, names } = await groupTopics(imp, topics);
  const leftOut = ({ group }) => group.key === LEFT_OUT_GROUP;
  // One left out has no group: its topic comes from its words, after the
  // topics the list made, which count toward the most it may make.
  const single = (keyword) => ({ label: keyword.text, keywords: [keyword], few: true });
  const made = [...names].map((name) => ({ label: name, keywords: [], topicName: name }));
  const loose = found.filter(leftOut).map(({ keyword }) => single(keyword));
  const looseTopics = loose.length ? assignTopics([...made, ...loose], topics) : [];
  const topicOf = new Map(loose.map((g, i) => [g.label, looseTopics[made.length + i]]));
  const { named } = await readMatches(
    imp,
    found.map((f) => f.group),
  );

  const groups = found.map((f, i) => {
    const { keyword, group } = f;
    const own = leftOut(f) ? topicOf.get(keyword.text) : byGroup.get(group.id);
    const key = keywordKey(keyword.text);
    return {
      id: leftOut(f) ? null : group.id,
      key: leftOut(f) ? `keyword:${keyword.text}`.slice(0, 300) : group.key,
      label: leftOut(f) || group.other ? keyword.text : group.label,
      keywords: [{ text: keyword.text, volume: keyword.volume ?? null }],
      topic_id: own?.id ?? null,
      topic_name: own?.name ?? null,
      catalog: named(matchOf(group)),
      stage: null,
      want: picks[i].prompts,
      picked: true,
      asked: prompts.filter((p) => p.keys.has(key)).map((p) => p.text),
    };
  });
  const settling = [...new Set(found.filter((f) => !leftOut(f)).map((f) => f.group))].map((g) => ({
    ...g,
    keywords: (g.keywords ?? []).filter((k) => !used.has(keywordKey(k.text))),
    // Its place among the waiting ones stays: the person picked a keyword, not the group.
    picked: true,
  }));
  return { groups, settling };
}
