---
title: AI traffic by page and Google search
route: /dashboard/traffic
keywords: [no ai traffic, cited not clicked, broken ai links, untracked google searches, untracked google queries, own brand name search, showing the last 28 days, pages]
synonyms: [pages without ai visits, 404 from ai, redirect suggestions, ai taking google clicks]
plan: all
updated: 2026-12-28
last_checked: 2026-11-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/ai-traffic-analytics.mdx]
---
The **Pages** tab of **AI Traffic & Revenue** answers which pages get AI visits, which don't, and why: **Top Landing Pages**, then the pages by status. The **Google Search** tab's Search Console tables show whether AI is changing your Google traffic.

## The Pages tabs

- **No AI traffic**: pages with traffic in Google Analytics or in your sitemap that got no AI visit, most valuable first. **AI visibility** says why: **Cited**, **Not cited** or **No prompt**.
- **Cited, not clicked**: pages AI answers cited at least 20 times in the range that got no AI visit.
- **Traffic, no prompt**: pages AI assistants sent visitors to that no tracked prompt's answer cited.
- **Broken AI links**: pages AI visitors landed on that don't exist.
- **All pages**: every page with AI visits, citations, traffic or a sitemap entry in the range.

When Google Analytics runs inside a Shopify custom pixel, it reports the pixel's own long address (`/web-pixels@…/sandbox/modern/…`). Ansvisor reads it as the page the visitor was on, and adds both together. This also covers days already stored.

## Next steps from a page

Rows carry their next step: **Audit page** for a page AI cites or a prompt targets, **Add prompts** for one no prompt points to.

On **No AI traffic** and **Cited, not clicked**, each row's **…** menu also has **Send to Action Center**, **Add prompts** and **Suggest content**. Under the list, **Audit N cited pages** (or **Audit N pages**) starts Site Audits for the pages shown, and **Send to Action Center** sends them as one action. Only admins and managers can add prompts or suggest content.

## Add prompts for a page

**Add prompts** suggests questions people ask AI assistants that the page answers, including ones from its Search Console queries, and lets you add your own. The prompts you track from it point to the page, so their answers show whether AI cites it. Each one uses one of your plan's prompt locations.

## Fix broken AI links

**Broken AI links** shows what the visitor got: **Not found (404)**, **Gone (410)**, **Shows a not-found page (200)** for a site that shows its own not-found page, or **Page title says not found** where the browser reports no status.

Each comes with a suggested **Redirect to**: a **Similar page**, **The page above it** or the **Home page**. Addresses with a query string get no suggestion. With the tab open, the Excel and CSV buttons export the redirect list. Add the tracking snippet to your 404 page too, so these visits are seen.

## Google Search: 28 days or more

Google reports searches about two days late, so a day or a week would be nearly empty. With 24h, 7d or a shorter custom range, the **Google Search** tab reads the last 28 days Google has reported instead, and says **Showing the last 28 days** on top. Its exports and card pictures use the same days, and so does the number of untracked searches under **Key figures** on **Overview**. The other tabs keep the range you picked.

## Is AI taking Google clicks?

With Search Console connected, **Is AI taking Google clicks?** lists pages whose impressions rose 15% or more while their click-through rate fell 20% or more, among pages with at least 100 impressions in the period before. An AI Overview may be answering in place of the click. **Positions** shows whether you're cited for a tracked prompt about the page; **Add prompts** appears when none is about it yet.

## Untracked Google searches

**Untracked Google searches** lists Search Console searches with clicks that no tracked prompt covers, most clicked first. **Track** adds one as a prompt; with two or more listed, **Track both** or **Track these 10** adds the ones listed, not every search in the export. Each uses one of your plan's prompt locations: a line beside the button says how many it uses, and how many wait when they don't all fit. Those are still added, saved **Waiting · plan full**. Admins and managers can track searches.

## Your brand's own name in Google searches

Searches that are only your brand's name or web address are left out of the list, its export and the count under **Key figures**. Longer searches that contain the name, such as "acme pricing", stay. Misspellings stay too, because a near name can belong to someone else. To leave one out, add it to **Other names** in **Settings › General**; answers that use it then count as naming your brand.
