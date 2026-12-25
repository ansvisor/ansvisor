/** Words as they are compared: no case, no accents (İ, ı and I are one letter). */
function plain(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
}

/** Whether a card holds every word typed, in any of its texts; an empty search holds all. */
export function matchesSearch(query: string, texts: readonly (string | undefined)[]): boolean {
  const all = plain(texts.filter(Boolean).join(' '));
  return plain(query)
    .split(/\s+/)
    .every((word) => all.includes(word));
}
