---
title: Find content opportunities
route: /dashboard/content
keywords: [content opportunities, filters stay in view, scroll the list, opportunity score, impact, visibility gap, content ideas, export csv, filter opportunities, bulk actions, board view, opportunity status, no new opportunities, allowance used up, preview, ranking firms up, first week, funnel stage, tofu, mofu, bofu, sometimes named, quick win]
synonyms: [content optimization, content gaps, what to write, content suggestions, kanban]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/content-optimization.mdx, docs/guides/content-editor.mdx]
---
**Opportunities**, the first tab of **Content** in the sidebar, lists content opportunities: what to write or change so AI answers name you where they don't yet. Ansvisor suggests them on its own as tracking data comes in. An opportunity is built for a group of related prompts that one piece of content can answer, or for a single prompt. From each one you can start writing, plan it, brief it or send it on.

## The header and the tabs

Each Content page has the **Content** title, with the page's own line under it. Under that, one row holds Content's tabs, **Opportunities**, **Plan**, **Editor** and **Library**, and on its right the page's buttons. On Opportunities these are **Export CSV** (the download icon), **Webhook Settings** (the settings icon) and **New opportunities**. Point at an icon, or tab to it, to see its name.

## What the counts count

The **Available** count beside **Opportunities** counts only the ones still to do, whatever the list shows. The pager under the list, such as **1–25 of 265**, counts the status you pick: with **All Statuses**, done and dismissed opportunities too.

## What each row shows

- the action to take, with what it was built for: a topic and its number of prompts, **Single prompt**, or the Action Center action it came from;
- under the title, its funnel stage, such as **Choose · BOFU**;
- when it was **Suggested**, with a dot on the rows suggested since your last visit;
- its **Type**: **Owned** or **Earned**, and, where it applies, what to do with your page: Create, Optimize, Expand, Refresh, Consolidate or Defend;
- its **Score**, from 0 to 100, and its **Impact**, read from the score: **High** from 75, **Medium** from 50 to 74, **Low** below 50;
- its **Status**: New, Reviewed, Sent to Workflow, In Progress, Done, Dismissed or Archived. A gold dot marks New; red, High.

The page opens on the list itself. On plans with monthly limits, **This billing period** above it shows how many new opportunities and content briefs are left, and when they reset.

## Funnel stage

Each opportunity carries the funnel stage of its question, as tracked prompts do: **Learn · TOFU** for how-to, what-is and problem-solving questions, **Compare · MOFU** for comparisons and X vs Y, and **Choose · BOFU** for best-of and recommendations, the closest to a purchase. The stage comes from the intent Ansvisor read for the question. One without an intent, such as an opportunity sent from a task, has no stage.

Above the list, a row counts the opportunities at each stage under your other filters, such as **Learn · 14**, with **No stage** only when some have none. Click a stage to show only its opportunities, and click it again to show them all. The **All stages** filter does the same, on the list and the Board. Board cards and an opportunity's panel show the stage too.

## Sometimes named

**Sometimes named** marks an open opportunity whose prompts AI names you for on some days and not on others, by the same rule as in **Prompts › Tracked**. You're already close, so these are often the easiest to win. Under the title, a bar for each of the last 30 days shows how often you were named, with the last 7 underlined, and both shares beside them. **Quick win** joins it when you're named in at least 40% of the answers and already have a page to strengthen.

Each night's automatic suggestions start with the group of these you're named for most. Click **Sometimes named · 2** above the list to show only these, and again to show them all.

## When AI names you steadily

Once AI names you in 70% or more of the last 7 days' answers, for every prompt of an opportunity and on every platform, there's nothing left to do. A new one that Ansvisor suggested then closes by itself, and comes back if you're named only sometimes again. Find closed ones with the **Archived** status; **Restore** keeps one open. One you started stays, marked **Named steadily lately**: finish it or leave it. Ansvisor suggests nothing new there, unless you ask for that prompt.

## In your language

Ansvisor writes each opportunity's title and reason in English. When your interface language is another, the ones on your screen show in your language: in English for a moment the first time, then translated. Each is translated once and kept, so teammates who use the same language see it at once. Search still matches the English words.

## Filter, sort and export

- Search the opportunities, and narrow the list by topic, prompt, type, impact, **Source** and status. The sources are **System**, suggested automatically; **Manual**, made with **New opportunities**; **Prompt**, suggested from a prompt; and **Action**, sent from an Action Center task.
- **Suggested** picks a period, all time, this month, the last 30 days or your own dates, and the order: highest score, newest or oldest.
- **Hide topics my site has** leaves out new pages on a topic your site already has a similar page for.
- Archived opportunities stay hidden unless you filter to them.
- Rows scroll inside the card, so the search and filters stay in view.
- Most filters and the order stay in the address, so a link opens the same view; topic and search don't.
- **Export CSV**, the download icon at the right of Content's tabs, downloads every opportunity matching the filters and search, not only the page you see.

## Quick actions on a row

Each row's **…** menu has the quick actions:

- **Write this**, which has the Content Agent brief and write the page in one go for you to review, and **Send to Editor**; **Open draft** takes their place once a draft is being written for it;
- **Send to Plan**, or **Open in Plan** once it's a priority there, for owned opportunities still open;
- **Send to Workflow**, for a new opportunity. It asks first, naming the webhook's site: Ansvisor can't undo a send. Without a webhook, **Connect a workflow** opens **Webhook Settings**;
- **Open in new tab**, which opens it as a page of its own;
- **Dismiss**, for a new one. Undo it from the message that appears.

Send to Plan, Send to Workflow and Dismiss are for admins and managers. Click an opportunity's title to open it in a panel beside the list, with all its data and the rest of its actions.

## Work on many at once

Admins and managers tick rows, or the box in the header for every row shown, then:

- **Send N to Workflow** sends each one to your workflow tool, which suits kicking off a content sprint. It asks first, with how many and the webhook's site, such as hooks.zapier.com. Without a webhook set up for opportunities, **Connect a workflow** takes its place.
- **Done**, **Dismiss** and **Delete** change the ticked ones at once. Dismiss shows how many it dismisses, for example **Dismiss 3**.

**Delete** removes the opportunities for good, with any brief they have, and doesn't give back the month's opportunities or briefs. Dismissing keeps them out of your way instead: pick **Dismissed** in the status filter, open one and **Restore** it to bring it back as New.

## See opportunities as a board

The **List | Board** switch, beside **Available**, opens **Board**: one column per status, **New**, **Reviewed**, **Sent to Workflow**, **In Progress** and **Done**, each with its count. A column keeps the list's order and shows 20; **Show more** adds the next ones. Dismissed and archived ones aren't on it. Its columns sit in one row: scroll sideways when they don't fit.

A card shows the opportunity's impact, funnel stage, score and type. Its title opens it in the panel, to write, plan or send it on. **Mark as reviewed** moves a new one to **Reviewed**; the others move by themselves as their work moves in the Action Center or your workflow; the (i) beside the switch says so.

Filters and order work as on the list; columns are statuses. Page numbers and ticked rows are list-only. Column titles stay in view as you scroll down. The address keeps the view.

## Ask for new opportunities

Admins and managers click **New opportunities** to get suggestions now, instead of waiting for the next automatic run. Pick a **Focus**: **Let Ansvisor choose**, a **Topic** or a **Prompt**. You can add your own idea, up to 500 characters, and set **How many**. New opportunities also follow the brand's rules from **Settings › Content › Brand rules**, such as topics to stay away from.

Opportunities are written per group of prompts: prompts of one topic that a single page could answer, and that already have tracked answers, or, in a new brand's first week, not yet. Each group gets one opportunity; only **Another angle** adds a second take on it.

Titles leave years out unless the need is about one. A year that has passed in an opportunity's title or question shows as this year; your tracked prompts keep their own words.

## What each focus picks

- **Let Ansvisor choose** takes the highest-scoring groups that have no opportunity yet, one from each topic first.
- **Topic** takes only that topic's groups. Each topic in the list shows how many new groups it has, or **All covered**.
- **Prompt** takes only that prompt's group, so it writes at most one opportunity, and **How many** stays at 1. If the group already has an open opportunity, the dialog says so and offers **Open existing** instead; prompts like that show **Has one** in the list. A prompt whose opportunity was dismissed or done can be asked for again.

## Ask for one funnel stage

Under **Focus**, **Funnel stage** is optional. **All**, the default, writes for every stage, as before. Pick **Learn · TOFU**, **Compare · MOFU** or **Choose · BOFU** to write only for groups whose question is at that stage. The line under the stages says which questions it means. The counts and **How many** then count that stage's groups only, starting with **At this stage:**. The new opportunities show that stage in the list, so its stage filter finds them. **Prompt** has no stage to pick: a prompt's group has one already. Automatic suggestions don't change.

## How many are left

The dialog shows how many groups in your focus have no opportunity yet, and how many more can get another angle. **How many** goes no higher. When none are left, it says so and **Generate** stays off: add prompts for new groups. Groups without tracked answers from the last 30 days have nothing to write from yet, except in a new brand's first week, when they're written as a preview.

## Another angle when groups run out

When **Let Ansvisor choose** or a **Topic** runs out of groups without an opportunity, New writes the rest as another angle on groups your brand is still barely seen for: mentioned or cited in fewer than 1 in 5 answers. Only where the existing opportunity had its chance: it's done, dismissed (not as "The topic doesn't matter to us"), or has been open for 30 days. The list marks these **Another angle**, the message names their groups, and they use the monthly allowance like any other.

## No duplicates

Ansvisor never writes the same work twice. When a new opportunity would cover the same need as one you have, because their prompts and AI searches largely overlap, it's added to that one instead and skipped.

A question also gets only one open opportunity. When a new one would answer the same question as an open one, in the same words (years aside) or from the same group of prompts, it's added to the open one. That holds for automatic suggestions, **New opportunities**, a prompt's suggestion and a task sent from the Action Center. Its prompts, AI searches and sources join the open one, which keeps the stronger score and counts what was added. The task's History says where it went.

For a second take on the same need, use **Another angle** on the opportunity.

## Kept to what you track

A new opportunity whose title says what an open one's says, in other words, isn't added. Nor is one about an AI engine none of your active prompts runs on, such as one you paused. An opportunity's **Keywords** come from its prompts and the searches AI engines ran for them: keyword-tool terms that share no words with them are left out.

## When fewer come back

When a run writes fewer than you asked for, or none, the message says why:

- some needs were added to existing opportunities that answer the same thing;
- some needs have no tracked answers from the last 30 days yet, so there's nothing to write from;
- the other needs in your focus already have an opportunity. Add prompts for new needs, or use **Another angle** on an opportunity.

## How many you get

New opportunities come from a monthly allowance set by your plan, with a cap on how many one request asks for; on limited plans the page shows what's left. Skipped duplicates and opportunities that couldn't be written don't count; **Another angle** counts as one new opportunity. The opportunities Ansvisor writes by itself come from the same allowance. On Growth and Enterprise, **Add pack** on **Your content allowance this month** adds more until your plan renews.

## Automatic suggestions

After each day's tracking run, Ansvisor writes new opportunities by itself, on a plan with an active subscription:

- **Up to 3 a night**, one per topic, for groups of prompts with tracked answers and no opportunity yet. That's at most 21 a week, but only as many as there are such groups: new groups come when you add prompts.
- **When no group is left, at most 1 a night** as another angle (at most 7 a week), for the group with the most demand whose opportunity was done 30 days ago and where your brand still shows in fewer than 1 in 5 answers. Often nothing qualifies.

When none can be added, the **(i)** beside **Available** says why: every group has an opportunity, or the month's allowance is used up (amber). Ansvisor then refreshes your prompt suggestions, at most weekly, so new prompts open new groups.

## While the first tracking runs

While a new brand's first tracking run is still going, an empty list says your first answers are arriving, how many are in and about how long is left, in place of **No content opportunities yet**.

## Preview in the first week

A new brand's first opportunities don't wait for a week of AI answers. They're a **Preview**, ranked on demand: how often people ask AI the questions you track, the prompts Ansvisor suggests about the same need, and the competitors cited in the first answers. Each carries a gray **Preview** mark, and a note above the list counts the days, such as **Preview · 2/7 days**. Its **(i)** says how the preview is ranked. You can start any of them now.

Once every tracked prompt has answers on 7 days on each platform, the next run firms the ranking up with your own visibility, as for every other opportunity. For a week the note then says **Firm · 7 days of answers** and names the biggest move and why, for example an opportunity moved down because you already show up for some of its prompts.

## Owned and earned

Each opportunity has a **Type**. **Owned** means content on your own site. **Earned** means coverage on other sites, such as articles, reviews and links. Some gaps are best closed with a guest post or a press placement rather than a new page of your own.

Earned opportunities don't go to the Content Editor: send them to the Action Center or your workflow tool.

## Pick what to work on

Don't ship every brief. Editorial time is usually the bottleneck, so pick the two to four high-impact opportunities a week your team can really write, and leave the rest for later.
