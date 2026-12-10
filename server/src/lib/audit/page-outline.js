/**
 * A page's outline, kept on its audit (site_audits.page_outline, 00604) so
 * its Target prompts can say whether the page answers a prompt, and where,
 * without fetching it again (target-prompts.js).
 *
 * The main content (pageProse, as the Content Editor imports the page) is
 * cut into sections at its h1–h3 headings, each with its heading and the
 * word stems (page-matching.js tokens) of its heading and text; the stems
 * found only outside the main content (menus, footer, sidebars) are `rest`.
 * Stems and headings only, never the page's text, and capped in size.
 */

import * as cheerio from 'cheerio';
import { tokens } from '../page-matching.js';
import { pageProse } from './signals/readability.js';

/** The outline's shape; a reader skips one of another version. */
export const OUTLINE_VERSION = 1;

/** Sections kept; the text past the last one is read into it. */
export const MAX_SECTIONS = 40;
/** A heading's characters kept. */
export const MAX_HEADING = 120;
/** A section's distinct stems kept. */
export const MAX_SECTION_TERMS = 120;
/** Stems kept across the sections, so a long page's outline stays small. */
export const MAX_TERMS = 1500;
/** Stems kept from outside the main content. */
export const MAX_REST_TERMS = 300;
/** The page's title's characters kept. */
const MAX_TITLE = 200;

const HEADING_LEVEL = { h1: 1, h2: 2, h3: 3 };

/** What holds no words a reader sees. */
const NO_TEXT = /<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1\s*>/gi;
/** Past this, the page's words outside its main content aren't read. */
const MAX_REST_HTML = 2_000_000;

/**
 * The words of the whole page, menus and footer included, each element's
 * apart: "<li>More</li><li>Other</li>" reads "More Other", not "MoreOther".
 */
function pageWords(ctx) {
  const html = String(ctx.html ?? '').replace(NO_TEXT, ' ');
  if (!html || html.length > MAX_REST_HTML) return ctx.text ?? '';
  return cheerio
    .load(html.replace(/<(?=\/?[a-z])/gi, ' <'))('body')
    .text();
}

const clip = (text, max) => {
  const plain = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= max) return plain;
  return `${plain.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
};

/**
 * @param {import('./context.js').AuditContext} ctx
 * @returns {{ v: number, title: string|null, sections: { level: number, heading: string|null, terms: string[] }[], rest: string[] } | null}
 *   null when the page has no text to outline
 */
export function pageOutline(ctx) {
  const { blocks } = pageProse(ctx);
  const sections = [{ level: 0, heading: null, terms: new Set() }];
  let budget = MAX_TERMS;
  const add = (section, text) => {
    for (const term of tokens(text)) {
      if (budget <= 0) return;
      if (section.terms.size >= MAX_SECTION_TERMS || section.terms.has(term)) continue;
      section.terms.add(term);
      budget -= 1;
    }
  };

  for (const block of blocks) {
    const level = HEADING_LEVEL[block.tag];
    if (level && sections.length < MAX_SECTIONS) {
      const section = { level, heading: clip(block.text, MAX_HEADING), terms: new Set() };
      sections.push(section);
      add(section, block.text);
    } else {
      add(sections[sections.length - 1], block.text);
    }
  }

  const kept = sections.filter((s) => s.heading !== null || s.terms.size > 0);
  const main = new Set(kept.flatMap((s) => [...s.terms]));
  const rest = [];
  for (const term of new Set(tokens(pageWords(ctx)))) {
    if (rest.length >= MAX_REST_TERMS) break;
    if (!main.has(term)) rest.push(term);
  }
  if (kept.length === 0 && rest.length === 0) return null;

  const title = clip(ctx.$?.('title').first().text(), MAX_TITLE) || null;
  return {
    v: OUTLINE_VERSION,
    title,
    sections: kept.map((s) => ({ level: s.level, heading: s.heading, terms: [...s.terms] })),
    rest,
  };
}

/**
 * The page's outline, or null when it can't be worked out: it never fails
 * the audit.
 */
export function safePageOutline(ctx) {
  try {
    return pageOutline(ctx);
  } catch {
    return null;
  }
}

/** A stored outline as target-prompts.js reads it, or null for none or another version. */
export function readOutline(value) {
  if (!value || typeof value !== 'object' || value.v !== OUTLINE_VERSION) return null;
  if (!Array.isArray(value.sections)) return null;
  return {
    title: typeof value.title === 'string' ? value.title : null,
    sections: value.sections
      .filter((s) => s && Array.isArray(s.terms))
      .map((s) => ({
        level: Number(s.level) || 0,
        heading: typeof s.heading === 'string' ? s.heading : null,
        terms: new Set(s.terms.filter((t) => typeof t === 'string')),
      })),
    rest: new Set(Array.isArray(value.rest) ? value.rest.filter((t) => typeof t === 'string') : []),
  };
}
