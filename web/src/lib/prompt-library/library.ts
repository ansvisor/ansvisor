/**
 * The open prompt library (#3532): prompt sets by industry, kept as YAML in
 * the repo's /prompts/library/<industry>.yml and added from Add prompt ›
 * From the library. The web app can't read that folder, so the files are
 * copied into ./library.json: after adding or changing one, run
 * `yarn test -u src/lib/prompt-library` in web/ and commit the file
 * (library.test.ts fails while it is out of date, and checks every file
 * against /prompts/library/schema.json).
 *
 * A prompt's text may hold {brand} and {category}: they are filled from the
 * brand before anything is added, and the filled prompts go in through
 * importPrompts, so the plan's limit and the add-prompt checks hold as they
 * do for Bulk import.
 */

import type { FunnelStage } from '@/lib/funnel-stages';
import { MAX_PROMPT_LENGTH, promptKey } from '@/lib/prompt-import';
import type { ImportPromptRow } from '@/lib/prompt-writes';

/** A file's stage codes, as the issue and the YAML name them. */
export const LIBRARY_STAGES = ['TOFU', 'MOFU', 'BOFU'] as const;
export type LibraryStage = (typeof LIBRARY_STAGES)[number];

/** Each code as the app's stage (lib/funnel-stages.ts), kept on the added prompt. */
export const LIBRARY_STAGE_TO_FUNNEL: Record<LibraryStage, FunnelStage> = {
  TOFU: 'learn',
  MOFU: 'compare',
  BOFU: 'choose',
};

/** The placeholders a text may hold. */
export const LIBRARY_PLACEHOLDERS = ['brand', 'category'] as const;
export type LibraryPlaceholder = (typeof LIBRARY_PLACEHOLDERS)[number];

/** A category a person may type: a few words, never a paragraph. */
export const MAX_CATEGORY_LENGTH = 60;

/** One /prompts/library file, as its YAML reads (schema.json). */
export interface LibraryFile {
  industry: string;
  language: string;
  category_example?: string;
  prompts: { text: string; stage: LibraryStage; topic?: string }[];
}

export interface LibraryPrompt {
  /** With its placeholders, as written in the file. */
  text: string;
  stage: FunnelStage;
  topic: string | null;
}

export interface LibrarySet {
  /** The file's name without .yml. */
  id: string;
  industry: string;
  language: string;
  categoryExample: string | null;
  prompts: LibraryPrompt[];
}

export interface PromptLibrary {
  sets: LibrarySet[];
}

const PLACEHOLDER = /\{([^{}]*)\}/g;

/** Every {name} a text holds, once each, in the order they appear. */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))];
}

/** The {names} of a text that nothing fills: a typo such as {Brand} or {product}. */
export function unknownPlaceholders(text: string): string[] {
  return placeholdersIn(text).filter(
    (name) => !(LIBRARY_PLACEHOLDERS as readonly string[]).includes(name),
  );
}

/** A value as it goes into a prompt: trimmed, on one line. */
function cleanValue(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ');
}

/**
 * A text with {brand} and {category} filled in, in one pass (a value that
 * itself holds braces is left as typed). Null while a placeholder the text
 * uses has no value: the prompt can't be added yet.
 */
export function fillPlaceholders(
  text: string,
  values: Partial<Record<LibraryPlaceholder, string | null>>,
): string | null {
  let missing = false;
  const filled = text.replace(PLACEHOLDER, (whole, name: string) => {
    if (!(LIBRARY_PLACEHOLDERS as readonly string[]).includes(name)) return whole;
    const value = cleanValue(values[name as LibraryPlaceholder]);
    if (!value) missing = true;
    return value;
  });
  return missing ? null : filled.trim().replace(/\s+/g, ' ');
}

/** The files as the app reads them, by industry name. */
export function buildLibrary(files: { id: string; file: LibraryFile }[]): PromptLibrary {
  const sets = files.map(({ id, file }) => ({
    id,
    industry: file.industry,
    language: file.language,
    categoryExample: file.category_example ?? null,
    prompts: file.prompts.map((p) => ({
      text: p.text,
      stage: LIBRARY_STAGE_TO_FUNNEL[p.stage],
      topic: p.topic ?? null,
    })),
  }));
  sets.sort((a, b) => a.industry.localeCompare(b.industry, 'en') || a.id.localeCompare(b.id, 'en'));
  return { sets };
}

/**
 * What the files' schema can't say: a file named in kebab-case, one file per
 * industry and language, only {brand} and {category} as placeholders, and no
 * prompt twice in a file (case and spacing aside, as the app's duplicate
 * check reads them). One line per problem; none when the library is sound.
 */
export function libraryProblems(files: { id: string; file: LibraryFile }[]): string[] {
  const problems: string[] = [];
  const seenSets = new Map<string, string>();
  for (const { id, file } of files) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) problems.push(`${id}.yml: name is not kebab-case`);
    const setKey = `${promptKey(file.industry)}|${file.language}`;
    const sameSet = seenSets.get(setKey);
    if (sameSet) {
      problems.push(`${id}.yml: ${file.industry} (${file.language}) is already in ${sameSet}.yml`);
    }
    seenSets.set(setKey, id);
    const seen = new Map<string, number>();
    file.prompts.forEach((prompt, index) => {
      const at = `${id}.yml prompt ${index + 1}`;
      const unknown = unknownPlaceholders(prompt.text);
      if (unknown.length > 0) {
        problems.push(`${at}: unknown placeholder {${unknown.join('}, {')}}`);
      }
      if (/[{}]/.test(prompt.text.replace(PLACEHOLDER, ''))) {
        problems.push(`${at}: a brace without its pair`);
      }
      const key = promptKey(prompt.text);
      const first = seen.get(key);
      if (first !== undefined) problems.push(`${at}: repeats prompt ${first + 1}`);
      else seen.set(key, index);
    });
  }
  return problems;
}

/** Why a library prompt can't be picked; `ready` when it can. */
export type LibraryPromptStatus = 'ready' | 'tracked' | 'needs_category' | 'too_long' | 'repeat';

export interface FilledLibraryPrompt {
  /** Its place in the set, the key of a row. */
  index: number;
  /** Filled in when it can be; the file's text, placeholders and all, otherwise. */
  text: string;
  stage: FunnelStage;
  topic: string | null;
  status: LibraryPromptStatus;
}

/**
 * A set as the picker previews it for a brand: every text filled in, and
 * each prompt marked when it can't be added (the brand already tracks it, it
 * needs a category nobody typed yet, the filled text is too long, or it
 * reads the same as an earlier prompt of the set once filled).
 */
export function fillLibrarySet(
  set: LibrarySet,
  values: { brand: string; category: string },
  existingTexts: readonly string[],
): FilledLibraryPrompt[] {
  const tracked = new Set(existingTexts.map(promptKey));
  const seen = new Set<string>();
  return set.prompts.map((prompt, index) => {
    const filled = fillPlaceholders(prompt.text, values);
    const base = { index, stage: prompt.stage, topic: prompt.topic };
    if (filled === null) return { ...base, text: prompt.text, status: 'needs_category' };
    if (filled.length > MAX_PROMPT_LENGTH) return { ...base, text: filled, status: 'too_long' };
    const key = promptKey(filled);
    if (tracked.has(key)) return { ...base, text: filled, status: 'tracked' };
    // Two texts that read the same once filled: the first one counts.
    if (seen.has(key)) return { ...base, text: filled, status: 'repeat' };
    seen.add(key);
    return { ...base, text: filled, status: 'ready' };
  });
}

/**
 * The picked prompts as importPrompts takes them. With a topic of the
 * brand's picked, every prompt goes under it; otherwise each keeps the
 * library's topic (made for the brand when it has none by that name).
 */
export function libraryImportRows(
  picked: readonly FilledLibraryPrompt[],
  options: {
    topic: { id: string; name: string } | null;
    platforms: string[];
    models: string[];
    region: string;
  },
): ImportPromptRow[] {
  return picked
    .filter((prompt) => prompt.status === 'ready')
    .map((prompt, idx) => ({
      idx,
      text: prompt.text,
      topic: options.topic ? options.topic.name : prompt.topic,
      ...(options.topic ? { topicId: options.topic.id } : {}),
      platforms: options.platforms,
      models: options.models,
      regions: [options.region],
      funnelStage: prompt.stage,
    }));
}

/** The library, loaded when someone opens From the library. */
export async function loadPromptLibrary(): Promise<PromptLibrary> {
  return (await import('./library.json')).default as PromptLibrary;
}
