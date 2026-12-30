---
title: Prompts from your own keywords
route: /dashboard/prompts/suggestions
keywords: [your own keywords, spread, mixed, every keyword, prompts per keyword, short prompts, prompt length, used keywords, unused keywords, pick keywords, reuse a keyword, keyword list, add keywords, remove keywords, where are my keywords, more prompts for a keyword, 100 prompts from one keyword, commas between keywords, one keyword per line, paste several keywords, use my keywords, group keywords, keyword funnel stage, keyword topics, too many topics, new topics, pick stages, auto stage, match keywords to catalog, catalog category, real prices in prompts, untick group, import keywords, keyword file, upload keywords, paste keywords, rank tracker export, search console queries, google ads keywords, keyword groups, keywords to prompts, write next, keyword import, review keywords, track keyword prompts]
synonyms: [turn keywords into prompts, seo keywords to ai prompts, upload a csv of keywords, bring my keyword research, convert search terms to questions]
plan: all
updated: 2026-12-28
last_checked: 2026-12-28
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/lib/keyword-import.ts, server/src/lib/keyword-groups.js, server/src/lib/keyword-stages.js, server/src/lib/keyword-topics.js, server/src/lib/keyword-topic-picks.js, server/src/lib/keyword-catalog.js, server/src/lib/keyword-import-job.js, server/src/lib/keyword-picks.js, server/src/lib/keyword-list.js]
---
**Keywords** in **Find New Prompts** turns a keyword list into prompts you can track. Paste a list, or upload a file from your rank tracker, Search Console or Google Ads. Ansvisor groups the keywords and shows you the groups. Prompts are written only for the groups you keep, and join your **Suggestions**. Nothing is tracked until you add it.

## Where to find it

On the **Suggestions** tab of the **Prompts** page, open **Find New Prompts** and click **Keywords**, at the top. When the list is empty, click **Use my keywords** instead. The window opens on your keywords, or on the step to add some when you have none yet. Admins and managers can use it. **How many** and the stage in the menu don't apply to it: the window has its own.

## What list works

Up to 50,000 keywords, pasted or in a CSV, TSV, TXT or XLSX file.

**Paste a list**: one keyword per line, or several on a line with commas or semicolons between them. Put a keyword that has a comma of its own in quotes: "tents, 2 person". The box is empty and ready to type in, with example keywords under it. The window counts the keywords as you type.

**A table or a file**: Ansvisor finds the keyword column by its name (Keyword, Query, Search term, Top queries) and a volume column if there is one (Volume, Search volume, Avg. monthly searches, Impressions, Clicks). To rank groups by searches, paste both columns with their headers.

Repeated keywords are merged, and the window shows which column it ranks by. Search numbers only ever come from your own file.

## Funnel stage

- **Auto** gives each keyword group the stage its searches point to. "How to" and "what is" mean **Learn · TOFU**; "vs" and "alternative" mean **Compare · MOFU**; "best", "price", "buy" and "near me" mean **Choose · BOFU**. This works in the 13 languages of the app.
- **Pick stages** lets you tick one or more stages. Prompts are then written only for those.

## Check the groups before writing

Click **Group keywords**. Keywords your tracked prompts already cover are left out, and so are the ones prompts were written for before. The others are grouped by your topics, or by the words they share. AI then picks each group's topic, which takes very little of your AI usage.

Each group shows its number of keywords, a few of them, its topic and its stage. Untick a group to leave it for later, or change its topic or stage. **Auto** beside a group means its keywords don't point to one stage; AI picks it while it writes. On a list of up to 100 keywords, those that fit no group get small groups of their own, so every keyword is written for. On a longer list they are in **Other keywords**, last.

## Choose how the prompts are shared

Above the groups you pick how a round's prompts are shared. Each group shows how many it gets.

- **Let Ansvisor choose** gives more to the groups searched more, or with more keywords when your list has no search numbers.
- **Mixed** gives every group the same number, so the first round shows all your topics.
- **Every keyword** writes 1, 2 or 3 prompts for each keyword. Keywords that say the same, such as "used car" and "used cars", count as one.

**This round** is how many prompts to write now, up to your plan's limit. **Length** is **Mixed**, **Short** (4 to 7 words, the questions most people ask), **Medium**, or **Detailed** (with a budget, a place or a use). Mixed writes about a third short, most medium and a few detailed.

## Topics

Each group's prompts go under a topic. AI picks it by what the keywords mean: "honda civic" goes under your topic **Car models**. When none fits, the group gets a new one, marked **New**; a list makes at most 10. If AI can't pick, such as when your AI usage has run out, the keywords' own words decide, and a group like none of the topics keeps its own name, even past 10. The line above the groups counts them, such as "50 groups · 6 of your topics · 4 new".

To change a group's topic, pick another in the list beside it. The prompts go under the topic shown; one plainly about another of your topics goes under that one, unless you changed the group's topic for that round. A new topic is created only when you track one of its prompts.

## Your store's catalog

If your brand has a catalog, each group is also matched to a category in it, or to a product when the keywords clearly name one, such as "trail runner 3". This uses no AI. The match shows beside the topic.

Prompts about a price or a budget are then written with that category's or product's real prices. When your catalog has no prices, no amount is made up.

To change a match, open the list beside the group and search your categories and products. Pick **No match** to clear it. A group that fits two categories equally well shows **No match**, so check those. A prompt you track keeps its category or product.

Without a catalog, this list doesn't show.

## Write the prompts

No prompt is written until you click **Write N prompts**. You can leave before that: the groups wait on a card above the list, and **Check** opens them again.

A group's first prompt asks for its most searched keyword, as broadly as people search it. Each prompt asks about one place, brand or model, as a person would, and names two only to compare them. So a group's prompts cover its main needs, not every keyword in it, unless you pick **Every keyword**. A group with little to ask about can get fewer prompts than shown.

## While it writes

The card shows how far it is. You can leave the page; the card and a message tell you when the prompts are ready. **Stop** ends the round; prompts written so far stay. The prompts carry their funnel stage and a **Keyword import** badge, and the **Keyword import** filter lists them.

## Review by group

**Review** on the card shows the prompts under their keyword groups, in place of the list. Each group shows its keywords, monthly searches and topic: your topic when the keywords matched one, or a new topic. Under it, each prompt shows its funnel stage and the keywords it covers. Every prompt starts ticked: untick the ones you don't want, or a whole group at once, then click **Track** and pick the platforms to track them on. The bar shows how many you picked and whether your plan has room; any past your limit wait for a spot. Prompts you don't track stay in **Suggestions**. **Back** returns to the list.

## Used keywords

Ansvisor remembers, for each brand, the keywords prompts were written for. The card shows how many of the list's keywords are used and how many wait. **Write next** starts with the groups nothing was written for, then the ones with keywords left; those you unticked come last. Send the same list again and the used keywords are left out, also when you dismissed their prompts.

## Your keywords

All keywords you sent are in one list. Open it from **Find New Prompts** › **Keywords**, or with **Your keywords** on the card. The top line counts them: all, used and waiting. Each row shows the keyword's searches and how many prompts it has. Search the list, or filter by **Waiting** or **Used**.

- **Add keywords** opens the step to paste or upload more. They join the list, and a keyword you already have counts once.
- To take one out, click the **×** on its row, or tick several and click **Remove**. Prompts already written for it stay.

You can't remove keywords while prompts are being written.

## Write for keywords you pick

Rounds skip used keywords, but here you can use one again. Tick up to 100 keywords, then choose 1, 5, 10, 25, 50 or 100 prompts per keyword and their length.

With 10 prompts or more, they cover different needs, budgets, places and stages, and leave out questions you already have. A narrow keyword has fewer real questions, so it can get fewer prompts than you asked for. This counts as one of the day's rounds.

## Limits and AI usage

A round writes up to 100 prompts, 50 on a plan that tracks up to 50 prompts and in a free trial, and 250 on Enterprise. They count toward the prompts AI writes a month; the window says how many are written and how many groups wait. A brand can write up to ten rounds and group up to ten lists a day. Your lists hold up to 50,000 keywords together; past that, the oldest list with nothing written goes.

Writing prompts counts toward this month's AI usage, and the window says about how much the groups you ticked take. If the AI usage runs out, prompts written so far stay and the rest wait. Your keywords are kept for 30 days after you last add some or write prompts from them.
