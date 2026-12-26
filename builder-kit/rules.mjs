/**
 * The AI search kit's rules (#3847): what a site needs so AI assistants can
 * read it. Written once here; generate.mjs puts them in every version.
 *
 * `text` is the instruction. A line in `agent()` is only for an AI builder or a
 * coding agent; the others also go in the checklists people follow by hand.
 * `checks` are the Site Audit signals (server/src/lib/audit/rubric.json) and
 * agent readiness checks (agent-readiness.json, as "level/check") the rule
 * answers. The numbers are those checks' own thresholds. The test in
 * server/src/lib/audit/builder-kit.test.js holds both to the audit.
 */

/** Every answer bot is let in; the training bots are named so a choice about them is a deliberate one. */
export const ROBOTS_TXT = `User-agent: OAI-SearchBot
User-agent: ChatGPT-User
User-agent: Claude-SearchBot
User-agent: Claude-User
User-agent: PerplexityBot
User-agent: Perplexity-User
User-agent: GPTBot
User-agent: ClaudeBot
User-agent: Google-Extended
Allow: /

User-agent: *
Allow: /

Sitemap: https://YOUR-DOMAIN/sitemap.xml`;

/** A line only an AI builder or a coding agent gets. */
const agent = (line) => ({ agent: line });

export const RULES = [
  {
    id: 'facts',
    title: 'Use only real facts',
    text: [
      'Never invent prices, reviews, ratings, customers, statistics, awards, people, addresses or social profiles.',
      agent(
        'Ask me for what you need. If I have not answered, leave the item out and list it at the end as missing.',
      ),
      agent(
        'Do not make up how the business works: legal terms, privacy practices, cookies, refunds or a checkout I have not described. Say on your list that I must supply or check them.',
      ),
    ],
    checks: [],
  },
  {
    id: 'html',
    title: 'Main text in the HTML',
    text: [
      agent('{render}'),
      'Every public page must return its headings, text, prices, links and structured data in the first HTML response. Not every bot runs JavaScript, so text that JavaScript adds later can be missed.',
      'Do not lock main content inside an iframe, canvas, PDF or image, behind a sign-in, or in tabs that load only after a click. Text in an accordion is fine when it is already in the HTML.',
    ],
    checks: [
      'no-js-content',
      'embedded-main-content',
      'gated-content',
      'page-weight',
      'readable/main-text',
      'readable/wall',
      'readable/embeds',
    ],
  },
  {
    id: 'pages',
    title: 'Real pages with real links',
    text: [
      'Give each topic its own URL: home, each product or service, pricing, about, contact, privacy and terms. With only one product, the home page can be its page. Unknown URLs return a 404 status.',
      'Link pages with <a href>, never with click handlers alone. The header or footer of every page links to about, pricing or products, contact, privacy and terms. Each page has at least 5 links to other pages of the site.',
    ],
    checks: [
      'internal-linking',
      'privacy-terms',
      'contact-info',
      'findable/links',
      'findable/key-pages',
      'usable/contact',
    ],
  },
  {
    id: 'head',
    title: 'Title, description and head tags on every page',
    text: [
      'One unique <title> of 15 to 65 characters that says what the page is about, not only the brand name.',
      'One unique meta description of 80 to 160 characters.',
      "A canonical link to the page's own full https URL, the right lang on <html>, and a viewport tag.",
      'og:title, og:description, og:image, og:type, twitter:card and twitter:image, with full https image URLs.',
      'On public pages, no noindex, nosnippet, noarchive or low max-snippet.',
      'If the site has several languages, hreflang links between them, with a self-reference and x-default.',
    ],
    checks: [
      'title-tag',
      'meta-description',
      'canonical',
      'viewport',
      'open-graph',
      'twitter-card',
      'bing-content-controls',
      'hreflang',
      'https',
      'findable/indexable',
    ],
  },
  {
    id: 'writing',
    title: 'Text that answers first',
    text: [
      'Exactly one H1 of 20 to 70 characters. Under it, one or two sentences that say what this is, who it is for and what it costs or does.',
      'The <title> and the H1 of a page are about the same thing. They need not be identical.',
      'Titles and descriptions read naturally: no list of keywords, and no word repeated to rank higher.',
      'On pages that explain or sell, at least three H2 sections, in order, with no skipped levels, and H3 for the parts of a longer section. Write two or more of them as questions buyers ask.',
      'Open each section with a short paragraph (4 to 60 words) that answers its heading, then give the detail. Aim for 50 to 400 words a section, but leave a section short rather than pad it.',
      'Use a real list for steps or features, and a real <table> with <thead> and <tbody> for prices, specs or comparisons.',
      'Plain words. About 16 words a sentence on average, and no sentence longer than 150 characters.',
      'Real and concrete numbers, no hype words. Explain a technical term the first time it appears.',
      'Every meaningful image has descriptive alt text. Decorative images have alt="".',
    ],
    checks: [
      'h1-quality',
      'h2-coverage',
      'structural-depth',
      'question-headings',
      'bluf-answer',
      'direct-answer',
      'section-answers',
      'section-length',
      'lists',
      'tables',
      'readability',
      'promotional-tone',
      'definitions',
      'alt-text',
    ],
  },
  {
    id: 'pricing',
    title: 'Clear pricing',
    text: [
      'Show each price as text with its currency, what it includes and how often it is paid, in a table when there is more than one plan. If prices are not public, say how a price is worked out and how to get one.',
      'If the site sells products, each product page shows the price, availability, delivery and returns as text, a real button labelled "Buy now" or "Add to cart", and a description that names the product type and two of its attributes (such as weight, size, material, fit or use) in its first 40 words.',
    ],
    checks: [
      'product-description-opening',
      'buyable/price',
      'buyable/stock',
      'buyable/delivery',
      'buyable/returns',
      'buyable/buy-button',
    ],
  },
  {
    id: 'faq',
    title: 'An FAQ',
    text: [
      'Add 3 to 5 questions real buyers ask to the home page and to each product, service or pricing page, each answered in one to three sentences. Do not repeat the same FAQ on every page.',
    ],
    checks: ['faq-schema', 'sub-query-coverage'],
  },
  {
    id: 'schema',
    title: 'Structured data (JSON-LD)',
    text: [
      'Put JSON-LD with @context https://schema.org in the HTML of each page. Mark up only what a visitor can also see on that page.',
      "Home page: Organization with name, url, logo and sameAs with the full URLs of at least two of the brand's official profiles.",
      'Pages with an FAQ: FAQPage with the same questions and answers.',
      'Product pages: Product with name, image, description, brand, sku or gtin, and offers with price, priceCurrency and availability, one offer for each plan or size. Software: SoftwareApplication with its offers.',
      'Articles: Article with a headline up to 110 characters, image, author, datePublished, dateModified, and publisher with name and logo. Show the author and the dates on the page.',
      'Pages below the home page: BreadcrumbList with full URLs, numbered from 1.',
    ],
    checks: [
      'json-ld-presence',
      'json-ld-validity',
      'json-ld-relevance',
      'faq-schema',
      'organization-same-as',
      'product-structured-data',
      'article-attribution',
      'breadcrumb-structured-data',
      'visible-facts',
      'author-byline',
      'date-markup',
      'visible-date',
    ],
  },
  {
    id: 'crawl',
    title: 'Sitemap and robots.txt',
    text: [
      agent(
        '/sitemap.xml lists the full https URL of every public page, with the date its content last changed (not the date of the build), and is updated when pages change.',
      ),
      agent('/robots.txt is plain text and lets AI bots in. Use this, with my domain:'),
      agent('{robots}'),
    ],
    checks: ['ai-bot-access', 'reachable/robots', 'findable/sitemap'],
  },
  {
    id: 'controls',
    title: 'Buttons and forms',
    text: [
      'Every button and link has a text or aria-label name, and every form field has a <label>. Each page has a clear next step, such as "Get started", "Subscribe", "Order now", "Get a quote" or "Book a call", whichever is true for the business. It is a real <a href> or <button>, not a clickable <div>.',
    ],
    checks: ['usable/form-fields', 'usable/control-names', 'usable/next-step'],
  },
];

/** What an AI builder or coding agent does last, before it says it is done. */
export const FINISH = [
  'When done, fetch each page without running JavaScript (such as with curl) and confirm that its H1, main text, title, description, canonical and JSON-LD are in the response. If you cannot do that here, say so.',
  'Then list: the pages you made, anything above you could not do and why, and every fact you still need from me.',
];

/** Signals the kit leaves out, with the reason. The test fails on one in neither place. */
export const LEFT_OUT = {
  'llms-txt-presence': 'Shown for information in Site Audit; it does not change the score.',
  'youtube-embed': 'Needs a video of your own.',
  'episode-page': 'Only for podcast and video episode pages.',
  'brand-entity': 'Set on Wikidata, not on the site.',
  'press-mentions': 'Earned outside the site.',
  'case-study-evidence': 'Needs a real customer story.',
  'first-person': 'Needs your own experience; an instruction to add it invites made-up text.',
  'author-credentials': 'Needs a real author and their background.',
  'byline-depth': 'Needs a real author page.',
  'outbound-authority-links': 'Depends on what the page claims.',
  'citation-density': 'Depends on what the page claims.',
  'statistic-density': 'Needs real numbers; an instruction to add them invites made-up ones.',
  quotations: 'Needs a real quote.',
  freshness: 'Comes with keeping the page up to date.',
  'stale-year': 'Comes with keeping the page up to date.',
  'technical-terms': 'Depends on the subject.',
  'query-coverage': 'Depends on the question the page is for.',
  'entity-coverage': 'Depends on the question the page is for.',
  length: 'A word target invites padding.',
  'info-density': 'Covered by plain, concrete writing; it has no instruction of its own.',
  'mega-page-coverage': 'Depends on the subject.',
};

/**
 * What a site builder's settings hold, in the order the checklist gives them.
 * Each site builder says where its own setting is (builders.mjs `settings`).
 */
export const SETTINGS = {
  indexing: 'Let search engines in',
  head: 'Title (15 to 65 characters) and description (80 to 160 characters), different on every page',
  canonical: 'Canonical link',
  social: 'Social image and text',
  alt: 'Alt text on every meaningful image',
  schema: 'Structured data',
  sitemap: 'Sitemap',
  robots: 'robots.txt and AI bots',
};
