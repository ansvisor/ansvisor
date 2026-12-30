---
title: Use the Content plan
route: /dashboard/content/plan
keywords: [content plan, priority list, priority score, create optimize protect, losing ground, board view, draft status, shopping opportunities tab, filters, preview, bulk hide, select rows, bulk create, draft queue, create several drafts]
synonyms: [what to write next, content roadmap, content priorities, editorial plan, kanban]
plan: all
updated: 2026-12-28
last_checked: 2026-12-28
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/content-editor.mdx]
---
The **Content plan**, the **Plan** tab of **Content** in the sidebar, ranks what to create, optimize or protect next. The page keeps its line under the **Content** title. It covers the last 7, 30 or 90 days: pick **7**, **30** or **90 days** at the top right of the list's white card.

## Filter by what to do

At the top of the list's white card, under **Priority list** and the **List | Board** switch, four small filters show how many rows each holds. The **(i)** beside them says what each means:

- **Create**: new pages AI needs, that is open opportunities with no page on your site yet.
- **Optimize**: pages losing ground, and opportunities to improve a page you already have.
- **Protect**: your top pages, cited at least five times in the period and not losing ground, up to five, and opportunities to defend a page.
- **Priority**: rows your team marked as a priority.

Click one to filter the list to it, and click it again to clear the filter. The rows scroll inside the card, so the tabs, the switch, the days and these filters stay in view as you go down the list.

## When a page is losing ground

A page is losing ground when it is cited at least 20% less per tracked answer than in the period before, from at least three citations. Because the comparison is per tracked answer, a week with fewer runs, or prompts added or removed, doesn't move a page. If tracking began during the earlier period, a note above the list says so.

## The priority list

Each row shows the **Priority Score**; the **Page**, with its title, page type and path, or **New page**; the **Action**: Create, Optimize or Protect; **Why** it's listed, tagged with where that comes from (**Opportunity**, **Citations** or **Protect**); and **Who** is on it: you, the Agent, a teammate or the person it's assigned to.

The row's button, **Create**, **Optimize** or **View**, opens New content on that row, and **Open draft** opens the draft already being written. Rows marked as a priority come first, the rest by score. The list shows up to 50 rows.

## See the plan as a board

The **List | Board** switch, beside **Priority list**, opens **Board**: the same rows in one column per step of their draft, **Not started**, **In progress**, **In review** and **Ready**, each with its count. A column keeps the list's order and number and shows 20 rows; **Show more** adds the next ones. A published draft leaves the plan. Its columns sit in one row, their titles in view as you scroll down; scroll sideways when they don't fit.

A card shows the row's Priority Score, page, action and why, who is on it and its button, **Create**, **Optimize**, **View** or **Open draft**. Its **…** menu is the row menu. A card moves by itself as its draft does: send it for review and mark it ready in the Editor.

The four filters, the page-type mix and the period filter the board as they do the list. The address keeps the view.

## In a new brand's first week

While a new brand's opportunities are a **Preview**, ranked on demand before a week of AI answers is in, their rows carry the gray **Preview** mark, on the list and the board, and the note from **Opportunities**, such as **Preview · 2/7 days**, sits above the priority list. Once the ranking firms up with your own visibility, the note says **Firm · 7 days of answers** for a week and names the biggest move. You can start a preview row at any time.

## Dots on rows

Once a row has a draft, a dot beside its title can say what needs a look:

- **Red, with a !**: the draft's last send to your CMS failed.
- **Yellow**: the draft is in review, or its task is due this week and the draft isn't started.
- **Grey, pulsing**: the Content Agent is writing it.

Red and yellow are for admins and managers. Point at a dot to read why.

## How the Priority Score works

The score runs from 0 to 100 and is built from four factors:

- **Severity**: how urgent the row is. A page losing citations counts most, then a new page AI needs, a page to improve and a page to protect.
- **Opportunity**: the score of the content opportunity behind the row.
- **Page value**: the page's AI visits and, with conversions on, the conversions from AI journeys through it.
- **Citations**: how often AI answers cited the page.

A row without an opportunity, a new page, or a brand with no AI traffic data counts as neutral, not zero. Hover the score to see **How this score is worked out**. Only a page losing citations can reach critical.

## The row menu

- **Assign to…**: for a row with a draft, pick a teammate and the draft goes to the Action Center as their task. For a row without one, New content opens with **Team** chosen.
- **Mark as priority** or **Remove priority**: the row moves to the top of the list, tagged **Priority**. **Send to Plan** on an opportunity does the same.
- **Hide from the plan**: the row leaves the list and the counts. Undo it from the message that appears, or later from the hidden rows under the list, with **Show again**.

Only admins and managers can mark priorities and hide rows.

## Work on several rows at once

On the list, admins and managers have a box at the start of each row, and one at the top that picks every row shown. A bar at the bottom says how many are selected:

- **Create**: has the Content Agent write their drafts, one after another. See below.
- **Hide**: hides them together after asking once, as **Hide from the plan** does for one row. Undo it from the message that appears, or with **Show again** under the list.
- **Clear**: unpicks them all.

Only the rows the filters show count. The board has no boxes.

## Create several drafts at once

Pick rows on the list and click **Create** in the bar. The dialog lists the drafts to be made and, on a plan with AI usage, about how many the usage left is enough for. Rows on existing pages are left out: optimize those from their own buttons.

The drafts are written one at a time, in the list's order, and go on if you close the page. Each row says where it stands:

- **Waiting**: **Cancel** takes it out of the line. **Cancel waiting**, above the list, takes out all of them.
- **Writing**: the Content Agent is on it.
- **Draft ready**: it's in review. Click **Open draft**.
- **Failed**: the others go on. Open the draft, or pick the row again.
- **Stopped**: AI usage ran out or the plan ended first. Nothing is charged for it, and you can pick the row again.

## What AI cites in your topics

A line above the list shows what visitors from AI assistants did on your site in the period: visits and, with Google Analytics connected, key events, orders and revenue.

Under **What AI cites in your topics**, click **Show**. For each page type, it compares the share of AI citations that go to that type with its share of your own cited pages. A type AI cites 10 points or more beyond your own mix is marked as a **Gap**. Click a row to filter the priority list to that page type; click it again, or **Clear**, to remove the filter. The page types follow your brand's **Site type** in the brand settings.

## Shopping opportunities

For an online shop whose product catalog, in **Settings › Integrations**, has categories, a **Shopping opportunities** tab sits beside **Priority list**, which opens first. Its **(i)** says what it holds, and the catalog's size shows at the right. It lists two kinds of rows:

- **Buying guide · New**: a category with at least three products in stock that no page of yours guides shoppers to yet. **Create** starts a buying guide draft and opens it in the editor.
- **Existing post · Fix**: a published post that links a product that no longer sells, or misses some of its category pages. **Optimize** opens it in the editor.
