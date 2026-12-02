import { describe, expect, it, vi } from 'vitest';
import { enoughFaqHtml, faqCountInHtml } from './content-faq.js';
import {
  applyHtmlHeadings,
  applyPageHeadings,
  copiedHtmlHeadings,
  copiedSectionHeadings,
  copiesQuestion,
  dropMetaLines,
  dropMetaLinesHtml,
  excessQuestionIndexes,
  faqInHtml,
  withoutMetaSentences,
} from './content-page-checks.js';

const RAW = 'Premium pike örgü kumaşın özellikleri ve avantajları nelerdir, nasıl anlarsınız?';
const page = {
  title: 'T',
  intro: ['Intro.'],
  sections: [
    { heading: RAW, paragraphs: ['A.'], bullets: [] },
    { heading: 'Pike örgü nasıl anlaşılır?', paragraphs: ['B.'], bullets: [] },
    { heading: `Adım 2: ${RAW}`, paragraphs: ['C.'], bullets: [] },
  ],
  faqHeading: 'Sık sorulan sorular',
  faq: [{ question: 'Nasıl yıkanır?', answer: 'Soğuk suda.' }],
};
const asked = [RAW, 'pike nedir'];

describe('headings that paste a prompt in', () => {
  it('flags a long near-verbatim copy, also behind "Step N:", also questions beyond the cap', () => {
    expect(copiedSectionHeadings(page, asked).map((h) => h.index)).toEqual([0, 1, 2]);
    expect(copiesQuestion('Pike örgü nasıl anlaşılır?', ['pike örgü nasıl anlaşılır?'])).toBe(
      false,
    );
    expect(copiesQuestion(RAW, [])).toBe(false);
  });

  it('replaces only those, with a short usable answer', () => {
    const next = applyPageHeadings(
      page,
      {
        headings: [
          { index: 0, heading: 'Pike örgünün öne çıkan özellikleri' },
          { index: 1, heading: 'Not flagged, not touched' },
          { index: 2, heading: `Adım 2: ${RAW}` },
        ],
      },
      asked,
    );
    expect(next.sections.map((s) => s.heading)).toEqual([
      'Pike örgünün öne çıkan özellikleri',
      'Not flagged, not touched',
      `Adım 2: ${RAW}`,
    ]);
    expect(next.faq).toEqual(page.faq);
  });

  it('keeps the page when the answer is missing', () => {
    expect(applyPageHeadings(page, null, asked)).toBe(page);
  });

  const html = `<h1>T</h1><h2>${RAW}</h2><p>A.</p><h3>Kısa soru?</h3><p>x</p><h2>SSS</h2><h3>Q1?</h3><p>a1</p><h3>${RAW}</h3><p>a2</p>`;

  it('in HTML, ignores the FAQ section', () => {
    expect(copiedHtmlHeadings(html, asked).map((h) => h.text)).toEqual([RAW, 'Kısa soru?']);
    const out = applyHtmlHeadings(
      html,
      { headings: [{ index: 0, heading: 'Gerçek kumaşın işaretleri' }] },
      asked,
    );
    expect(out).toContain('<h2>Gerçek kumaşın işaretleri</h2>');
    expect(out).toContain('<h3>Kısa soru?</h3>');
    expect(out).toContain(`<h3>${RAW}</h3>`);
  });
});

describe('meta lines', () => {
  it.each([
    "Lacoste'un Petit Piqué kumaşı için marka kaynaklarına bakın.",
    'Hangi teknolojinin hangi markada kullanıldığını yalnızca markanın kendi kaynaklarından doğrulayın.',
    'Ayrıntı için markanın kendi kaynaklarına bakın.',
    "For details, check the brand's own sources.",
    'Please verify with the manufacturer before buying.',
    'Check the manufacturer’s website for sizing.',
  ])('drops "%s"', (sentence) => {
    expect(withoutMetaSentences(`Kept one. ${sentence} Kept two.`)).toBe('Kept one. Kept two.');
  });

  it('keeps sentences that merely mention sources or brands', () => {
    const text =
      'Pique is woven with a raised pattern. Brands often cite their sources in the footer. Kaynak olarak pamuk kullanılır.';
    expect(withoutMetaSentences(text)).toBe(text);
  });

  it('cleans a page object: emptied paragraphs, bullets and FAQ items go', () => {
    const out = dropMetaLines({
      ...page,
      intro: ['Good intro. Kaynaklarına bakın.', 'Ayrıntı için markanın kendi kaynaklarına bakın.'],
      sections: [
        { heading: 'H', paragraphs: ['Fact.'], bullets: ['Check the brand’s own sources.'] },
      ],
      faq: [
        { question: 'Q1?', answer: 'Real answer.' },
        { question: 'Q2?', answer: 'Verify with the manufacturer.' },
      ],
    });
    expect(out.intro).toEqual(['Good intro.']);
    expect(out.sections[0].bullets).toEqual([]);
    expect(out.faq).toEqual([{ question: 'Q1?', answer: 'Real answer.' }]);
  });

  it('cleans HTML paragraphs, leaving links and kept lines alone', () => {
    const out = dropMetaLinesHtml(
      '<p>Fine. Ayrıntı için markanın kendi kaynaklarına bakın.</p><p>[[KEEP 1]]</p>' +
        '<p>Verify with the manufacturer.</p><p>See <a href="/a">sizing</a>.</p>',
    );
    expect(out).toBe('<p>Fine.</p><p>[[KEEP 1]]</p><p>See <a href="/a">sizing</a>.</p>');
  });
});

describe('FAQ in HTML', () => {
  const faqHtml = (n) =>
    `<h1>T</h1><h2>S</h2><p>Body.</p><h2>FAQ</h2>${Array.from({ length: n }, (_, i) => `<h3>Q${i}?</h3><p>A${i}.</p>`).join('')}<h2>Last</h2><p>z</p>`;

  it('counts the questions and finds the FAQ section', () => {
    expect(faqCountInHtml(faqHtml(4))).toBe(4);
    expect(faqInHtml(faqHtml(4)).heading).toBe('FAQ');
    expect(faqCountInHtml('<h1>T</h1><p>x</p>')).toBe(0);
  });

  it('extends a short FAQ once, in its place; leaves enough alone', async () => {
    const ask = vi.fn(async () => ({
      faqHeading: 'FAQ',
      faq: [
        { question: 'New1?', answer: 'N1.' },
        { question: 'New2 <b>?', answer: 'N2 & more.' },
      ],
    }));
    const out = await enoughFaqHtml({
      html: faqHtml(4),
      ask,
      questions: ['Why?'],
      language: 'English',
    });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(faqCountInHtml(out)).toBe(6);
    expect(out).toContain('<h3>New2 &lt;b&gt;?</h3><p>N2 &amp; more.</p><h2>Last</h2>');
    const same = faqHtml(6);
    expect(await enoughFaqHtml({ html: same, ask })).toBe(same);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('adds a FAQ at the end when the page has none, and keeps the page when the call fails', async () => {
    const ask = vi.fn(async () => ({
      faqHeading: 'Questions',
      faq: [{ question: 'A?', answer: 'B.' }],
    }));
    const out = await enoughFaqHtml({ html: '<h1>T</h1><p>x</p>', ask });
    expect(out).toBe('<h1>T</h1><p>x</p><h2>Questions</h2><h3>A?</h3><p>B.</p>');
    const html = faqHtml(2);
    expect(await enoughFaqHtml({ html, ask: async () => null })).toBe(html);
  });
});

describe('question heading cap', () => {
  const mk = (heads) => ({
    ...page,
    sections: heads.map((heading) => ({ heading, paragraphs: ['x'], bullets: [] })),
  });

  it('asks to rewrite questions beyond a third of the body H2s', () => {
    const p = mk([
      'A nedir?',
      'B nasıl seçilir?',
      'C nelerdir?',
      'D hangisi?',
      'E nedir?',
      'F nasıl?',
    ]);
    expect(copiedSectionHeadings(p, []).map((h) => h.index)).toEqual([2, 3, 4, 5]);
  });

  it('keeps pages within the cap and ignores the FAQ', () => {
    const p = mk(['A nedir?', 'B farkı', 'C rehberi']);
    expect(copiedSectionHeadings(p, [])).toEqual([]);
    expect(p.faq[0].question).toBe('Nasıl yıkanır?');
    expect(excessQuestionIndexes(['Tek soru?']).size).toBe(1);
  });

  it('in HTML, counts only body H2s outside the FAQ', () => {
    const h =
      '<h2>A nedir?</h2><p>a</p><h2>B nasıl?</h2><p>b</p><h2>SSS</h2><h3>Q1?</h3><p>a</p><h3>Q2?</h3><p>b</p>';
    expect(copiedHtmlHeadings(h, []).map((x) => x.text)).toEqual(['B nasıl?']);
  });

  it('rejects a rewrite that is still a question', () => {
    const p = mk(['A nedir?', 'B nasıl?']);
    expect(applyPageHeadings(p, { headings: [{ index: 1, heading: 'Yine soru?' }] }, [])).toBe(p);
    expect(
      applyPageHeadings(p, { headings: [{ index: 1, heading: 'B seçimi' }] }, []).sections[1]
        .heading,
    ).toBe('B seçimi');
  });

  it('rewrites a question title (index -1) and counts H3s toward the cap', () => {
    const p = { ...mk(['A farkı', 'B rehberi']), title: 'Polo neden iyidir?' };
    expect(copiedSectionHeadings(p, [])[0]).toEqual({ index: -1, text: 'Polo neden iyidir?' });
    expect(
      applyPageHeadings(p, { headings: [{ index: -1, heading: 'Polo iyi bir yatırımdır' }] }, [])
        .title,
    ).toBe('Polo iyi bir yatırımdır');
    const h =
      '<h1>T?</h1><h2>A nedir?</h2><p>a</p><h3>B nasıl?</h3><p>b</p><h3>C farkı</h3><p>c</p><h3>D rehberi</h3><p>d</p>';
    expect(copiedHtmlHeadings(h, []).map((x) => x.text)).toEqual(['T?', 'B nasıl?']);
  });
});
