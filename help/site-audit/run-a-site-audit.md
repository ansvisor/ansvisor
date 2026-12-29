---
title: Run a site audit
route: /dashboard/audit
keywords: [site audit, run audit, audit a page, auto-audit, audit settings, audit again, bulk audit, audit all, your language]
synonyms: [page audit, check my page, scan a page, AI readiness check]
plan: all
updated: 2026-12-28
last_checked: 2026-12-28
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/site-audit.mdx]
---
**Site Audit** checks how ready a page is to be cited by AI answer engines. It fetches the page, runs 50+ signals in five categories, scores the page out of 100 and writes fixes for what failed. You find it in the sidebar under **Execution**, after **Content**. It is on every plan.

## Start an audit

On the **Pages** tab, the field at the top already holds your brand's own address, ready to run. Replace it with the page you want to check and click **Run Audit**. On **Overview**, **Run Audit** beside the dates takes you there; until your first audit, the field is on **Overview** too. Switch brands and it shows that brand's address; a brand without a domain leaves it empty.

You can audit any page: your own, or a competitor's page to see what it does better. Audits of other sites are listed with your pages but kept out of your site's score.

## While it runs

The report opens right away and follows the audit through its stages: **Fetching the page…**, **Analyzing 50+ signals…** and **Generating AI recommendations…**. Under it, a clock shows how long it has been running. An audit usually takes under a minute; a slow site can take two or three, and you can leave the page and come back. If it is still running after three minutes, the page says **This audit is taking longer than expected.** Click **Check again** to look again.

## Other ways to start an audit

- **Audit selected** on the **Issues** tab, or **Audit all** under its **Not audited** filter;
- **Re-audit** on the pages you select on the **Pages** tab;
- **Audit page** on a landing page of the **AI Traffic & Revenue** page, or **Audit pages** for several;
- the re-run icon at the top of a report, to audit the same page again;
- auto-audit, which audits your top-priority pages on its own.

Audits started in bulk run a few at a time.

## Before a bulk audit

Audit selected, Audit all and Re-audit ask first. They list the pages and say how many of the month's audits they use.

Pages audited in the last 7 days are left out, since a page that hasn't changed scores the same. Untick **Leave out** to include them.

When fewer audits are left than pages, the most valuable go now (on Pages, the first in the list) and the rest wait for next month.

## Following a bulk audit

While a bulk audit runs, a bar at the top of every tab shows **12 of 235 done · about 70 min left**. The time left is worked out from how fast the audits have finished since you opened the page, so it appears once the first one is done and settles as more finish. Audits run a few at a time, so a large batch takes a while.

Click **This batch** to list only the pages in the bulk audit on **Pages**, and **All pages** to go back. When every audit is done the bar says so until you dismiss it.

## The Pages list

The line above the list says how many of your pages it shows, such as **100 of 486 pages**. Under the list, choose 50, 100, 250, 500 or 1,000 rows a page; this browser remembers it. The box at the top left ticks the pages shown, and pages ticked earlier stay ticked when you move to the next ones.

## The Pages list during a bulk audit

While audits run, the **Pages** list updates in place: each page's status changes on its row, and the rows stay where they are. Your selection stays too, however many pages it holds. A page leaves the selection only when its audit starts, since a page being audited can't be audited again.

## When an audit can't read the page

An audit that couldn't read its page says why instead of showing a report. **Your site turned our reader away** means a firewall or bot protection on your site stopped the read, and AI crawlers may be stopped the same way: **How to let Ansvisor in** opens the guide. **This page isn't there** means your site answered that the page doesn't exist; check the address. **Your site didn't answer** means it was slow or answered with a server error; try again in a few minutes. A failed audit doesn't use one of your plan's audits.

## Auditing a page again

A page has one audit running at a time. Starting it again, from any of these places, opens the audit already running and uses no audit, however the address is written: with or without www, a last slash or a tracking parameter.

When a page was audited in the last 10 minutes, Site Audit asks first: **Open it** shows that audit, and **Audit again** starts a new one. Pages started together leave those out and say so, with **Audit again**.

## Which address is audited

A page is audited at the address your site itself uses, with or without www. Site Audit follows the page's canonical tag when it names the same page, and keeps to the host your earlier audits showed. The address in the **Pages** list, and in the report, is that one, so a site that answers at www.example.com is audited and shown there, not at example.com. Pages are still one page whichever way they are written.

## Your monthly audits

Each completed audit uses one of your plan's monthly audits. An audit still running already counts; a failed one doesn't. The **Audits this month** card shows what's left. Content packs, on Growth and Enterprise, add more for the current billing month; auto-audit doesn't use those. Plans without a monthly limit show **Unlimited** on the card.

## How auto-audit works

Auto-audit spends a quarter of your monthly audits on the top pages of the **Issues** tab, in five runs on days 1, 7, 14, 21 and 28 of your billing month. On a plan without a monthly limit, auto-audit is off until you turn it on.

Pages you fixed go first: a page whose Site Audit fix you completed in the Action Center in the last 30 days, and that hasn't been audited since, so the action's result says whether the fix took. Pinned pages come next. Pages audited in the last 30 days wait for a later run. After a run, the status line on **Overview** sums it up, with **View pages** and **View issues →**, and its audits show **Auto** in the Pages list.

## Reports in your language

The report's categories and checks (each check's name, what it looks for, why it matters and how to fix it) follow your interface language. A check added since your language was last updated shows in English until it's translated.

## Site Audit settings

**Site Audit settings**, the sliders icon at the right end of the tabs (point at it, or tab to it, to see its name), holds:

- **Auto-audit**: on or off for every brand in your organization. Turned off, all your monthly audits are yours to spend.
- **E-mail the team when a run finds a new critical issue**: only for news since the run before: AI crawlers blocked, broken structured data, a canonical or noindex problem, or no page could be audited. A problem that stays isn't e-mailed again.
- **Excluded pages**: one path per line, where an asterisk stands for anything. These pages stay out of Issues and auto-audits.
- **Pinned pages**: the pages you pinned from Issues, with **Unpin**.

Only admins and managers can change auto-audit, the e-mail and excluded pages; other members see them read-only.
