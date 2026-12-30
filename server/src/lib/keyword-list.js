/**
 * A brand's keywords as one list, over every list it sent (keyword_imports):
 * a new upload adds to it and never hides an older one. A keyword sent twice
 * counts once, as the newest list has it. The list is read with the prompts
 * written for each keyword, and keywords a person takes out of it leave every
 * list that has them; `keyword_uses` stays, so one sent again later is still
 * known as used.
 */

import supabaseAdmin from '../config/supabase.js';
import { KEYWORD_IMPORT_SOURCE, LEFT_OUT_GROUP, keywordKey } from './keyword-groups.js';
import { brandImports, isRunning, readAll, usedKeywords } from './keyword-import-job.js';
import { promptRepeatKey } from './topic-prompts-scale.js';

/** Keywords one page of the list shows. */
export const PAGE = 100;
/** Keywords taken out at once, at most. */
export const MAX_REMOVED = 100;
/** Group rows written at once as keywords are taken out. */
const WRITES_AT_ONCE = 10;

/** The lists' groups with their keywords, the newest list's first, best first. */
export async function readListGroups(imports) {
  if (imports.length === 0) return [];
  const rows = await readAll(
    () =>
      supabaseAdmin
        .from('keyword_import_groups')
        .select(
          'id, import_id, key, label, other, status, prompts, rounds, keywords, catalog_category_id, catalog_product_id',
        )
        .in(
          'import_id',
          imports.map((imp) => imp.id),
        )
        .order('import_id')
        .order('rank'),
    100_000,
  );
  const place = new Map(imports.map((imp, i) => [imp.id, i]));
  return rows.sort((a, b) => place.get(a.import_id) - place.get(b.import_id));
}

/**
 * The groups' keywords, each once: by promptRepeatKey, the first group's
 * (`group`) that has it. `covered`: a tracked prompt asked about it when it
 * was sent.
 */
export function mergedKeywords(groups) {
  const byKey = new Map();
  for (const group of groups) {
    for (const keyword of group.keywords ?? []) {
      const key = promptRepeatKey(keyword.text);
      const known = byKey.get(key);
      if (known) known.covered ||= keyword.covered === true;
      else byKey.set(key, { keyword, group, covered: keyword.covered === true });
    }
  }
  return byKey;
}

/** The prompts the brand has from its keyword lists: a prompt's text and its keywords' keys. */
export async function writtenPrompts(brandId) {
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
 * The brand's list: how many keywords it has (`all`) and how many of them
 * are `used`, whatever the search; and those with `q` in them and of `state`
 * ('all', 'used' or 'unused'), most searched first: `total` of them, and the
 * PAGE of `page`, each with the `prompts` written for it. `importId`: the
 * list a round for picked keywords runs on; `running`: one runs now.
 */
export async function listKeywords(brandId, { q = '', state = 'all', page = 0 } = {}) {
  const imports = await brandImports(brandId);
  const [groups, used, prompts] = await Promise.all([
    readListGroups(imports),
    usedKeywords(brandId),
    writtenPrompts(brandId),
  ]);
  const counts = new Map();
  for (const p of prompts) for (const key of p.keys) counts.set(key, (counts.get(key) ?? 0) + 1);
  const list = [...mergedKeywords(groups).values()].map(({ keyword, covered }) => {
    const key = keywordKey(keyword.text);
    return {
      text: keyword.text,
      volume: keyword.volume ?? null,
      prompts: counts.get(key) ?? 0,
      used: covered || used.has(key),
      // By a tracked prompt, so none may be written for it here.
      covered,
    };
  });
  const search = promptRepeatKey(q);
  const found = list
    .filter((k) => !search || promptRepeatKey(k.text).includes(search))
    .filter((k) => state === 'all' || k.used === (state === 'used'))
    .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));
  return {
    importId: imports.find((imp) => imp.status === 'ready')?.id ?? null,
    running: imports.some(isRunning),
    all: list.length,
    used: list.filter((k) => k.used).length,
    total: found.length,
    keywords: found.slice(page * PAGE, (page + 1) * PAGE),
  };
}

/**
 * Takes keywords out of every list of the brand that has them: its groups
 * lose them, a group left with none goes, and a list left with none ends.
 * Resolves to how many of the list's keywords went.
 */
export async function removeKeywords(brandId, texts) {
  const out = new Set(texts.map(promptRepeatKey).filter(Boolean));
  const imports = await brandImports(brandId);
  const [groups, used] = await Promise.all([readListGroups(imports), usedKeywords(brandId)]);
  const gone = new Set();
  const lost = new Map(
    imports.map((imp) => [imp.id, { keywords: 0, covered: 0, used: 0, groups: 0, written: 0 }]),
  );
  const writes = [];
  const emptied = [];
  for (const group of groups) {
    const all = group.keywords ?? [];
    const left = all.filter((k) => !out.has(promptRepeatKey(k.text)));
    if (left.length === all.length) continue;
    const counts = lost.get(group.import_id);
    for (const k of all) {
      const key = promptRepeatKey(k.text);
      if (!out.has(key)) continue;
      gone.add(key);
      counts.keywords++;
      if (k.covered === true) counts.covered++;
      else if (used.has(keywordKey(k.text))) counts.used++;
    }
    if (left.length === 0) {
      emptied.push(group.id);
      if (group.key !== LEFT_OUT_GROUP && !group.other) {
        counts.groups++;
        if (group.rounds > 0) counts.written++;
      }
      continue;
    }
    const known = left.filter((k) => typeof k.volume === 'number');
    writes.push([
      group.id,
      {
        keywords: left,
        size: left.length,
        volume: known.length ? known.reduce((sum, k) => sum + k.volume, 0) : null,
      },
    ]);
  }
  for (let i = 0; i < writes.length; i += WRITES_AT_ONCE) {
    const results = await Promise.all(
      writes
        .slice(i, i + WRITES_AT_ONCE)
        .map(([id, fields]) =>
          supabaseAdmin
            .from('keyword_import_groups')
            .update(fields)
            .eq('id', id)
            .eq('brand_id', brandId),
        ),
    );
    const failed = results.find((r) => r.error);
    if (failed) throw failed.error;
  }
  for (let i = 0; i < emptied.length; i += 100) {
    const { error } = await supabaseAdmin
      .from('keyword_import_groups')
      .delete()
      .eq('brand_id', brandId)
      .in('id', emptied.slice(i, i + 100));
    if (error) throw error;
  }
  const less = (n, by) => Math.max(0, (n ?? 0) - by);
  for (const imp of imports) {
    const counts = lost.get(imp.id);
    if (!counts.keywords) continue;
    const now = new Date().toISOString();
    const keywords = less(imp.keywords, counts.keywords);
    const { error } = await supabaseAdmin
      .from('keyword_imports')
      .update({
        keywords,
        covered: less(imp.covered, counts.covered),
        used: less(imp.used, counts.used),
        groups: less(imp.groups, counts.groups),
        groups_written: less(imp.groups_written, counts.written),
        updated_at: now,
        ...(keywords === 0 && { expires_at: now }),
      })
      .eq('id', imp.id);
    if (error) throw error;
  }
  return gone.size;
}
