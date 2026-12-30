/**
 * Keywords a person picks from their list to have prompts written for, used
 * ones too: the rounds leave used keywords out (00758), and this is how one
 * is used again, for as many as 100 prompts.
 *
 * The keywords are the brand's own, over all its lists (keyword-list.js):
 * their groups' and the ones they left out as already tracked or used
 * (LEFT_OUT_GROUP). Each picked keyword becomes a group of its own for
 * writeRound, under its group's topic and catalog item. Many prompts of one keyword are written from different angles
 * (PICK_ANGLES), a part for each, and told what the brand asks already, so
 * they don't repeat each other.
 */

import { LEFT_OUT_GROUP, keywordKey } from './keyword-groups.js';
import { mergedKeywords, readListGroups, writtenPrompts } from './keyword-list.js';
import { assignTopics } from './keyword-topics.js';
import { promptRepeatKey } from './topic-prompts-scale.js';
import {
  brandImports,
  brandTopics,
  groupTopics,
  matchOf,
  readMatches,
  usedKeywords,
} from './keyword-import-job.js';

/** Keywords one pick takes at most. */
export const MAX_PICKS = 100;
/** Prompts one keyword gets at most. */
export const MAX_PER_PICK = 100;

/**
 * The picked keywords as writeRound takes them: `groups`, one a keyword, and
 * `settling`, the groups they are from, each with its unused keywords and its
 * list (`import_id`), which may be another than `imp`, the one the round runs
 * on. `picks`: [{ text, prompts }]. Null when one isn't in the brand's list.
 */
export async function pickedGroups(imp, picks) {
  const imports = await brandImports(imp.brand_id);
  const [rows, used, prompts, topics] = await Promise.all([
    readListGroups(imports),
    usedKeywords(imp.brand_id),
    writtenPrompts(imp.brand_id),
    brandTopics(imp.brand_id),
  ]);
  const list = mergedKeywords(rows);
  const found = picks.map((p) => list.get(promptRepeatKey(p.text)));
  if (found.includes(undefined)) return null;

  const byGroup = new Map();
  const names = new Set();
  for (const from of imports.filter((i) => found.some((f) => f.group.import_id === i.id))) {
    const own = await groupTopics(from, topics);
    for (const [id, topic] of own.byGroup) byGroup.set(id, topic);
    for (const name of own.names) names.add(name);
  }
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
