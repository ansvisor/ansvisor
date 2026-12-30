---
title: Read a site audit report
route: /dashboard/audit
keywords: [audit report, agent readiness, AI agents, Reachable, Findable, Readable, Usable, Buyable, robots.txt builder, block AI training, allow AI search bots, citations dropped, text changed, content change, breadcrumb, page title, Bing content controls, Copilot, audit score, target prompts, Aim at this page, Track, signals, audit categories, grade, readability, first person, score range, evidence level, formula, llms.txt, AI bot access, robots.txt, firewall, JavaScript, server-side rendering, AI Overviews, AI Mode, Googlebot, Mark fixed, AnsvisorBot, section length, out-of-date year, visible date, question headings, answer-first sections, facts visible, content locked in embeds, paywall, promotional tone, sameAs, organization profiles, article markup, podcast transcript, episode chapters]
synonyms: [audit results, agent readiness level, can AI agents use my site, can AI agents buy from my store, agentic commerce, robots.txt generator, block GPTBot, block AI crawlers, opt out of AI training, Google-Extended rule, lost citations after an edit, why did citations drop, page rewrite lost citations, page score, does the page answer the prompt, prompts for this page, which prompts target this page, prompt target URL, what failed, E-E-A-T score, Flesch, Ateşman, Gulpease, Flesch–Douma, Pisarek, reading score, score changed, plus or minus, score margin, word count, Japanese page too short, Chinese page too short, Thai page too short, strong evidence, likely helps, hygiene, informational, category weights, how the score is calculated, llms.txt score, GPTBot blocked, ClaudeBot blocked, PerplexityBot blocked, Cloudflare blocks AI bots, CDN blocks crawlers, WAF, client-side rendering, JS rendering, SSR, prerender, hidden content, Google AI eligibility, noindex, nosnippet, max-snippet, data-nosnippet, X-Robots-Tag, noarchive, nocache, bingbot, Microsoft Copilot, can't verify, Search Console, generative AI features, dateModified, lastmod, old year in the title, wrong year in the heading, published date, updated date, no date on the article, byline date, FAQ-style headings, headings as questions, answer first, section opening, start each section with the answer, price only in schema, structured data not on the page, schema facts, iframe, canvas, PDF as content, calculator widget, chart image, login wall, subscribe to continue, members only, gated content, hype words, salesy copy, too many exclamation marks, social profiles in schema, Wikidata link, brand entity, Wikidata item, not on Wikidata, wrong founding date, knowledge graph, official profiles, article headline, article image, publisher logo, Article schema, video transcript, timestamps, PodcastEpisode, show notes]
plan: all
updated: 2026-12-28
last_checked: 2026-12-28
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/site-audit.mdx, docs/guides/ansvisor-bot.mdx]
---
Each audit has its own report. It opens right after you run an audit, or from a row on the **Pages** tab. It scores the page out of 100, breaks the score down by category and lists every signal checked. The icons at the top re-run the audit on the same page or, for admins and managers, delete it; **Delete audit** can't be undone.

## Total score

The gauge shows the page's score out of 100 and a grade: **Good** (70 and above), **Needs work** (40 to 69) or **Poor** (below 40). When the page was audited before, a badge beside the grade shows the change since then, such as "+8 since" that audit's date. Beside it are the number of signals that **passed**, raised **warnings** or **failed**, and how many of the rubric's signals were evaluated.

## Compare with previous

Open **Compare with previous** to see which checks improved or got worse since the last comparable audit of this page. Each row shows the earlier result, then the current one. A new check says **Not checked before**. Checks that became applicable or stopped applying appear separately. Expand **Unchanged** to see checks with the same status, even if their scores moved.

The comparison uses saved results. It does not visit the page or use another audit credit. Only checks in the current report appear.

## Citations dropped after the text changed

Each audit keeps a fingerprint of the page's main text. When it differs from the page's previous audit, the text changed between the two. If AI answers then cited the page clearly less, an amber note under the score says so: the citations in the days before the previous audit, and in as many days after this one (up to 14 each). **Compare with the … audit** opens the previous report.

The note needs a drop of at least 40% and at least 5 citations, and a week of answers after this audit. A page audited once has none. The same line shows on a lost page in **Recover Lost Citations** in the Action Center, with **See the audits**. Nothing is read again for it: only your stored audits and citations.

## Categories

**Category breakdown** scores each category out of 100, with how many of its signals were evaluated:

- **Structure** (25%): whether an AI engine can parse the page, such as heading hierarchy, question headings, FAQ schema, lists and tables, alt text, and main text that is there without JavaScript.
- **Content** (25%): whether the page answers its question directly and completely, such as answer-first sections and a tone that informs rather than sells.
- **Authority** (20%): whether it reads as expert and sourced, such as author byline, citations, statistics, freshness, visible dates and out-of-date years.
- **E-E-A-T** (20%): experience, expertise and trust, such as case studies and author credentials.
- **Trust** (10%): crawl-time basics such as AI bot access, HTTPS, canonical URL, hreflang annotations, Bing content controls, main text behind a wall and meta description. **llms.txt presence** is listed here for information only.

## Your next goal

Under the category bars, a dark card names the fixes that would lift your score most, such as **Fix 3 E-E-A-T issues to reach 60**: up to three issues in one category, the biggest first, and the total score once they're fixed. **See the fixes** shows only the issues and scrolls to that category. A partial audit, or one with nothing left to fix, has no goal.

## Agent readiness

The **Agent readiness** card, under the score, shows how far an AI agent acting for one of your customers gets from this page. Reaching a level needs every level below it:

- **Reachable**: robots.txt and the page let AI assistants in.
- **Findable**: the sitemap, search settings and links lead to the page and on from it.
- **Readable**: the main text is there without JavaScript, a sign-in or an image.
- **Usable**: form fields, buttons, the next step and a contact path are clear.
- **Buyable**: price, stock, delivery, returns and the buy button can be read.

**See** opens the next level. A red check holds it; an amber one doesn't. Each has its fix.

## How agent readiness is checked

The level never changes the audit score, and blocking bots that only train AI models doesn't lower it. A level that doesn't apply is skipped: a site that sells no products is rated on four levels, not five.

When a store's page isn't a product page, Ansvisor reads one product page linked from it to check **Buyable**, and names that page. It never adds to a cart or places an order.

An audit from before this card has no level: run it again to get one. A rule Ansvisor couldn't test says so and doesn't hold the level.

## Target prompts

Under the score, **Target prompts** shows the questions people ask AI that this page should answer. **Aimed at this page · tracked** lists your tracked prompts linked to the page, or for which it's the closest page to their words. **Does the page answer it** reads the page this audit fetched: **Yes** when one section has most of the prompt's words, named by its heading; **Partly** when the page has about half of them, or they're only in the menu or footer; **No** when they aren't there. It lists the missing words, and **How to answer it** gives advice for your kind of site. **Visibility (7 days)** shows the answers naming your brand out of all answers, and fills in as tracking runs. An audit from before this feature shows **Audit again to see**.

## Track a suggestion or aim a prompt

**Suggested · not tracked yet** lists suggestions from **Prompt Suggestions** that fit the page's headings or title, or for a store its catalog labels, with **Why this page** and **Demand**: **High**, **Medium** or **Low**, compared with the other suggestions there. It's a rough guess until you track the prompt. **Track** adds one to your tracked prompts and links it to the page; it counts toward your plan's prompt limit, and when the plan is full it waits for a spot. **Aim at this page** links one of your other tracked prompts to the page. Admins and managers can track and aim; members see the lists.

## How the score is worked out

A category's score is the average of its signals, each counting the same, and the total is the weighted average of the categories. A signal that couldn't be evaluated, shown as n/a, is left out, so it never lowers the score. **Formula**, beside **Category breakdown**, shows the weights and these rules.

Most signals are read straight from the page, its robots.txt and its llms.txt. Thirteen, such as **Direct answer to query** and **Case study evidence**, are judged by an AI model that first works out what the page itself is about, so a page is never judged against a topic it isn't trying to cover. **Brand entity in Wikidata** looks your brand up in Wikidata, by its domain.

## llms.txt

**llms.txt presence** doesn't count toward the score. There's little evidence it helps: most llms.txt files are never requested by AI crawlers, and Google says it has no effect. The report still shows whether your site has one.

## Same page, same score

The AI keeps its verdict on each of its thirteen signals until the part of the page that signal reads changes, so a page audited again with no changes gets the same score. A page that changed is judged again only on the signals whose part changed.

If the AI checks can't run, the page keeps the verdicts of its last audit. A page with none, such as one audited for the first time, gets a partial score: the report says the AI checks couldn't run, and the score leaves them out and isn't compared with your other audits. A partial audit doesn't use one of your monthly audits.

## Score range

Once a page has three audits, the gauge shows its score with a range, such as **64 ± 2**: half the gap between the lowest and highest score of its last five audits. A line beside it gives those two scores. Partial audits aren't counted. Changes you made to the page count too, so after a fix that lifts the score the range stays wide until the older scores leave the last five. A page that didn't change usually shows ± 0.

The same range comes with an audit wherever else you read it: in Chat, on the audit's card under the answer, in AI assistants connected over MCP, and in a report's **Site Audit Score**, from the page's audits up to the report's end date.

## When the scoring changes

A change to how the score is worked out counts like a change to the page. Since llms.txt left the score and **Main text without JavaScript** joined it, a page's next audit can move by a point or two with no change to the page. Its range and its change badge show that move until the older scores leave the last five.

## Google AI Overviews & AI Mode eligibility

This section, below **Category breakdown**, checks Google's basics. Google can show a page in AI Overviews and AI Mode when it's indexed and may show a snippet; nothing else is needed, so its fixes never suggest llms.txt or special markup. It isn't part of the score or the signals.

- **Indexable**: the page answers 200, no noindex in a robots or googlebot meta tag or the X-Robots-Tag header, and a canonical tag pointing to the page itself or a valid page.
- **Snippet allowed**: no nosnippet; max-snippet of 0 fails and under 50 warns; no data-nosnippet over the main text.
- **Googlebot can read the page**: robots.txt lets it in, and a request as Googlebot gets the page.
- **Main text in the page's HTML**: not added by JavaScript only, or shown in images.
- **Dates agree**: the date on the page, datePublished, dateModified and the sitemap's lastmod.

## Can't verify and Mark fixed

Firewalls such as Cloudflare's often refuse a request that only claims to be Googlebot and still let the real one in. So when the request as Googlebot is refused or gets a bot check while Ansvisor's own request gets in, **Googlebot can read the page** says **Can't verify**: a warning, never a fail. Run a live test in Search Console's URL Inspection to confirm. The section also reminds you to include the site in Search Console's generative AI features setting, which no request can check.

On a failing or warning check, **Mark fixed** reads the page again right away, without using one of your monthly audits, and shows what each check says now.

## Signals

The **Signals** section lists every check by category, each with a pass, warning, fail or n/a icon and its evidence level: **Strong evidence** (studies tie it to AI citations or crawling), **Likely helps** (plausible, with weaker evidence) or **Hygiene / informational** (basic page health, or little evidence it moves AI citations). The level explains a signal; it doesn't change its weight. A check left out of the score says **Not in the score**. **Issues only** hides the passing ones. Open a signal to see:

- the **Finding**: what this audit saw on the page, when the check reports it;
- what the signal measures, and **Why** it matters to AI engines;
- the **Recommended fix** written for this page, or the general **Fix** for signals without one. Recommended fixes follow the brand's rules from **Settings › Content › Brand rules**; the score doesn't change.

## How words are counted

Several checks count the page's words: **Page length**, and **Citation density** and **Statistic density**, which are worked out per 1,000 words. Most languages put a space between words, so the words are counted at the spaces. Japanese, Chinese and Thai are written without them, so there the audit finds where each word ends in the text itself. A long article in one of these languages counts as long, as the same article would in English. The letters decide, not the language the page declares: a Japanese page marked as English is counted as Japanese, and a page in two languages has each part counted its own way. The free agent readiness check and the competitor pages the Action Center compares count the same way. Section length and Readability don't read these three languages yet.

## Section length

Under **Content**, each H2 or H3 starts a section. The heading and the introduction before the first section do not count. A section passes the length check with 50–400 words, or with more than 400 words if it includes a list or table.

The signal passes when at least 70% of sections qualify, warns at 40% to under 70%, and fails below 40%. It stays unscored with fewer than three sections or when Readability cannot count words in the page language. The evidence names the shortest and longest sections by heading so you can find passages to expand, merge or split.

## Answer-first sections

**Answer-first sections** checks that each section (an H2 or H3 and the text under it) opens with its answer, as AI engines often quote the passage right under a heading. A section does when its first block is a paragraph of 4 to 60 words, not a list, whose first sentence is a statement rather than a question. A heading with nothing under it, which only groups the ones below, isn't counted. At least 70% of sections passes, 40% to under 70% warns, and less fails. Pages with fewer than two sections show n/a. The finding names up to five sections to fix and why, such as "longer than 60 words".

## Promotional tone

**Promotional tone** counts hype words such as "best-in-class", "revolutionary" or "eşsiz", and exclamation marks, per 1,000 words of the page's own text. AI engines cite pages that inform more often than pages that sell. Quotes, customer reviews and the site's menus and footer don't count. Six or more per 1,000 words raises a warning; this check never fails. Pages under 300 words, or not in English or Turkish, show n/a. The finding names the phrases used most, so you can swap them for facts.

## Episode transcript and chapters

**Episode transcript and chapters** checks podcast and video episode pages. AI engines can't listen to audio or watch video, so they quote what the page says in text. It looks for a transcript on the page, chapters or timestamps (starting at 00:00), the speakers named at the start of their turns, and on a podcast the episode's markup with its name, date and audio file. A transcript and all but one of the rest pass. A transcript, or chapters alone, raise a warning; neither fails. Pages that only embed a video, or play an article aloud, show n/a. Ansvisor never opens the audio or video.

## Readability

**Readability** reads the page in its own language: the language the page declares, else the one its words are in. English is scored with Flesch Reading Ease: 50 to 70 passes, 30 to 49 and anything over 70 raise a warning, and under 30 fails, so a plain page is never failed for reading easily. Turkish, German, French, Spanish, Italian, Portuguese and Dutch have their own formulas, such as Ateşman or Gulpease; their easy score or more passes. Polish uses Pisarek, where lower is easier: 9 or less passes. Other languages are read by sentence and word length; Japanese, Chinese and Thai show n/a. The Content Editor scores a page the same way.

The finding shows the score with its formula and language, then its parts: words a sentence, syllables and letters a word, and words a paragraph, with about how many lines a paragraph takes on a phone.

## First-person evidence

**First-person evidence** counts the sentences told as "I" or "we": in Turkish also by their verb endings, such as "gezdik" or "düşünüyoruz". Two or more pass and one raises a warning. Quotes and stock phrases such as "Contact us" don't count. It's read in English and Turkish; pages in other languages show n/a for now.

## AI bot access

**AI bot access** checks robots.txt for GPTBot, OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot and Google-Extended, then asks the page once as each of the first five, to catch a CDN or firewall that turns them away. Open it to see each bot's answer: the page's status, such as 200 or 403, **robots.txt** when robots.txt keeps it out, or **Allowed**. Google-Extended has no crawler of its own, so only robots.txt counts for it.

A bot robots.txt keeps out, by name or with "User-agent: *", fails. A bot only your CDN or firewall refuses warns: a firewall that checks a crawler's own addresses can still let the real one in. A slow answer isn't a block. If every bot asked gets in, it passes, even when robots.txt only has "User-agent: *". If your site refuses Ansvisor's own request, robots.txt decides, and one that doesn't name the AI bots warns.

## Build robots.txt rules for AI bots

Under **AI bot access**, **Build robots.txt rules** lets you choose which AI bots may read your site, grouped as **Search bots**, **Answer fetchers** and **Training bots**. Search bots and answer fetchers help AI answers cite your pages; training bots collect text to train models. **Block training bots only** keeps the training bots out and lets the rest in.

The boxes start from what the audit saw in your robots.txt. Paste your current robots.txt to start from it instead and keep your other rules: only the AI bots' groups change. A blocked bot gets "Disallow: /"; an allowed bot keeps its own rules, else follows your "User-agent: *" rules, else gets "Allow: /". **Copy** or **Download** the result and put it at your site's root. It's built in your browser: nothing is fetched or saved.

## Let Ansvisor's own request in

Ansvisor's own request in **AI bot access**, like its other reads of your site, comes as AnsvisorBot. When your firewall or CDN turns it away, the AI bots can't be tested. The AnsvisorBot page in Ansvisor's documentation shows how to let it in through robots.txt, Cloudflare or another firewall.

## Main text without JavaScript

**Main text without JavaScript** checks how much of the page's main text is in the HTML an AI bot gets before any JavaScript runs. AI crawlers such as GPTBot, ClaudeBot and PerplexityBot don't run JavaScript, so text that only appears once it runs is text they never see. It compares the page as a browser shows it with the HTML the first AI bot let in got during **AI bot access**, so a site that prerenders pages for bots is read as the bots get it. Menus and footers don't count. 10% or less missing passes, up to 30% raises a warning, and more fails. Open it to see the share and the first passages missing. When no AI bot was let in, or the bot got a bot-protection check such as "Checking your browser" instead of the page, it shows n/a.

## Content not locked in embeds

**Content not locked in embeds** looks for main content AI crawlers can't read: a frame from another site (iframe), a drawing area (canvas), an embedded object, an image of a table or chart, or a PDF standing in for the page. Video players (YouTube, Vimeo) and anything in the header, menus or footer don't count. Under 150 words of main text beside any of these fails. Otherwise, one without a text alternative raises a warning: give it a caption, a table or a text version beside it. The finding names each element and its address.

## Authority links

**Outbound authority links** passes with links to 2 authority sites and warns at 1. Open it to see which sites counted, other sites the page links to that don't, and **What counts**: government and academic sites (.gov, .edu and their country forms, such as .gov.tr or .ac.uk), international bodies (any .int site, un.org, europa.eu…), reference and research sites, standards and the platforms' own docs (Wikipedia, doi.org, arXiv, rfc-editor.org, schema.org, developers.google.com…), major news, and the sites your brand trusts. Add those in **Settings › Content**; **Edit in Settings** takes you there.

## Out-of-date year

**Out-of-date year** looks for years in the page's title, its main heading (H1) and its social title (og:title), and compares the newest one with the year of the audit. A title such as "Best CRMs of 2024" tells readers and AI engines the page is old, even when its text was updated since. No year, this year or next year passes. Last year raises a warning, and an older year fails. A range counts as its end, so "2019–2026" is read as 2026. The year a business began, such as "since 1998" or "founded in 2005", doesn't count, in English and Turkish. The finding names the year and where it is. Review the page before you change the year.

## Visible date

**Visible date** checks that an article shows when it was published or last updated, where a reader can see it: in the byline, in a date element, or after a word such as "Updated" or "Güncellendi". AI engines read dates as text and favour recent pages, and a date kept only in the page's code is one most of them never see. A date in the first quarter of the page, at most two years old, passes. A date only further down, such as in the footer, or an older one, raises a warning; no visible date fails. Dates in English and Turkish are read, written out or as numbers. Pages that aren't articles, such as the home page or a product page, show n/a.

## Hreflang annotations

On multi-language or multi-country pages, **Hreflang annotations** checks the page's language links (hreflang) for valid language-region codes (flagging mistakes such as en-UK or english), a link back to the page itself, and an x-default fallback. Remote return links aren't fetched in a single-page audit. Single-language pages with no hreflang links show this signal as n/a.

## Bing content controls

**Bing content controls** checks the page's robots and bingbot tags, plus its X-Robots-Tag response header, for settings that keep Microsoft Copilot from quoting the page. Rules meant only for googlebot don't count here.

It passes when none of noarchive, nocache or nosnippet is set, and max-snippet isn't below 50. It warns when nocache is set (on its own or alongside noarchive), or when max-snippet is below 50. It fails when noarchive is set without nocache, or when nosnippet is set. Open the finding to see which setting was found and where it came from.

## Main text not behind a wall

**Main text not behind a wall** checks that AI engines can read the page's main text without signing in or subscribing. It looks for the page's paywall markup, wall phrases such as "subscribe to continue" or "devamını okumak için abone olun", and a password field in the main area beside little text. A login form in the header or a newsletter box doesn't count. No wall passes. A gated page that keeps at least 150 readable words above the wall raises a warning, as AI engines can quote only that part; gated main text with less fails.

## Breadcrumbs

**Breadcrumb structured data** checks the breadcrumb trail in a page's structured data, which tells AI engines where the page sits in your site. It passes when the trail has at least two items, numbered 1, 2, 3 in order, each with a name and a full address on your own site. The last item, the page itself, may leave out its address. Numbers out of order, partial addresses and addresses on another site raise a warning. A trail with fewer than two items, or an item missing its number, name or address, fails. Your home page, and a page without breadcrumb markup, show n/a, so a missing breadcrumb never lowers the score.

## Organization profile links

**Organization profile links (sameAs)** checks the company details in your site's structured data (the Organization markup, or a type such as LocalBusiness). Its sameAs list should link to the brand's official profiles elsewhere, such as Wikidata, Wikipedia, LinkedIn or Instagram. AI engines use these links to tell your brand apart from others with a similar name. Links on two or more other sites pass, one raises a warning, and none fails. Only full https:// addresses count, and links to your own site don't. The finding names common profiles that are missing. A page without Organization markup shows n/a. Ansvisor reads the links but never opens them.

## Brand entity in Wikidata

**Brand entity in Wikidata** checks whether Wikidata, the knowledge base AI engines use to tell brands apart, has an item for your brand. The item is found by your brand's domain: its official website must be on it, so a namesake never counts. With no such item the check fails and lists the items with a similar name. It warns when an item has your brand's name but another website, or when your item lacks the logo, founding date or country, or a social account your page links to. On your own pages it also compares the founding year and social accounts with the page's Organization markup, and shows each fact. The fix says what to create or correct on Wikidata, with links to Wikidata's guidelines. Ansvisor looks a brand up at most once a day and never edits Wikidata. If Wikidata can't be reached, the check shows n/a.

## Article headline, image and publisher

**Article headline, image and publisher** checks the article markup on blog posts and news pages, the fields AI engines and Google use to credit an article and show it with its title and picture. It looks for a headline of at most 110 characters, an image, and a publisher that is a company with a name. All three pass, two raise a warning, and fewer fail. A publisher logo adds to the score. The finding names what is missing, such as "no image". Dates and the author have their own checks, so this one leaves them out. Pages without article markup show n/a.

## Facts visible, not only in markup

**Facts visible, not only in markup** checks that the key facts in the page's structured data are also in the text people see: the date, the author, the company name, and on a product its price, stock status and rating. AI engines read the visible text and skip structured data, so a fact kept only there is one they never see. Prices count with or without a currency symbol or separators, and dates in English or Turkish, written out or as numbers. All facts visible passes, one missing raises a warning, and two or more, or a missing price, fail. The finding names each missing fact and its value, such as "the price 49.90".

## Question headings

**Question headings** counts the subheadings (H2 and H3) phrased as a question, such as "How do I export my data?" or "Kargo ne kadar sürer". People ask AI engines questions, and engines often quote the passage under a heading that matches one. A heading counts when it ends in a question mark, or, in English and Turkish, when it uses a question word. The page title (H1), menus and the footer don't count. Two or more question headings pass; one or none raises a warning. This check never fails, and pages with fewer than three H2s show n/a.

## Page title

**Page title tag** checks the page title in the document head, ignoring any title inside an inline graphic. It passes when there is exactly one non-empty title between 15 and 65 characters after collapsing extra spaces, and the title says more than just the site or brand name. It warns when the title is too short, too long, repeated, or matches only the site name from social metadata or organization markup. It fails when the title is missing or empty.

## Product pages

On product pages, **Product structured data** checks that Product or ProductGroup structured data includes a name, image, description, brand, an identifier such as SKU, MPN, or GTIN, offer price, currency, and availability, plus valid aggregate rating and review values when present. Other pages show this signal as n/a.

On a product page, one with Product structured data, **Product description opening** checks that the description's first 40 words, or 250 characters, name the product type and at least two key attributes, such as a measure, a material, a fit or a use. ChatGPT appears to read only about that much of a description when it matches products to a shopping question. The finding shows where the opening ends. Other pages show this signal as n/a.
