---
title: Site Audit scores, opportunities and pages
route: /dashboard/audit
keywords: [site trust, author pages, about page, contact page, editorial policy, site score, pages audited, audit opportunities, audit issues, issues tab, overview tab, audited pages, score over time, category breakdown, critical issues, first score, current score, not audited, audit coverage, score range, work status, page work status, to do, in progress, done, pages board, board view, kanban]
synonyms: [audit overview, audit history, which pages to audit, audit priority, mark page fixed, track page fixes, audit board, pages by status]
plan: all
updated: 2026-12-10
last_checked: 2026-12-10
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/site-audit.mdx]
---
The **Site Audit** page has three tabs. **Overview** sums up your audits: a status line, four cards, **Score over time** and **Category breakdown**. **Pages** lists every page you audited, and **Issues** lists the pages worth auditing or fixing next, the list once called Opportunities. Each tab has its own address, so a reload or a shared link opens the same tab.

The page opens in one go: until its numbers are in, grey placeholders hold the place of the status line, the chart and the lists, so nothing moves when they fill in.

## Status line

The status line under **Run Audit**, on a dark card with the run's news, sums up the last auto-audit: its date, its pages, its critical issues in red, and the next run with how many pages. **View issues →** opens the **Issues** tab, and **View pages** the **Pages** tab. When a run couldn't audit any of its pages, the line says so in red, with **How to let Ansvisor in**, instead of counting zero pages. Once you dismiss a run, the line says when the next auto-audit runs, or that it's off.

## Cards

The first three cards and **Score over time** count the same pages: your site's, as your sitemap, Google Analytics and AI citations list them, less those you exclude.

- **Site score**: the average score of each of those pages' latest audit, and its change from each page's previous audit.
- **Pages audited**: how many of them have an audit, how many were never audited, and how many weren't in the last 90 days. **See the … not audited** opens those in Issues.
- **Authority · E-E-A-T**: those two category scores averaged over your pages, and the signals that fail or warn on the most pages.
- **Audits this month**: audits left this billing month, with the share auto-audit keeps for its next runs.

## Dots on the status line and Issues

The status line and the **Issues** tab can carry a dot:

- **Auto-audit**: grey while a scheduled audit runs; green when one finished since your last visit, with a summary such as **Score 72 → 78 · 3 issues fixed**; red when the latest run found a critical issue the run before didn't (AI crawlers blocked, broken structured data, a canonical or noindex problem), or couldn't reach your site; yellow while auto-audit is off or paused by your plan, with **Set up**.
- **Issues**: yellow for pages to fix audited since you last opened the tab; green when a later audit confirmed fixes.

Red and yellow are for admins and managers.

## Score over time

**Score over time** charts your site score, the average of each page's latest audit on your primary domain, one point a day, over 7d, 30d, 90d or All, picked at the right of the tabs. Its latest point is the site score on the first card, and **Category breakdown** beside it scores the same pages in each of the five categories, out of 100. Scores and their bars are dark, and turn red only under 40, so a weak spot stands out. The chart needs audits on at least two days.

## Site trust

With the Content Editor's Quality on, a **Site trust** card reads five things on your site: an About page, a Contact page, an editorial policy, Organization schema on the home page and a page for each author. It counts toward Quality's Trust, not the audit score.

A missing page comes with the address to add it at, in your site's language: **/hakkimizda**, **/iletisim** and **/yayin-ilkeleri** on a Turkish site, **/about**, **/contact** and **/editorial-policy** on an English one.

A check your site's bot protection turned away says **blocked**, with **Let AnsvisorBot in**.

Author pages are checked for the brand's own authors: the ones its pages are by and its default author. A brand with none says **No authors set for this brand**, with a link to **Settings › Authors**, and isn't scored on it: the card is out of 4 instead of 5.

## Why a page is in Issues

The **Issues** tab is an inbox of pages worth auditing next. Its count turns red while the latest auto-audit found critical issues. Each row shows a **Priority** from 0 to 100, the page, **Why** it's listed, its **AI visits** over the last 30 days and its **Last audit**. A page is listed when:

- **No AI traffic**: it ranks high on your site in Google Analytics but gets no visitors from AI engines. **Targeted, not cited** adds that a tracked prompt points at it and no AI answer cites it;
- a competitor is cited on prompts where you never are, and this is your closest page;
- it was **Never audited**, or not in the last 90 days.

AI visits need Google Analytics or the tracking snippet.

Chips above the list show one reason at a time: **All**, **Not audited**, **No AI traffic** or **Competitor cited**, each with its count.

## Priority and templates

The priority multiplies the page's value to the business, the size of the opportunity and how easy it is to fix, meaning how close its last score is to passing. Hover the number to see the three parts.

Pages built from one template, such as every post of a blog, share most of their gaps. When at least two-thirds of a template's audited pages fail or warn on the same signals, the template gets one row: **Fix once, applies to** its pages. Auditing it audits the template's pages that have no audit yet.

## Select, pin or exclude

Select rows to **Audit selected**, to **Pin** them, so they always come first, or to **Exclude** them. Excluded pages are listed under the table, where **Restore** puts them back.

Pins and exclusions hold for the whole brand, so only admins and managers see **Pin**, **Exclude** and **Restore**.

## The Pages tab

**Pages** lists every page you audited, one row per page, most recent first, with its **First score**, **Current score**, **Issues** (signals that failed or warned), **Status**, **Work** and **Last audit**. The current score shows its range, such as **± 2**, from three audits, and its change since the first from two: green up, red down. Status is **Good** (70 or more), **Improving** (below 70 but up from the previous audit), **Needs work**, **Running** or **Failed**. **Auto** marks an auto-audit's audit.

Click a row to open its latest report. The arrow beside a page lists its earlier audits, each with **View report** and, for admins and managers, a delete icon. **Group by template** groups the rows under their template. **Export** downloads the list as CSV or Excel, first scores and ranges included; select pages to **Re-audit** them or export only those.

## Work status of a page

The **Work** column shows where your team is with fixing each page: **To do**, **In progress** or **Done**. A page starts with no status, shown as a dash.

Admins and managers set it on the row: click **Set status**, or the status the page has, and pick one, or **No status** to clear it. It saves at once and holds for everyone working on the brand; others see it without the menu.

A re-audit doesn't change it, so mark a page **Done** once you've fixed it and the new audit shows the gain. A workspace without an active plan sees the statuses but can't change them.

## Pages as a board

**List** and **Board**, at the top of the **Pages** tab, switch the tab between its table and a board. The address keeps your choice (**?view=board**), so a reload or shared link opens it. Its columns sit in one row, their titles in view as you scroll down; scroll sideways when they don't fit.

The board has one column per work status: **No status**, **To do**, **In progress** and **Done**. Each column shows its count and its first 20 pages, most recently audited first; **Show more** adds the next ones. A card shows the page's score, its issues and its last audit date. Click a page to open its latest report.

Admins and managers move a card with its button, from no status to **To do**, then **In progress**, then **Done**, or pick any status on its chip. With **This batch** on, the board shows that batch's pages only.
