---
title: Run audit checks in Screaming Frog
route: /dashboard/audit
keywords: [Screaming Frog, crawl, custom extraction, custom JavaScript, whole site, AI readiness]
synonyms: [SEO Spider, audit every page, crawl my site, bulk check, check all pages]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/screaming-frog.mdx]
---
Ansvisor has a free pack for the Screaming Frog SEO Spider that runs 28 of Site Audit's checks on every page of a crawl, with the same thresholds and the same pass, warn and fail verdicts. It suits a first look at a whole site before you audit its key pages in Ansvisor. The pack runs inside Screaming Frog: it uses no AI and sends nothing to Ansvisor.

## Set it up

1. In Screaming Frog, turn on JavaScript rendering in the spider's rendering settings.
2. Add a Custom JavaScript snippet of the Extraction type and paste Ansvisor's snippet, from the Screaming Frog guide in the Ansvisor documentation.
3. Crawl the site. Each check is a value such as **h1-quality: fail**, so you can filter for the pages that fail it.

A text-only crawl can use the pack's extraction rules instead, which give raw counts such as the number of H2s.

## What it covers

Headings, structured data, FAQ markup, the title, lists, tables, alt text, Open Graph and Twitter tags, links, numbers, quotations, the author byline, dates, page length, HTTPS, the canonical, the viewport, the meta description, privacy and terms links and contact details.

The 13 checks judged by AI, the Wikidata lookup, robots.txt, llms.txt and the test as each AI bot run only in Site Audit. Screaming Frog reads the page after its scripts run, while Site Audit reads it as AI crawlers get it, so a page built by scripts can pass there and fail here.
