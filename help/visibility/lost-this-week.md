---
title: Visibility’s Lost prompts page
route: /dashboard/insights/lost
keywords: [lost prompts, lost this week, lost spots, dropped out, moved down, took your place, today vs yesterday, last 7 days, last 30 days, compare periods, win back, compare answers, cited pages, daily losses, weekly losses, monthly losses]
synonyms: [which prompts did we lose, where did we drop, who replaced us, prompts we stopped appearing in, lost rankings, what changed this week, what changed today, what changed this month]
plan: all
updated: 2026-12-21
last_checked: 2026-12-21
owner: Cihan
app_version: 0.3.0
approved: false
sources: [docs/guides/answer-engine-insights.mdx]
---
**Lost prompts** is a page of **Visibility**, under **Overview**. It lists the prompts where AI answers named you in an earlier period and no longer do, or name you much lower, and who took your place. Open it with **Lost prompts in detail** on the Overview's **Lost and won prompts** card. It's no longer a tab: **Tracked Prompts** also lists these prompts with its **Lost** filter. It has its own line in **Settings › Menu access**, so an admin can hide it from a role's menu without hiding the **Overview**, or the other way round.

## Pick the periods to compare

**Compare**, above the summary, picks the two periods set side by side:

- **Today vs yesterday**: the latest day with answers against the day before. When today's run isn't in yet, the tab compares the latest day and says so. A day usually holds one answer per prompt and engine, so a day's changes are often noise.
- **Last 7 days vs the 7 before**, the default.
- **Last 30 days vs the 30 before**.

Every line of the tab names the two periods with their dates. A 30-day range picked on the **Overview** or **Citations** opens the tab on 30 days, and its 30 days open those tabs on 30 days.

## When there is too little to compare

Losses need answers in the earlier period to compare with. When it has none, the tab says so. When fewer than half of its days have answers, it says there's too little to compare, instead of listing losses that are only gaps in tracking. If tracking began during or after the earlier period, the note names the day it began, and for too little data it suggests a shorter period. If tracking began before it, the missing days are days without answers, and the note just counts them. When a few days are missing, a line says how many have answers.

For brands with more than 1,000 prompts, 30 days are counted after each run and show the time they were counted; until the first count, the tab says they're being prepared. With a **Country** or **Topic** filter, these brands compare a day or 7 days, not 30.

## What counts as a lost spot

A spot is one prompt on one AI engine. It's lost when the engine named you in at least one answer in the earlier period, and in the later one it answered but either:

- named you in none of its answers (**Dropped out**), or
- named you 2 or more places lower, on average (**Moved down**).

A prompt that got no answers in either period isn't counted. While a day is still being counted, a note says the list may change after the next run.

## The summary and cards

The summary says how many spots you lost and on how many prompts, which competitor took the most, and on which engine you lost most. **Ask why in Chat** sends that summary to Chat.

Three cards follow:

- **Spots lost**, with the earlier period's count for comparison.
- **Took the most**: where you lost a spot, the competitor named in more answers than in the earlier period. This one did it most often.
- **Won back**: of the spots lost in the earlier period, how many name you again at about your earlier place.

The **Country** and **Topic** filters above the summary narrow every part of the tab. They stay set when you switch to the **Overview** and back.

## The Lost prompts table

Each row is one lost spot: the prompt, the engine, your place in the earlier and the later period (**Not named** when it no longer names you) and the competitor that took your place. Dropped-out rows come first. **Engine** and **Took your place** narrow the table when there is more than one to choose from.

Pick a row to compare its answers below the table. The first row is open when you arrive, and the open row and the periods stay in the page address, so a shared link opens on them.

## Compare the two answers

Two columns show the newest answer from each period: the earlier period's newest that named you, and the later period's newest. Each shows your place, a short excerpt with your brand and competitors highlighted, and the pages it cited. A **+** marks a page cited only in the newer answer, a **−** one cited only in the older one, and a **•** one cited in both. A new page in the newer answer is often why a competitor moved up.

**Open the answer** shows a whole answer, and **All answers** opens the prompt's page.

## Act on a lost prompt

**Ask why in Chat** asks Chat why you lost your place in that engine's answer, naming the competitor that took it. Chat reads the answers and sources to explain.

Admins and managers can click **Create action** to add a win-back action to the Action Center. It is filled in for you: a title naming the prompt and the engine, why it was lost with the periods' dates, the **Recover** category, **High** priority for a spot you dropped out of and **Medium** for one you moved down in, and the prompt attached. Change anything before you save it.

The tab only reads answers you already have: it runs no prompts and makes no AI requests of its own.
