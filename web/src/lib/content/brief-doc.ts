import type { DocBlock } from '@/lib/content/draft-export';

/**
 * A draft's brief as a document's blocks (Send to Google Docs, #2173), in
 * the order the Brief tab shows it: its title, the brief's fields as a
 * table, then the outline (each H2 with its answer, key points and facts)
 * and the keywords. Every text comes in already written in the person's
 * language: this only lays it out.
 */
export interface BriefDocInput {
  /** The Doc's first heading: "Brief – {page title}". */
  title: string;
  /** The fields, label and value, as the Brief tab lists them. */
  rows: [label: string, value: string][];
  outlineLabel: string;
  sections: {
    heading: string;
    /** "Answer first: …", or null. */
    answer: string | null;
    points: string[];
    /** Each fact as one line: its kind, claim and source. */
    facts: string[];
  }[];
  keywordsLabel: string;
  keywords: string[];
}

export function briefDocBlocks(input: BriefDocInput): DocBlock[] {
  const blocks: DocBlock[] = [{ kind: 'heading', level: 1, runs: [{ text: input.title }] }];
  const rows = input.rows.filter(([, value]) => value.trim());
  if (rows.length) {
    blocks.push({
      kind: 'table',
      rows: rows.map(([label, value]) => ({
        header: false,
        cells: [[{ text: label, bold: true }], [{ text: value }]],
      })),
    });
  }
  // Each list numbers, or bullets, on its own.
  let list = 0;
  const bullets = (lines: string[]) => {
    list += 1;
    for (const [i, text] of lines.entries()) {
      blocks.push({ kind: 'item', ordered: false, level: 0, list, n: i + 1, runs: [{ text }] });
    }
  };
  if (input.sections.length) {
    blocks.push({ kind: 'heading', level: 2, runs: [{ text: input.outlineLabel }] });
    for (const section of input.sections) {
      blocks.push({ kind: 'heading', level: 3, runs: [{ text: section.heading }] });
      if (section.answer) {
        blocks.push({ kind: 'paragraph', runs: [{ text: section.answer, italics: true }] });
      }
      if (section.points.length) bullets(section.points);
      if (section.facts.length) bullets(section.facts);
    }
  }
  if (input.keywords.length) {
    blocks.push({ kind: 'heading', level: 2, runs: [{ text: input.keywordsLabel }] });
    blocks.push({ kind: 'paragraph', runs: [{ text: input.keywords.join(', ') }] });
  }
  return blocks;
}
