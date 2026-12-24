import type { DraftBlock } from './draft-export';

/**
 * "How this content was made" (Content Editor export): the last page of a
 * Word or HTML export, the story of the draft from what was stored for it:
 * the opportunity, the prompts, the fan-outs, the brief, the brand standards,
 * the content rules, the products, the sources, the Quality score and the
 * dates. Only what exists is told; a part with nothing in it is left out.
 * The data is language-free (lib/content/how-made-read.ts reads it); the words
 * come from the messages through `HowMadeT`.
 */

export interface HowMade {
  /** The draft's method: a new page or an optimized one. */
  method: 'create' | 'optimize';
  opportunity: {
    title: string;
    type: 'owned' | 'earned' | null;
    impact: 'high' | 'medium' | 'low' | null;
    score: number | null;
    foundAt: string | null;
  } | null;
  prompts: string[];
  fanouts: string[];
  brief: { goal: string; audience: string; outline: string[]; keywords: string[] } | null;
  standards: { voice: string; always: string[]; never: string[]; signatureTerms: string[] } | null;
  rules: { met: number; total: number; passed: string[]; open: string[] } | null;
  products: string[];
  sources: string[];
  quality: { before: number | null; after: number | null } | null;
  createdAt: string;
  updatedAt: string;
}

/** The words: a key under contentEditor.editor.howMade, with its values. */
export type HowMadeT = (key: string, values?: Record<string, string | number>) => string;

/** A list stops here, so a long one doesn't fill the page. */
export const HOW_MADE_LIST_LIMIT = 25;

/** A date as the day it was, the same in every language. */
const day = (value: string | null) => (value ? value.slice(0, 10) : '');

const run = (text: string, bold = false) => ({ text, ...(bold ? { bold: true } : {}) });

export function howMadeBlocks(
  data: HowMade,
  t: HowMadeT,
  ruleName: (key: string) => string,
): DraftBlock[] {
  const blocks: DraftBlock[] = [];
  const heading = (key: string) => blocks.push({ kind: 'heading', level: 2, runs: [run(t(key))] });
  const line = (label: string, value: string) => {
    if (value.trim()) {
      blocks.push({ kind: 'paragraph', runs: [run(`${label}: `, true), run(value.trim())] });
    }
  };
  const bullets = (items: string[]) => {
    const shown = items.filter((item) => item.trim()).slice(0, HOW_MADE_LIST_LIMIT);
    shown.forEach((item, n) =>
      blocks.push({ kind: 'item', ordered: false, level: 0, list: 0, n, runs: [run(item)] }),
    );
    if (items.length > shown.length) {
      blocks.push({
        kind: 'paragraph',
        runs: [run(t('more', { count: items.length - shown.length }))],
      });
    }
  };

  blocks.push({ kind: 'heading', level: 1, runs: [run(t('title'))] });
  blocks.push({ kind: 'paragraph', runs: [{ text: t('intro'), italics: true }] });

  const { opportunity: opp } = data;
  if (opp) {
    heading('opportunity.heading');
    line(t('opportunity.name'), opp.title);
    line(t('opportunity.method'), t(`method.${data.method}`));
    if (opp.type) line(t('opportunity.type'), t(`opportunity.types.${opp.type}`));
    const priority = [
      opp.impact ? t(`opportunity.impacts.${opp.impact}`) : '',
      opp.score !== null ? t('opportunity.score', { score: opp.score }) : '',
    ].filter(Boolean);
    line(t('opportunity.priority'), priority.join(', '));
  } else {
    heading('opportunity.heading');
    line(t('opportunity.method'), t(`method.${data.method}`));
  }
  if (data.prompts.length) {
    heading('prompts');
    bullets(data.prompts);
  }
  if (data.fanouts.length) {
    heading('fanouts');
    bullets(data.fanouts);
  }
  const { brief } = data;
  if (brief) {
    heading('brief.heading');
    line(t('brief.goal'), brief.goal);
    line(t('brief.audience'), brief.audience);
    if (brief.outline.length) {
      blocks.push({ kind: 'paragraph', runs: [run(`${t('brief.outline')}:`, true)] });
      bullets(brief.outline);
    }
    line(t('brief.keywords'), brief.keywords.join(', '));
  }
  const { standards } = data;
  if (standards) {
    heading('standards.heading');
    line(t('standards.voice'), standards.voice);
    line(t('standards.always'), standards.always.join('; '));
    line(t('standards.never'), standards.never.join('; '));
    line(t('standards.signatureTerms'), standards.signatureTerms.join(', '));
  }
  const { rules } = data;
  if (rules && rules.total > 0) {
    heading('rules.heading');
    line(t('rules.met'), t('rules.count', { met: rules.met, total: rules.total }));
    line(t('rules.passed'), rules.passed.map(ruleName).join('; '));
    line(t('rules.open'), rules.open.map(ruleName).join('; '));
  }
  if (data.products.length) {
    heading('products');
    bullets(data.products);
  }
  if (data.sources.length) {
    heading('sources');
    bullets(data.sources);
  }
  const { quality } = data;
  if (quality && (quality.before !== null || quality.after !== null)) {
    heading('quality.heading');
    line(
      t('quality.score'),
      quality.before !== null && quality.after !== null
        ? t('quality.beforeAfter', { before: quality.before, after: quality.after })
        : String(quality.after ?? quality.before),
    );
  }
  heading('dates.heading');
  line(t('dates.found'), day(data.opportunity?.foundAt ?? null));
  line(t('dates.created'), day(data.createdAt));
  line(t('dates.updated'), day(data.updatedAt));
  return blocks;
}

const esc = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The page for an HTML export: a section that starts on a page of its own when printed (PDF). */
export function howMadeHtml(blocks: DraftBlock[]): string {
  const runs = (list: { text: string; bold?: boolean; italics?: boolean }[]) =>
    list
      .map((r) => {
        const text = esc(r.text);
        return r.bold ? `<strong>${text}</strong>` : r.italics ? `<em>${text}</em>` : text;
      })
      .join('');
  const out: string[] = [];
  let open = false;
  for (const block of blocks) {
    if (block.kind !== 'item' && open) {
      out.push('</ul>');
      open = false;
    }
    if (block.kind === 'heading')
      out.push(`<h${block.level}>${runs(block.runs)}</h${block.level}>`);
    else if (block.kind === 'paragraph') out.push(`<p>${runs(block.runs)}</p>`);
    else if (block.kind === 'item') {
      if (!open) {
        out.push('<ul>');
        open = true;
      }
      out.push(`<li>${runs(block.runs)}</li>`);
    }
  }
  if (open) out.push('</ul>');
  return `<section class="how-made" style="page-break-before:always;break-before:page">\n${out.join('\n')}\n</section>`;
}
