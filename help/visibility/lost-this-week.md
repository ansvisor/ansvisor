---
title: Visibility’s Lost this week tab
route: /dashboard/insights/lost
keywords: [lost this week, lost prompts, lost spots, dropped out, moved down, took your place, back from last week, win back, compare answers, cited pages, weekly losses]
synonyms: [which prompts did we lose, where did we drop, who replaced us, prompts we stopped appearing in, lost rankings, what changed this week]
plan: all
updated: 2026-12-09
last_checked: 2026-12-09
owner: Cihan
app_version: 0.3.0
approved: false
sources: [docs/guides/answer-engine-insights.mdx]
---
**Lost this week** is a tab of **Visibility**, next to **Overview**. It lists the prompts where AI answers named you last week and no longer do, or name you much lower, and who took your place. Open it from the tabs under Visibility's header. It has its own line in **Settings › Menu access**, so an admin can hide it from a role's menu without hiding the **Overview**, or the other way round.

## What counts as a lost spot

A spot is one prompt on one AI engine. It's lost when the engine named you in at least one answer last week, and this week it answered but either:

- named you in none of its answers (**Dropped out**), or
- named you 2 or more places lower, on average (**Moved down**).

This week is the 7 days up to the latest day with answers, shown under the summary; last week is the 7 days before it. A prompt that got no answers in either week isn't counted. While a day is still being counted, a note says the list may change after the next run.

## The summary and cards

The summary says how many spots you lost and on how many prompts, which competitor took the most, and on which engine you lost most. **Ask why in Chat** sends that summary to Chat.

Three cards follow:

- **Spots lost**, with last week's count for comparison.
- **Took the most**: where you lost a spot, the competitor named in more answers than the week before. This one did it most often.
- **Back from last week**: of the spots lost last week, how many name you again this week at about your earlier place.

The **Country** and **Topic** filters above the summary narrow every part of the tab. They stay set when you switch to the **Overview** and back.

## The Lost prompts table

Each row is one lost spot: the prompt, the engine, your place last week and this week (**Not named** when it no longer names you) and the competitor that took your place. Dropped-out rows come first. **Engine** and **Took your place** narrow the table when there is more than one to choose from.

Pick a row to compare its answers below the table. The first row is open when you arrive, and the open row stays in the page address, so a shared link opens on it.

## Compare last week's answer with this week's

Two columns show the newest answer from each week: last week's newest that named you, and this week's newest. Each shows your place, a short excerpt with your brand and competitors highlighted, and the pages it cited. A **+** marks a page cited only this week, a **−** one cited only last week, and a **•** one cited in both. A new page in this week's answer is often why a competitor moved up.

**Open the answer** shows a whole answer, and **All answers** opens the prompt's page.

## Act on a lost prompt

**Ask why in Chat** asks Chat why you lost your place in that engine's answer, naming the competitor that took it. Chat reads the answers and sources to explain.

Admins and managers can click **Create action** to add a win-back action to the Action Center. It is filled in for you: a title naming the prompt and the engine, why it was lost, the **Recover** category, **High** priority for a spot you dropped out of and **Medium** for one you moved down in, and the prompt attached. Change anything before you save it.

The tab only reads answers you already have: it runs no prompts and makes no AI requests of its own.
