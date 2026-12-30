---
title: Manage drafts in the Content Library
route: /dashboard/content/library
keywords: [deleted draft, trash, restore a draft, content library, drafts, draft status, archive, export drafts, made in, open chat, from chat, content scorecard, result column, did my content work, 30 60 90 days, page gained or lost, first ai crawl, ai bot visit after publish, scroll sideways, hidden columns]
synonyms: [content list, my articles, saved pages, draft list, content performance, content report card, results after publishing]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/content-editor.mdx]
---
The **Library**, a tab of **Content** in the sidebar, lists every page you, your teammates and the Content Agent wrote or changed in Ansvisor. Click a row to open the draft in the editor.

## The tabs

Each tab shows its count:

- **All**: every draft that isn't archived.
- **In progress**: drafts being written.
- **In review**: drafts the Content Agent wrote, waiting for a person.
- **Ready**: drafts marked ready.
- **Published**: drafts marked published, by you or your CMS.
- **Archived**: drafts sent to the archive. They keep their status for when they're restored.

## Dots on pages

A dot beside a page's title says what needs a look. Its status stays as it was.

- **Red, with a !**: the page's last send to your CMS failed. It stays until a send goes through.
- **Yellow**: the page is in review.
- **Grey, pulsing**: the Content Agent is writing it.

Red and yellow are for admins and managers. Point at a dot to read why.

## Columns

The columns are Content, Type, Method (Create or Optimize), By (you, the Content Agent or a teammate), Status and Updated. Point at a date to see the day the draft was created too. A draft made outside the Content Editor says where under By: in Chat, Action Center, Agent or MCP. A draft made in your own chat has **Open chat**, and the editor shows **From chat** with its title. While the Content Agent writes a draft, its Status reads **Agent writing…**, and **Agent failed** if it couldn't finish; where your workspace has Chat, each comes with the same dot Chat shows for a run. A draft shared for client approval shows the client's latest answer, **Approved** or **Changes requested**, beside its status.

## Filters

Under the status tabs, the one shown in a white chip, each filter shows its name and choice, such as **Created: Any time**. The **Created** filter narrows the list to the last 7, 30 or 90 days, and **Made in** to one place, once drafts come from more than one. Once a page has been sent to your CMS, the **Last send** filter lists the pages by how their last send went: never sent, sending, sent, failed or published.

## A table wider than your screen

On a narrower screen, such as a laptop, the table is wider than its box and scrolls sideways. A thin scrollbar under it stays in view, and a soft fade on the right edge shows more columns are there, such as Updated and the row menu. Scroll or swipe sideways to see them. Once you do, the fade shows on the left, and it goes from the right at the table's end.

## What a page earned after it went live

On the **Published** tab, **Result** says how each page's AI citations changed: **Gained**, **No clear change**, **Lost**, **Low sample** or **Too early**. It compares the 30 days ending on day 30, 60 or 90 after publishing with the 30 days before, and shows the latest one that's ready. A result needs at least 10 citations and a change of 20% and 5 citations. A new page has nothing before it, so it shows its count, and reads Gained from 10 citations. The buttons beside **Result** filter the list.

A page with no live address, off your brand's domains, or not tracked for long enough says so instead.

## The content scorecard

Click a result to open the page's scorecard. It shows citations, prompts cited, AI visits and Google clicks at day 30, 60 and 90. Where they're measured, it adds what your kind of site counts: orders and revenue, signups and demo forms, or bookings.

A stage still to come shows the day it will be ready, and no figure. A figure that wasn't measured says so and never reads as 0. Search Console keeps limited days, so clicks can be missing for older pages. The page may not be the only reason for a change.

When a page lost citations, didn't clearly change, or still has few by day 60, **Improve** starts optimizing it from its live address.

## When AI bots first visit a page

A page that went live through Send to CMS shows a link icon beside its status. Point to it, or tab to it, to see when an AI bot first visited the page after it went live, for example "First AI crawl: GPTBot, 6 hours after it went live". It comes from the AI bot logs your brand sends in **AI Traffic**, which count only verified AI bots. Without them, the line says to connect them.

## The row menu

- **Status**: set the draft to In progress, In review, Ready or Published. Ready works like the editor's Mark ready, and Published, not offered for archived drafts, asks for the page's live address. Moving a ready or published draft back to In progress or In review opens its task again. A published one also opens the action's Publish task again and stops its Live page being measured for the action.
- **Export Word**, **Export Excel**, **Export CSV**, **Export HTML** or **Export Markdown** for that draft.
- **Send to CMS**: send the draft to your CMS, except an archived one. Admins and managers can tick several rows to send up to 25 at once.
- **Send to Archive** or **Restore**.
- **Delete**: the draft moves to **Settings › Trash** for 30 days, or until you click **Undo**. Its Action Center task stays.

Send to CMS, archiving and deleting are for admins and managers.

## Export the list

**Export**, the download icon at the right of Content's tabs beside **New content** (point at it to see its name), downloads the drafts listed, that is the current tab within the **Created** range and the **Last send** filter:

- **Export CSV** and **Export Excel**: one row per draft, with its title, status, method, page type, author, dates, page address, length and text.
- **Export Word**: one document, each draft starting on a page of its own.

## How the content was made

**Export Word** and **Export HTML** on a row end the file with a page of its own on how the content was made: the opportunity, prompts, brief, brand standards and rules behind it. The editor's **Export** lets you leave it out.

## Shopping path check for online shops

For an online shop, a mark with a cart under a draft's status shows what the last check of its shopping path found: **OK**, or how many linked products no longer sell. A draft with no shopping path, or not checked yet, has no mark. After each catalog sync, every such draft is read again. A draft needs attention when it links a product that is sold out, refused by Merchant Center or gone from your catalog; hover the mark to see the products. The **Shopping path** filter lists the drafts that need attention, are fine, or have none.

When a published page links a product that no longer sells, a **Fix** action opens in the Action Center, and **Swap in the editor** opens the draft.
