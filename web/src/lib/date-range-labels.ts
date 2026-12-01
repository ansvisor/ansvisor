/**
 * A date range preset in the viewer's language. The preset itself ('24h',
 * '7d', …) stays the value pages keep in state and in the URL; only the
 * words change: "24h" / "24s" / "24時間" on a button, "last 24 hours" /
 * "son 24 saat" inside a sentence such as a column's tooltip.
 *
 * `t` reads the `common` messages (rangePreset, rangePhrase, all, custom).
 */
export type CommonTranslator = (key: string, values?: { count: number }) => string;

/** A preset's length, or null for 'all', 'custom' and anything else. */
function presetLength(preset: string): { unit: 'hours' | 'days'; count: number } | null {
  const match = /^(\d+)([hd])$/.exec(preset);
  if (!match) return null;
  return { unit: match[2] === 'h' ? 'hours' : 'days', count: Number(match[1]) };
}

/** A preset's button label: "24h", "7d", "All", "Custom" in English. */
export function rangePresetShortLabel(preset: string, t: CommonTranslator): string {
  if (preset === 'custom') return t('custom');
  if (preset === 'all') return t('all');
  const length = presetLength(preset);
  if (!length) return preset;
  return t(`rangePreset.${length.unit}`, { count: length.count });
}

/**
 * A preset in words, for a sentence: "last 24 hours", "last 7 days", "all
 * time", or "selected range" for a custom one, in English.
 */
export function rangePresetPhrase(preset: string, t: CommonTranslator): string {
  if (preset === 'custom') return t('rangePhrase.selected');
  if (preset === 'all') return t('rangePhrase.all');
  const length = presetLength(preset);
  if (!length) return preset;
  return t(`rangePhrase.${length.unit}`, { count: length.count });
}
