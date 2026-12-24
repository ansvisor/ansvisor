# Ansvisor AI Bots for WordPress

A small WordPress plugin that does two things:

- It sends the AI bot requests a WordPress site answers to Ansvisor's AI Traffic report, for sites without Cloudflare, Vercel, Fastly, Netlify or access to their server logs.
- It adds an **Ansvisor AI readiness** panel to the block editor, which checks the post being written against Site Audit's content rules as you type.

## How it works

- On each request, after the page is sent, the plugin checks the user agent against the AI bots Ansvisor verifies (GPTBot, ClaudeBot, PerplexityBot and the rest of `server/src/lib/ai-bots.json`). Other requests are left alone.
- A bot request is queued in a WordPress option. Once the queue holds 50 requests, or its oldest is a minute old, the plugin posts it to `/bots/ingest` as JSON in the **Any server (webhook)** format, with the connection's secret as a bearer token.
- The post is sent after the response is finished (`fastcgi_finish_request()` where PHP-FPM has it) and without waiting for an answer. A batch that fails is dropped, never retried during a page load.
- Ansvisor still verifies every request: the user agent must name a bot and the IP must be in that bot's published ranges.

## Setup

1. In Ansvisor, open **AI Traffic Analytics**, choose **Connect** on the **AI bots** card, pick **Any server (webhook)** and create the connection. Copy the endpoint and the secret (`abot_…`).
2. Copy the `ansvisor-ai-bots` folder to `wp-content/plugins/` (or upload it as a zip) and activate **Ansvisor AI Bots**.
3. In WordPress, open **Settings › Ansvisor AI bots** and paste the endpoint and the secret.
4. If the site is behind a proxy or CDN, choose the header that carries the visitor's IP (for example `CF-Connecting-IP`), so the bot's IP can be verified.

A self-hosted Ansvisor works the same way: use its own API address as the endpoint.

## Limits

Requests served from a page cache or a CDN in front of WordPress never reach PHP, so the plugin can't see them. Use that cache's or CDN's own sender when it has one.

## AI readiness panel (block editor)

Open a post in the block editor and choose the Ansvisor icon in the top bar (or **Options › Ansvisor AI readiness**). The panel shows:

- a score from 0 to 100 for the draft, and one per group (Content, Structure, Authority, E-E-A-T), weighted as Site Audit weights them;
- each check that fails, with a one-line fix and, where it helps, a link to the block (the first paragraph, an image without alt text);
- with an API key saved, the brand's visibility in AI answers over the last 30 days and its change from the 30 days before.

The draft is checked in the browser, about a second after you stop typing. There is no model call and no request for the checks: **nothing leaves the site unless an API key is saved**, and even then only the brand's visibility is read. The draft is never sent.

The 14 checks mirror Site Audit's signals, with the same keys and pass marks (`assets/readiness-checks.js` links each to its source in `server/src/lib/audit/signals/`): direct answer, page length, readability, promotional tone, FAQ section, H2 coverage, question headings, lists, tables, alt text, statistics, authority links, out-of-date year and first-person evidence. Three read the draft rather than the audit's own way:

- **Direct answer** and **FAQ section** are judged by a model in the audit. The panel reads the first block (a 4–60 word paragraph that isn't a question, as Site Audit reads a section's opening) and looks for an FAQ heading or two or more Details blocks.
- **Alt text**: the image block saves `alt=""` until someone writes one, which the live audit reads as a decorative image. The panel counts it as missing.

Checks that need the published page (schema, speed, AI bot access, canonical tags) stay in Site Audit. The score is an estimate of the draft, not the audit's score.

### Show your brand's visibility (optional)

1. In Ansvisor, open **Settings › MCP & API Keys** and create an API key (`ans_…`).
2. In WordPress, open **Settings › Ansvisor AI bots**, paste the key under **AI readiness panel** and save.
3. Choose the brand and save again. For a self-hosted Ansvisor, set **Ansvisor address** to its web app address first.

The key stays in WordPress: the panel asks the site's own REST route (`/wp-json/ansvisor/v1/visibility`, for people who can edit posts), which calls the Metrics API's `visibility-summary` and keeps the answer for an hour.

## Translations

The settings page and the readiness panel follow the site's language (**Settings › General › Site Language**, or a person's own language in their profile). The plugin ships in English and Turkish.

The files are in `ansvisor-ai-bots/languages/`:

- `ansvisor-ai-bots.pot`: the template, with every string from the PHP file and `assets/*.js`;
- `ansvisor-ai-bots-{locale}.po`: one language's translations, the only file to edit by hand;
- `ansvisor-ai-bots-{locale}.mo` and `ansvisor-ai-bots-{locale}-{hash}.json`: compiled from the `.po`, for PHP and for the panel's JavaScript.

All of them come from one script that needs only Node (no WP-CLI or gettext):

```bash
node integrations/wordpress/i18n.mjs
```

It reads the source, rewrites the template, adds new strings to each `.po` (untranslated) and drops removed ones, then compiles the `.mo` and JSON files. Run it after changing any string, and commit what it writes. CI runs `node integrations/wordpress/i18n.mjs --check` (in `server/src/lib/wordpress-plugin-i18n.test.js`) and fails if a file is out of date.

To add a language:

1. Copy the header of `ansvisor-ai-bots-tr_TR.po` to `ansvisor-ai-bots-{locale}.po` (for example `de_DE`), and set `Language` and `Plural-Forms` for that language.
2. Run the script: it fills the file with every string.
3. Translate each `msgstr`, keeping placeholders such as `%d`, `%s` and `%1$d`, and run the script again.

Strings must be constant in the source (`__( 'Text', 'ansvisor-ai-bots' )`, never a variable), or the script stops with the line to fix.
