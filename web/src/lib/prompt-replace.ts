import { MAX_PROMPT_LENGTH, promptKey } from './prompt-import';

type Options = { find: string; replace: string; matchCase: boolean; wholeWord: boolean };
export function previewReplacements(
  selected: readonly { id: string; text: string }[],
  existing: readonly string[],
  options: Options,
  excluded: ReadonlySet<string>,
) {
  const rows: { id: string; before: string; after: string; reason?: 'invalid' | 'duplicate' }[] =
    [];
  if (!options.find) return rows;
  const literal = options.find.replace(/[.*+?^$|{}()[\]\\]/g, '\\$&');
  const word = '[\\p{L}\\p{N}\\p{M}_]';
  const pattern = options.wholeWord ? '(?<!' + word + ')' + literal + '(?!' + word + ')' : literal;
  const search = new RegExp(pattern, options.matchCase ? 'gu' : 'giu');
  const taken = new Set(existing.map(promptKey));
  for (const { id, text } of selected) {
    const replaced = text.replace(search, () => options.replace);
    if (replaced === text) continue;
    const after = replaced.trim();
    if (after === text) continue;
    const key = promptKey(after);
    const reason =
      !key || after.length > MAX_PROMPT_LENGTH
        ? 'invalid'
        : key !== promptKey(text) && taken.has(key)
          ? 'duplicate'
          : undefined;
    rows.push({ id, before: text, after, reason });
    if (!reason && !excluded.has(id)) taken.add(key);
  }
  return rows;
}
