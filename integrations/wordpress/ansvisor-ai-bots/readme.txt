=== Ansvisor AI Bots ===
Contributors: ansvisor
Tags: ai, seo, geo, ai bots, block editor
Requires at least: 6.0
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 0.3.0
License: MIT
License URI: https://opensource.org/licenses/MIT

Sends AI bot requests to Ansvisor's AI Traffic report, and checks drafts for AI readiness in the block editor.

== Description ==

Ansvisor is an open-source AI visibility platform: it tracks how ChatGPT, Gemini, Perplexity and Google's AI answers mention and cite a brand.

This plugin does two things:

* **AI bot requests.** When GPTBot, ClaudeBot, PerplexityBot or another AI bot Ansvisor verifies requests a page, the plugin queues the request and sends it to Ansvisor's AI Traffic report in small batches, after the page is sent.
* **AI readiness panel.** In the block editor, the Ansvisor icon opens a panel that checks the post as you write: a direct answer first, length, readability, promotional tone, an FAQ section, headings, lists, tables, alt text, statistics, authority links, an out-of-date year and first-person evidence. Each failing check says how to fix it.

The readiness checks run in your browser. Nothing leaves the site for them. With an Ansvisor API key saved, the panel also shows your brand's visibility in AI answers over the last 30 days; the draft is never sent.

== Installation ==

1. Upload the `ansvisor-ai-bots` folder to `wp-content/plugins/` and activate **Ansvisor AI Bots**.
2. For AI bot requests: in Ansvisor, open AI Traffic Analytics, choose Connect on the AI bots card, pick Any server (webhook) and create the connection. Paste its endpoint and secret in **Settings › Ansvisor AI bots**.
3. For the brand's visibility in the panel (optional): create an API key in Ansvisor under Settings › MCP & API Keys, paste it in **Settings › Ansvisor AI bots**, save, then choose the brand.

== Frequently Asked Questions ==

= Does the readiness panel send my draft anywhere? =

No. The checks run in the browser. Only with an API key saved does the site ask Ansvisor for the brand's visibility, and only that.

= Is the panel's score my Site Audit score? =

No. It is an estimate of the draft from the checks that can read it before it is published. Site Audit also checks the live page: schema, speed and AI bot access.

== Changelog ==

= 0.3.0 =
* New: Turkish translation, and a translation template (`languages/ansvisor-ai-bots.pot`) for other languages.

= 0.2.0 =
* New: AI readiness panel in the block editor, with an optional brand visibility card.

= 0.1.0 =
* Sends AI bot requests to Ansvisor's AI Traffic report.
