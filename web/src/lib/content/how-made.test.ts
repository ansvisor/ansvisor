import { describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { draftBlocks, draftDocx, draftHtmlDocument } from './draft-export';
import { howMadeBlocks, howMadeHtml, type HowMade, type HowMadeT } from './how-made';

const words = messages.contentEditor.editor.howMade as unknown as Record<string, unknown>;
const t: HowMadeT = (key, values = {}) => {
  const text = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], words);
  return String(text).replace(/\{(\w+)\}/g, (_, name) => String(values[name]));
};
const ruleName = (key: string) => `rule:${key}`;

const FULL: HowMade = {
  method: 'create',
  opportunity: {
    title: 'Pour-over guide',
    type: 'owned',
    impact: 'high',
    score: 82,
    foundAt: '2026-11-20T10:00:00Z',
  },
  prompts: ['best pour-over kettle'],
  fanouts: ['gooseneck kettle temperature control'],
  brief: {
    goal: 'Help buyers pick',
    audience: 'Home brewers',
    outline: ['Why a kettle'],
    keywords: ['kettle', 'pour-over'],
  },
  standards: {
    voice: 'Warm and plain',
    always: ['Name the price'],
    never: ['Say cheap'],
    signatureTerms: ['slow bar'],
  },
  rules: { met: 14, total: 15, passed: ['length'], open: ['faq'] },
  products: ['Kettle One'],
  sources: ['https://example.com/review'],
  quality: { before: 41, after: 78 },
  createdAt: '2026-11-25T09:00:00Z',
  updatedAt: '2026-11-26T09:00:00Z',
};

const text = (blocks: ReturnType<typeof howMadeBlocks>) =>
  blocks.flatMap((b) => ('runs' in b ? [b.runs.map((r) => r.text).join('')] : [])).join('\n');

describe('howMadeBlocks', () => {
  it('tells every stored part, in the order the content was made', () => {
    const out = text(howMadeBlocks(FULL, t, ruleName));
    const order = [
      'How this content was made',
      'The opportunity',
      'Pour-over guide',
      'High impact, score 82',
      'Prompts it answers',
      'best pour-over kettle',
      'Fan-out queries',
      'The brief',
      'Goal: Help buyers pick',
      'Brand standards applied',
      'Voice: Warm and plain',
      'Never: Say cheap',
      'Rules met: 14 of 15',
      'Passed: rule:length',
      'Still open: rule:faq',
      'Kettle One',
      'https://example.com/review',
      'Quality score: 41 before, 78 after',
      'Opportunity found: 2026-11-20',
      'Draft created: 2026-11-25',
      'Last edited: 2026-11-26',
    ];
    let at = -1;
    for (const part of order) {
      const next = out.indexOf(part);
      expect(next, part).toBeGreaterThan(at);
      at = next;
    }
  });

  it('leaves out what is empty and invents nothing', () => {
    const out = text(
      howMadeBlocks(
        {
          ...FULL,
          method: 'optimize',
          opportunity: null,
          prompts: [],
          fanouts: [],
          brief: null,
          standards: null,
          rules: null,
          products: [],
          sources: [],
          quality: null,
        },
        t,
        ruleName,
      ),
    );
    expect(out).toContain('Optimized page');
    for (const gone of [
      'Prompts',
      'Fan-out',
      'brief',
      'standards',
      'Rules',
      'Quality',
      'Sources',
    ]) {
      expect(out).not.toContain(gone);
    }
    expect(out).not.toContain('Opportunity found');
  });

  it('caps a long list and says how many more', () => {
    const many = Array.from({ length: 40 }, (_, i) => `prompt ${i}`);
    expect(text(howMadeBlocks({ ...FULL, prompts: many }, t, ruleName))).toContain('+15 more');
  });
});

describe('the page in each file', () => {
  const blocks = howMadeBlocks(FULL, t, ruleName);

  it('is a section after a page break in HTML, escaped', () => {
    const html = howMadeHtml(howMadeBlocks({ ...FULL, prompts: ['<b>x</b> & y'] }, t, ruleName));
    expect(html).toContain('page-break-before:always');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt; &amp; y');
    const doc = draftHtmlDocument('T', '<h1>T</h1><p>Body</p>', undefined, blocks);
    expect(doc.indexOf('<p>Body</p>')).toBeLessThan(doc.indexOf('How this content was made'));
    expect(draftHtmlDocument('T', '<p>Body</p>')).not.toContain('how-made');
  });

  it('is a section of its own, last, in Word', async () => {
    const withPage = await draftDocx('T', '<h1>T</h1><p>Body</p>', undefined, undefined, blocks);
    const without = await draftDocx('T', '<h1>T</h1><p>Body</p>');
    expect(withPage.size).toBeGreaterThan(without.size);
    const JSZip = (await import('jszip')).default;
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(withPage);
    });
    const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string');
    // Two sections: one section break before the last, which carries the page.
    expect(xml.match(/<w:sectPr/g)?.length).toBe(2);
    expect(xml.lastIndexOf('How this content was made')).toBeGreaterThan(xml.indexOf('Body'));
    expect(draftBlocks('T', '<p>Body</p>').length).toBeGreaterThan(0);
  });
});
