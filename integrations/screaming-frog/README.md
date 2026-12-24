# Ansvisor checks for Screaming Frog

Run Ansvisor Site Audit's deterministic AI readiness checks across a whole crawl in the [Screaming Frog SEO Spider](https://www.screamingfrog.co.uk/seo-spider/). You get one column per check, with the same pass, warn and fail verdicts Site Audit gives a page, so you can filter a crawl for pages that need work.

The pack has two parts. Use either or both:

- **[`ansvisor-ai-readiness.js`](ansvisor-ai-readiness.js)**: a Custom JavaScript snippet that runs 28 checks with Site Audit's own thresholds. It needs JavaScript rendering.
- **Custom Extraction rules** (XPath and regex, [below](#custom-extraction-rules)): raw counts for a text-only crawl, which you compare with the thresholds yourself.

[`signals.json`](signals.json) lists all 66 signals of rubric v1.5 ([`rubric.json`](../../server/src/lib/audit/rubric.json)), how each is covered and how it maps to Ansvisor's rule. Signals judged by Ansvisor's AI model, or that need a lookup outside the page, are not in the pack. Nothing here calls a model or sends data anywhere: everything runs inside Screaming Frog.

## Add the snippet

1. Turn on JavaScript rendering: **Configuration › Spider › Rendering**, set **Rendering** to **JavaScript**.
2. Open **Configuration › Custom › Custom JavaScript** and click **Add**.
3. Name it `Ansvisor`, set its type to **Extraction**, and paste the whole of [`ansvisor-ai-readiness.js`](ansvisor-ai-readiness.js) as its code. Keep the content type on `text/html`.
4. Optional: to return fewer values, list the keys you want in `ONLY` at the top of the snippet, for example `var ONLY = ['h1-quality', 'meta-description'];`.
5. Click **OK** and start the crawl. Save the snippet to your library to reuse it in later crawls.

The values appear in the **Custom JavaScript** tab, one per check, in the order of the table below. Each reads:

```
h1-quality: warn (2 H1, first 5 chars)
```

That is the signal key, the verdict (`pass`, `warn`, `fail` or `na`, for not applicable) and what the check saw on the page. To list the pages that fail a check, filter the column for, say, `h1-quality: fail`, or export the tab and filter it in a spreadsheet.

## Checks in the snippet

The **Rule** link opens the file with Ansvisor's version of the check; the key is the signal's `key` in [`rubric.json`](../../server/src/lib/audit/rubric.json), which has its full description, why it matters and how to fix it.

| Key | Signal | Category | How it maps to Ansvisor's rule | Rule |
| --- | --- | --- | --- | --- |
| `structural-depth` | Structural depth (GEO-SFE) | structure | Same rule: H1, H2 and H3 all present with no skipped level passes; two or more levels warn. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `internal-linking` | Internal linking | structure | Same rule: 5+ links to the same host pass, 1–4 warn. Each link counts, repeats too; www and bare domain are different hosts, as in Ansvisor. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `json-ld-presence` | JSON-LD presence | structure | Same rule: at least one application/ld+json block passes. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `json-ld-validity` | JSON-LD validity | structure | Same rule: every block parses and at least one node declares a schema.org @context and a @type. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `json-ld-relevance` | JSON-LD type relevance | structure | Same rule and list of high-value types (Article, Product, FAQPage, HowTo, Recipe, Review and others). | [rule](../../server/src/lib/audit/signals/structure.js) |
| `faq-schema` | FAQ schema | structure | Same rule: an FAQPage anywhere in the JSON-LD, nested ones too, with two or more questions. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `title-tag` | Page title tag | structure | Same rule: one title of 15–65 characters that is not only the site name (og:site_name or an Organization name) passes. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `h1-quality` | H1 quality | structure | Same rule: exactly one H1 of 20–70 characters passes; one or more of 10–90 characters warns. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `h2-coverage` | H2 coverage | structure | Same rule: 3+ H2 pass, 1–2 warn. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `lists` | Lists | structure | Same rule: a list with 3+ direct items passes; any list warns. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `tables` | Tables | structure | Same rule: a table with thead and tbody passes; any table warns. Browsers add tbody to every table, as Ansvisor's parser does. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `alt-text` | Alt-text | structure | Same rule: 80%+ of non-decorative images described pass, 50%+ warn. alt="", role="presentation" or "none" and aria-hidden="true" count as decorative. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `open-graph` | Open Graph metadata | structure | Same rule: og:title, og:description, og:image and og:type all present pass; some warn. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `citation-density` | Citation density | authority | Same rule: 2+ outbound links per 1,000 words pass, 1+ warn. Words are counted on the body text without scripts, styles and svg. | [rule](../../server/src/lib/audit/signals/authority.js) |
| `statistic-density` | Statistic density | authority | Same rule and pattern: 3+ numbers per 1,000 words pass, 1.5+ warn. | [rule](../../server/src/lib/audit/signals/authority.js) |
| `quotations` | Direct quotations | authority | Same rule: a blockquote or q element passes. | [rule](../../server/src/lib/audit/signals/authority.js) |
| `author-byline` | Author byline | authority | Same rule: a JSON-LD author, an author meta tag, rel="author" or a byline/author class, or "By Name" in the first 2,000 characters. | [rule](../../server/src/lib/audit/signals/authority.js) |
| `date-markup` | Date markup | authority | Same rule: a date in JSON-LD datePublished/dateModified, a time datetime attribute or article:published_time/modified_time. | [rule](../../server/src/lib/audit/signals/authority.js) |
| `freshness` | Freshness | authority | Same rule, counted from the crawl day: newest markup date within 365 days passes, within 730 warns. | [rule](../../server/src/lib/audit/signals/authority.js) |
| `length` | Page length | content | Same rule: 800–3,000 words pass; 400–799 or 3,001–5,000 warn. | [rule](../../server/src/lib/audit/signals/content.js) |
| `youtube-embed` | YouTube embed | content | Same rule: an iframe from youtube.com, youtube-nocookie.com or youtu.be passes. | [rule](../../server/src/lib/audit/signals/content.js) |
| `https` | HTTPS | trust | Same rule: HTTPS with no http:// script, stylesheet, image, iframe or source passes; HTTPS with some warns. Screaming Frog's Security tab lists mixed content too. | [rule](../../server/src/lib/audit/signals/trust.js) |
| `canonical` | Canonical URL | trust | Same rule: a link rel="canonical" with an href passes. Screaming Frog's Canonicals tab also checks where it points. | [rule](../../server/src/lib/audit/signals/trust.js) |
| `viewport` | Viewport meta | trust | Same rule: a viewport meta tag passes. | [rule](../../server/src/lib/audit/signals/trust.js) |
| `twitter-card` | Twitter card | trust | Same rule: twitter:card and twitter:image pass; the card alone warns. | [rule](../../server/src/lib/audit/signals/trust.js) |
| `meta-description` | Meta description | trust | Same rule: 80–160 characters pass; any other length warns. | [rule](../../server/src/lib/audit/signals/trust.js) |
| `privacy-terms` | Privacy + terms | eeat | Same rule: links whose address or text say privacy and terms (or conditions, tos) pass; one of them warns. | [rule](../../server/src/lib/audit/signals/eeat.js) |
| `contact-info` | Contact info | eeat | Same rule: a mailto: or tel: link, a contact/iletişim/kontakt link or an email address in the text passes. | [rule](../../server/src/lib/audit/signals/eeat.js) |

## Checks Screaming Frog already reports

| Key | Signal | Category | Where to read it | Rule |
| --- | --- | --- | --- | --- |
| `page-weight` | Page weight | structure | Use the Size column of the Internal tab, the HTML document in bytes: over 500 KB (512,000 bytes) warns, over 1 MB (1,048,576 bytes) fails. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `no-js-content` | Main text without JavaScript | structure | Crawl with JavaScript rendering and read the JavaScript tab, which compares the raw HTML with the rendered page. Ansvisor compares the HTML an AI bot gets with the rendered page; a large share of text added by JavaScript is what it flags. | [rule](../../server/src/lib/audit/signals/structure.js) |
| `hreflang` | Hreflang annotations | trust | Use Screaming Frog's Hreflang tab (with Crawl and Store hreflang on): it checks codes, return links and x-default, as Ansvisor does. | [rule](../../server/src/lib/audit/signals/trust.js) |

## Differences from Site Audit

- **Rendered page.** The snippet reads the page after JavaScript runs. Site Audit reads the HTML as fetched, without running JavaScript, as most AI crawlers do. On a page that builds its content with JavaScript, the snippet can pass checks Site Audit fails; the **Main text without JavaScript** signal is about that gap. The extraction rules below read the raw HTML in a text-only crawl, as Site Audit does.
- **Crawl day.** **Freshness** counts from the day of the crawl.
- **One page at a time.** Site Audit also reads robots.txt and llms.txt and fetches the page as each AI bot. Those checks are not in the pack.

## Custom Extraction rules

For a text-only crawl, add these under **Configuration › Custom › Custom Extraction**. For each, pick the type, paste the expression and choose the extract option shown; `count()` and `string()` need **Function Value**. Each gives a number or a value, and **Reading** says how Site Audit's rule turns it into a verdict.

| Name | Key | Type | Expression | Extract | Reading |
| --- | --- | --- | --- | --- | --- |
| JSON-LD blocks | `json-ld-presence` | XPath | `count(//script[@type='application/ld+json'])` | Function Value | 1 or more passes. |
| JSON-LD types | `json-ld-relevance` | Regex | `"@type"\s*:\s*"([^"]+)"` | Regex | Article, Product, FAQPage, HowTo, Recipe, Review, QAPage, Event or SoftwareApplication passes; other types warn. |
| FAQPage | `faq-schema` | Regex | `"@type"\s*:\s*"FAQPage"` | Regex | A match, with 2 or more questions in the FAQ, passes. |
| H1 count | `h1-quality` | XPath | `count(//h1)` | Function Value | Exactly 1, of 20–70 characters (Screaming Frog's H1 tab gives the length), passes. |
| H2 count | `h2-coverage` | XPath | `count(//h2)` | Function Value | 3 or more pass, 1–2 warn. |
| H3 count | `structural-depth` | XPath | `count(//h3)` | Function Value | With an H1 and H2s, 1 or more H3 is the nesting the rule wants. |
| Lists with 3+ items | `lists` | XPath | `count(//ul[count(li)>=3] \| //ol[count(li)>=3])` | Function Value | 1 or more passes. |
| Tables with thead and tbody | `tables` | XPath | `count(//table[.//thead and .//tbody])` | Function Value | 1 or more passes. The raw HTML has no tbody unless the page writes one, so this can read lower than the snippet. |
| Images | `alt-text` | XPath | `count(//img)` | Function Value | The denominator, with Decorative images taken off. |
| Images with alt text | `alt-text` | XPath | `count(//img[normalize-space(@alt)!=''])` | Function Value | Divided by Images minus Decorative images: 80% or more passes, 50% warns. |
| Decorative images | `alt-text` | XPath | `count(//img[normalize-space(@alt)='' and (@alt or @role='presentation' or @role='none' or @aria-hidden='true')])` | Function Value | Left out of the share. Role and aria-hidden are matched in lower case only. |
| Open Graph tags | `open-graph` | XPath | `count(//meta[@property='og:title' or @property='og:description' or @property='og:image' or @property='og:type'][normalize-space(@content)!=''])` | Function Value | 4 passes, 1–3 warn. A repeated tag counts twice. |
| Quotations | `quotations` | XPath | `count(//blockquote \| //q)` | Function Value | 1 or more passes. |
| Author meta | `author-byline` | XPath | `string(//meta[@name='author']/@content)` | Function Value | Any value passes; so does a JSON-LD author, rel="author" or a byline. |
| Date markup | `date-markup` | XPath | `count(//time[@datetime] \| //meta[@property='article:published_time' or @property='article:modified_time'])` | Function Value | 1 or more passes; so does a JSON-LD date (next rule). |
| JSON-LD dates | `date-markup` | Regex | `"date(?:Published\|Modified)"\s*:\s*"([^"]+)"` | Regex | A date passes date markup; the newest within 365 days passes freshness. |
| YouTube embeds | `youtube-embed` | XPath | `count(//iframe[contains(@src,'youtube.com') or contains(@src,'youtube-nocookie.com') or contains(@src,'youtu.be')])` | Function Value | 1 or more passes. |
| Viewport | `viewport` | XPath | `count(//meta[@name='viewport'][normalize-space(@content)!=''])` | Function Value | 1 or more passes. |
| Twitter card | `twitter-card` | XPath | `string(//meta[@name='twitter:card']/@content)` | Function Value | A value with a twitter:image passes; without one warns. |
| Twitter image | `twitter-card` | XPath | `string(//meta[@name='twitter:image']/@content)` | Function Value | Needed with the card to pass. |
| Mailto and tel links | `contact-info` | XPath | `count(//a[starts-with(@href,'mailto:') or starts-with(@href,'tel:')])` | Function Value | 1 or more passes; so does a contact link or an email address in the text. |

Screaming Frog's own tabs already give the page title, meta description, H1 and canonical with their lengths, so they have no rule here: use **Page Titles** (15–65 characters pass), **Meta Description** (80–160 pass), **H1** (exactly one of 20–70 passes) and **Canonicals**.

## Signals not in the pack

| Key | Signal | Why |
| --- | --- | --- |
| `embedded-main-content` | Content not locked in embeds | Needs Ansvisor's main-content detection to find iframes, canvas and images that hold the main text. |
| `visible-facts` | Facts visible, not only in markup | Compares each JSON-LD fact with the visible text using Ansvisor's fact matching; too large for a snippet. |
| `product-structured-data` | Product structured data | Checks many Product, Offer and rating fields; use Screaming Frog's Structured Data tab with Google validation for a close match. |
| `organization-same-as` | Organization profile links (sameAs) | Checks sameAs profile links on the home page Organization; use the Structured Data tab. |
| `article-attribution` | Article headline, image and publisher | Checks Article headline, image and publisher fields; use the Structured Data tab with Google validation. |
| `breadcrumb-structured-data` | Breadcrumb structured data | Checks BreadcrumbList items against the page URL; use the Structured Data tab. |
| `question-headings` | Question headings | Needs Ansvisor's language detection and question patterns for English and Turkish. |
| `outbound-authority-links` | Outbound authority links | Needs Ansvisor's list of authority domains and the brand's trusted sources. |
| `stale-year` | Out-of-date year | Reads years in the text with Ansvisor's language-aware patterns and exceptions. |
| `visible-date` | Visible date | Matches visible dates in several languages against the markup dates. |
| `technical-terms` | Technical term density | Judged by Ansvisor's AI model. |
| `direct-answer` | Direct answer to query | Judged by Ansvisor's AI model. |
| `bluf-answer` | BLUF (Bottom Line Up Front) | Judged by Ansvisor's AI model. |
| `query-coverage` | Query token coverage | Judged by Ansvisor's AI model. |
| `entity-coverage` | Entity coverage | Judged by Ansvisor's AI model. |
| `readability` | Readability | Needs Ansvisor's main-content and sentence detection and per-language reading formulas. |
| `section-length` | Section length | Needs Ansvisor's section detection. |
| `section-answers` | Answer-first sections | Needs Ansvisor's section detection and answer patterns. |
| `promotional-tone` | Promotional tone | Needs Ansvisor's per-language phrase lists. |
| `info-density` | Information density | Judged by Ansvisor's AI model. |
| `mega-page-coverage` | Mega-page coverage | Judged by Ansvisor's AI model. |
| `episode-page` | Episode transcript and chapters | Needs Ansvisor's transcript and chapter detection. |
| `product-description-opening` | Product description opening | Needs Ansvisor's product type and attribute matching. |
| `sub-query-coverage` | Sub-query coverage | Judged by Ansvisor's AI model. |
| `definitions` | In-line definitions | Judged by Ansvisor's AI model. |
| `ai-bot-access` | AI bot access | Reads robots.txt and fetches the page as each AI bot. In Screaming Frog, crawl once per bot user agent with robots.txt respected to see what each one is blocked from. |
| `llms-txt-presence` | llms.txt presence | A site file, not a page check: open /llms.txt once. Informational, not scored. |
| `bing-content-controls` | Bing content controls | Reads robots meta and X-Robots-Tag directives for Bing with Ansvisor's rules; the Directives tab shows the raw values. |
| `gated-content` | Main text not behind a wall | Needs Ansvisor's per-language paywall phrases and main-content detection. |
| `first-person` | First-person evidence | Needs Ansvisor's sentence detection and English and Turkish first-person patterns. |
| `case-study-evidence` | Case study evidence | Judged by Ansvisor's AI model. |
| `author-credentials` | Author credentials | Judged by Ansvisor's AI model. |
| `byline-depth` | Byline depth | Judged by Ansvisor's AI model. |
| `brand-entity` | Brand entity in Wikidata | Looks the brand up in Wikidata. |
| `press-mentions` | Press mentions | Judged by Ansvisor's AI model. |

For these, and for an AI-judged score of every page, run [Site Audit](https://www.ansvisor.com/) in Ansvisor, or the free offline checks in [`@ansvisor/audit`](../../packages/audit/README.md).

## Tested on

On 24 December 2026, the snippet ran on the HTML of three public pages (MDN's `<table>` reference, Wikipedia's Coffee article and ansvisor.com's home page) and gave the same verdict as [`@ansvisor/audit`](../../packages/audit/README.md) on all 28 checks of each. It runs in the test above on every change. It was written for the Custom JavaScript and Custom Extraction features of Screaming Frog SEO Spider 20 and later; if a crawl in your version shows something different, please [open an issue](https://github.com/ansvisor/ansvisor/issues).

## Keeping the pack in sync

[`server/src/lib/audit/screaming-frog-pack.test.js`](../../server/src/lib/audit/screaming-frog-pack.test.js) runs the snippet on test pages and checks it gives Site Audit's verdict on every covered signal. It also fails when the rubric version changes, when a signal is added or removed, or when the rule of a covered signal changes (its `ruleHash` in `signals.json`). When it fails, update the snippet, the extraction rules and this README to match the new rule, then update `signals.json`.
