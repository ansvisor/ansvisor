---
title: Signals in the Action Center
route: /dashboard/action-center/signals
keywords: [signals, citations depend on one page, one page dependence, second page, sometimes named, named only sometimes, strengthen your page, stopped being cited, pages stopped being cited, citations slipping, filters stay in view, scroll the list, what changed, visibility drop, lost citation, signal status, signal code, find signal by number, being watched, collecting data, early findings, added prompts, same prompts]
synonyms: [alerts, changes, detections, findings]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.5.0
approved: true
sources: [docs/guides/action-center.mdx, docs/guides/ai-traffic-analytics.mdx]
---
The **Signals** tab lists what changed: a visibility drop, a lost citation, a competitor gaining, a page with no AI traffic, a site issue. Signals are detected after your daily tracking runs, not in real time: the subtitle says how long ago your latest AI answer run finished. They are the evidence actions are built from. Many of the same changes also appear in the Daily Pulse email.

## Cards and filters

Pick the range (7d, 30d or 90d) at the right of the Action Center's tabs. The cards show Total, Important (high impact), New and Resolved signals, and the average signal impact, for that range against the range before. **Resolved** can be higher than **New**: it also counts signals opened before the range and resolved in it. A thin line tops each card: yellow on Total, else orange.

The list's white card holds its filters: the categories (Visibility, Citation, Mention, Traffic, Technical, Competitor), **Impact**, **Status**, **Source** (AI Results, Google Analytics, Google Search Console, Site Audit), **Platform** and search. The filters stay in view as the rows scroll. Each signal has a code beside its title, such as S-12: each brand numbers its own signals from S-01, and searching for S-12 or 12 finds it.

**Export CSV**, the download icon beside the range, downloads the signals in view.

## Findings being watched

Above the cards, a bar lists the findings Ansvisor is still watching, and for a new brand how far its data has come, such as **Collecting data · 3/7 runs**. A finding becomes an action only once its evidence is strong enough: a change in AI answers must last about 3 runs, so a one-night drop is never a task. The bar goes away once nothing is waiting.

## Week against week

A fall or a rise from one week to the next is counted on the prompts asked in both weeks, on the same platform and location: visibility drops, coverage of a topic, a platform's mention rate, a competitor gaining or passing you. Adding, pausing or removing prompts raises no signal on its own. A prompt needs answers on 3 days of the earlier week to be compared, so new prompts join in after about a week.

Because of this, a signal's numbers can differ from Visibility › Overview, which counts every prompt. The signal says **Counted on the prompts asked in both weeks**. Older signals without that line were counted on every prompt.

## Topics you're named in only sometimes

**Sometimes named: …** covers a topic where AI names your brand on some days and leaves it out on others, for at least three of its prompts. Each platform is judged by itself: named in 20 to 80% of the last 30 days' answers, and in under 70% of the last 7 days'. The signal shows both shares and lists the prompts.

You are already close here, so a stronger page is usually a quicker win than a new subject. It feeds **Strengthen your page**, which optimizes the page you have, or creates one when no page of yours is linked or cited.

Prompts named steadily in the last 7 days are never counted. Once fewer than three are left, the signal resolves by itself. A topic that already has a coverage signal, such as **Coverage dropped**, gets only that one.

## When citations depend on one page

**Citations depend on one page: …** means that one of your pages is in 40% or more of the answers that cite your site. It has to hold over the last 30 days and in each half of them, so a few days of answers never raise it. The signal names the page, its share and the prompts behind it.

It feeds **Strengthen a second page**, which works on another of your pages: the one the same prompts already cite most.

You don't get it with fewer than 50 answers citing you, with fewer than three cited pages, when a second page already reaches 40%, or while the page is losing citations, as that has a signal of its own. **Your pages** in Visibility › Citations › Summary shows the same shares.

## Signal status

A signal is **New**, **Acknowledged**, **Resolved** or **Dismissed**. Set it from the row menu, and use **Reopen** to bring one back. When you resolve or dismiss a signal, the actions it supports get their Priority Score again right away.

## Inside a signal

Click a signal to see:

- **Where** it was found;
- **What changed**: before and after, with the periods compared;
- **Evidence and links**;
- **Related KPIs**;
- **Used by actions**: the actions built from it.

Copies of one finding, such as the same prompt text tracked as several prompts, are grouped into one row and counted once.

## AI traffic signals

The nightly pass also watches AI Traffic & Revenue and raises these signals:

- **AI visits fell from … to … week over week**: AI visits over the last 7 whole days fell 40% or more from the 7 before, which had at least 30. It feeds **Recover AI traffic**.
- **Broken AI links on …**: in the last 7 days, AI visitors landed on a missing page that AI answers cite, or three or more landed on another missing page. Also, without the snippet: a cited page that was gone (404 or 410) at our last read. It feeds **Fix broken citation targets**.
- **AI search bots haven't read … that AI answers cite**: needs 30 days of AI-bot data. It feeds **Fix AI crawler accessibility**.
- **… started sending visitors**: an AI platform sent visits for the first time.

## Your pages' citations

- **Stopped being cited: …**: your page was cited at least 5 times on 3 days in a week over the last 30 days, then not once in the last 7 tracking days. It's the **Stopped** status under Citations › Change › Falling. A page's addresses count together, with or without the tags AI platforms add. The signal names the pages AI answers to the same prompts cite now. It feeds **Recover previously cited pages**.
- **Citations slipping on …**: your page is cited less than the week before, by 30% or more.

## Source signals

Source signals name a site AI answers cite, such as a forum, a magazine or a review site, where you could be mentioned and aren't, or are mentioned less than others.

They are raised only for sites you can earn a place on: publications, forums and Q&A sites, social networks, review sites and reference sites. A brand's own site or store, a retailer and a marketplace raise none, because being named there is a commercial deal, not content work. Ansvisor reads what kind of site each one is from its address. A source signal raised earlier for such a site is closed as **Dismissed**, not Resolved, and an action built only from those signals that nobody started is dismissed too.

## Inside a source signal

Click a source signal to see the site's pages that AI answers cite, with how many answers cite each, and the prompts whose answers cite it most. Open a page from the list to see what is said there. Actions built from source signals end with the site's name, such as "Get mentioned on sites AI answers cite: reddit.com".
