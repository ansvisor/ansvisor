/**
 * A FAQ as it goes on a page (Content › FAQs, #3867): the questions and
 * answers a reader sees, and the FAQPage structured data that says the same.
 */

export const DEFAULT_HEADING = 'FAQ';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** The questions with an answer, in order: the others aren't sent. */
export const answered = (items) =>
  items
    .filter((i) => i.kind === 'chosen' && i.answer_state === 'ready' && i.answer)
    .map((i) => ({ question: i.question, answer: i.answer }));

export const itemsHtml = (items) =>
  items.map((i) => `<h3>${escapeHtml(i.question)}</h3>\n<p>${escapeHtml(i.answer)}</p>`).join('\n');

export const faqHtml = (heading, items) =>
  `<h2>${escapeHtml(heading || DEFAULT_HEADING)}</h2>\n${itemsHtml(items)}`;

export const faqJsonLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map((i) => ({
    '@type': 'Question',
    name: i.question,
    acceptedAnswer: { '@type': 'Answer', text: i.answer },
  })),
});

/** JSON in a script tag: no text of it can close the tag. */
export const jsonLdScript = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;

/** What a person pastes on the page. */
export const faqBlock = (heading, items) =>
  `${faqHtml(heading, items)}\n${jsonLdScript(faqJsonLd(items))}\n`;

/** A file name of the page's name, in plain letters. */
export const fileName = (name) =>
  `${
    String(name)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ı/g, 'i')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'page'
  }-faq.html`;

/** Several pages' blocks in one file, each under its page's name and address. */
export const manyBlocks = (pages) =>
  pages
    .map(
      (p) =>
        `<!-- ${`${p.name} | ${p.url}`.replace(/--+/g, '-').replace(/[<>]/g, '')} -->\n${faqBlock(p.heading, p.items)}`,
    )
    .join('\n\n');
