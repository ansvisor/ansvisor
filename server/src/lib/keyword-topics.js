/**
 * The topic each keyword group's prompts go under (#3645, 00731), decided as
 * the list is grouped, with no model, so the person sees the topics before
 * anything is written and can change them. The writing calls are told each
 * group's topic and name none themselves.
 *
 * A topic is the broader subject and a group is what is written together, so
 * several groups may share one. A group the grouping matched to a brand's
 * topic keeps it. The others, best first: the brand's topic or the list's new
 * one whose words they mostly hold, else a new one of their own while there
 * is room, else the closest one that is really alike. A list makes at most
 * MAX_NEW_TOPICS, all its rounds together; only a group like none of them
 * keeps its own name past that, since a wrong topic is worse than one more.
 *
 * Words are the fallback: a model picks the topics (keyword-topic-picks.js).
 *
 * Pure: the job reads and stores.
 */

import { MIN_GROUP_SIZE, keywordLabel, keywordTokens } from './keyword-groups.js';
import { promptRepeatKey } from './topic-prompts-scale.js';

/** New topics one list may make, all its rounds together. */
export const MAX_NEW_TOPICS = 10;
/** Small groups (a short list's single keywords) that make room for one new topic. */
const SMALL_PER_TOPIC = 3;
/** The share of a topic's words, the rarer ones counting more, a group needs to fit it. */
const FIT = 0.5;
/** How alike a group and a topic must be for the group to join it past the limit. */
const CLOSE = 0.3;
/** A topic name's length, at most. */
export const TOPIC_NAME_MAX = 60;

/**
 * The name a group would give a topic of its own: a split group's, the
 * whole's; one of a few keywords together, or the "other" group, its first
 * keyword's.
 */
export function ownTopicName(group) {
  const label = group.other
    ? keywordLabel(group.keywords[0])
    : group.label.split(' · ')[0].split(', ')[0];
  return label.slice(0, TOPIC_NAME_MAX).trim();
}

/** Each word's share of a group's keywords. */
function wordShares(keywords) {
  const shares = new Map();
  for (const k of keywords) {
    for (const w of new Set(keywordTokens(k.text)))
      shares.set(w, (shares.get(w) ?? 0) + 1 / keywords.length);
  }
  return shares;
}

/** How alike a topic's words so far and a group's are, 0 to 1; `size` is the group's, `weigh` what a word tells. */
function likeness(topic, shares, size, weigh) {
  let dot = 0;
  for (const [w, x] of shares) dot += x * (topic.shares.get(w) ?? 0) * weigh(w);
  return dot === 0 ? 0 : dot / (Math.sqrt(topic.squares) * size);
}

/**
 * Each group's topic, in the groups' order: { id, name } of a brand's topic,
 * or { id: null, name } of a new one. `groups`: ranked best first, each
 * { label, keywords, topic?, topicName?, few?, other? }; a `topic` or a
 * `topicName` already decided is kept, and such names count toward the limit.
 * `topics`: the brand's active topics, [{ id, name }].
 */
export function assignTopics(groups, topics) {
  // Groups split from one large group share a topic: one subject.
  const subjects = new Map();
  for (const g of groups) {
    if (g.topic || g.topicName) continue;
    const name = ownTopicName(g);
    const key = promptRepeatKey(name) || name;
    const subject = subjects.get(key) ?? { name, keywords: [], few: g.few, other: g.other };
    subject.keywords.push(...g.keywords);
    subjects.set(key, subject);
  }
  for (const s of subjects.values()) s.shares = wordShares(s.keywords);

  const wordsOf = (name) => [...new Set(keywordTokens(name))];
  // A word many topics hold ("shoes" at a shoe shop) says little about which fits.
  const heldBy = new Map();
  for (const t of topics) for (const w of wordsOf(t.name)) heldBy.set(w, (heldBy.get(w) ?? 0) + 1);

  // So does one many of the groups to place hold ("for sale" on a classifieds site).
  const inGroups = new Map();
  for (const g of groups.filter((g) => !g.topic))
    for (const [w, share] of wordShares(g.keywords))
      if (share >= FIT) inGroups.set(w, (inGroups.get(w) ?? 0) + 1);

  const weigh = (w) => 1 / Math.max(1, heldBy.get(w) ?? 1, inGroups.get(w) ?? 1);

  const makeTopic = (id, name) => ({
    id,
    name,
    words: wordsOf(name),
    shares: new Map(),
    squares: 0,
    groups: 0,
  });
  const known = topics.map((t) => makeTopic(t.id, t.name));
  const byKey = new Map(known.map((t) => [promptRepeatKey(t.name), t]));
  const byId = new Map(known.map((t) => [t.id, t]));
  const fresh = [];
  const addFresh = (name) => {
    const key = promptRepeatKey(name);
    if (byKey.has(key)) return byKey.get(key);
    const topic = makeTopic(null, name);
    byKey.set(key, topic);
    fresh.push(topic);
    return topic;
  };
  const join = (topic, shares) => {
    for (const [w, x] of shares) {
      const was = topic.shares.get(w) ?? 0;
      topic.shares.set(w, was + x);
      topic.squares += (was + x) ** 2 - was ** 2;
    }
    topic.groups++;
    return topic;
  };

  const kept = groups.map((g) => {
    if (g.topic) {
      const topic = byId.get(g.topic.id) ?? makeTopic(g.topic.id, g.topic.name);
      return join(topic, wordShares(g.keywords));
    }
    return g.topicName ? join(addFresh(g.topicName), wordShares(g.keywords)) : null;
  });

  // A topic a real group: its keywords share it. A short list's single
  // keywords have to share, and the "other" group makes none.
  const all = [...subjects.values()].filter((s) => !s.other);
  const small = all.filter((s) => s.few || s.keywords.length < MIN_GROUP_SIZE).length;
  const limit = Math.min(
    MAX_NEW_TOPICS,
    fresh.length + all.length - small + Math.ceil(small / SMALL_PER_TOPIC),
  );

  const fit = (topic, shares) => {
    let held = 0;
    let all = 0;
    for (const w of topic.words) {
      const weight = weigh(w);
      all += weight;
      // One most of its keywords leave out is not what the group is about.
      const share = shares.get(w) ?? 0;
      if (share >= FIT) held += weight * Math.min(1, share);
    }
    return all ? held / all : 0;
  };
  const best = (candidates, score) => {
    let top = null;
    for (const topic of candidates) {
      const s = score(topic);
      if (!top || s > top.s || (s === top.s && topic.groups < top.topic.groups)) top = { topic, s };
    }
    return top;
  };

  for (const s of subjects.values()) {
    const near = best([...known, ...fresh], (t) => fit(t, s.shares));
    if (near && near.s >= FIT) s.topic = near.topic;
    else if (fresh.length < limit || !near) s.topic = addFresh(s.name);
    else {
      // The new ones first: when nothing is close, a brand's own topic stays clean.
      const size = Math.sqrt([...s.shares.values()].reduce((sum, x) => sum + x * x, 0));
      const close = (t) => fit(t, s.shares) + likeness(t, s.shares, size, weigh);
      const closest = best([...fresh, ...known], close);
      s.topic = s.other || closest.s >= CLOSE ? closest.topic : addFresh(s.name);
    }
    join(s.topic, s.shares);
  }

  return groups.map((g, i) => {
    const name = ownTopicName(g);
    const topic = kept[i] ?? subjects.get(promptRepeatKey(name) || name).topic;
    return { id: topic.id, name: topic.name };
  });
}
