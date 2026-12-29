---
title: Query Fan-outs behind AI answers
route: /dashboard/prompts/fan-outs
keywords: [query fan-out, words ai adds, added words, kept words, dropped words, on your site, fan-outs, searches behind answers, copilot, perplexity, by prompt, high frequency, times searched, track a sub-query, export csv, download fan-outs]
synonyms: [sub-queries, background searches, AI search queries, what the AI searched, not shared, about query fan-out]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/prompts.mdx]
---
Behind an answer, an AI engine can run searches of its own. The **Fan-outs** tab of the **Prompts** page lists the searches the AI engines ran behind their answers to your tracked prompts, under the title **Query Fan-out**.

## Words AI adds to your prompts

Above the list, **Words AI adds to your prompts** reads the words of AI's searches against your prompts' own words. It starts folded; click its title to open it, and it stays open on your next visits until you fold it again. Four cards show **Answers that searched**, **Searches per answer**, **Words AI added** (in 10% of searches or more) and how many of those are **On your pages**. Below, **Added**, **Kept** and **Dropped** list the words by the share of searches that carry them; point at a word to see its searches and prompts. For an added word, **On your site** counts the pages your Site Audit checked that carry it; a year shows a dash. When no checked page carries it, **Create** opens New content to write a page for the prompt AI searched it for.

## Which engines share their searches

ChatGPT's searches are sampled on some days, and the ChatGPT API shares them when it searches. Google AI Overviews, AI Mode, Gemini, Bing AI Mode, Meta AI and the Claude and Gemini API models don't share them: their chips say **not shared** and come last, with an **(i)** whose tooltip says why they can't appear here. Microsoft Copilot shared them until November 2026; Ansvisor now tracks Bing AI Mode in its place, which doesn't. Perplexity shared them too, but Ansvisor no longer tracks it. Searches from their past answers still show for the dates you pick.

New searches now come from ChatGPT only, so the tab lists fewer of them than before. The **(i)** beside the **Query Fan-out** title says so.

## What the view shows

A short line under the **Query Fan-out** title says what the open view lists. Hover or focus the **(i)** beside the title for the full explanation of that view, and where the searches come from.

## Engines

Above the list, **All engines** counts the searches found in the range, and each engine that answered has a chip of its own. A chip gives the share of that engine's answers that came with searches, such as "40% of answers", and how many searches it ran. Click a chip to see only that engine's searches; click it again, or **All engines**, to see them all.

A **not shared** chip is faded and doesn't filter.

## By prompt

**By prompt**, the view the tab opens on, lists your tracked prompts with answers in the range. Each row shows:

- the engines that answered it, coloured when they shared searches for it and faded when they didn't;
- **Answers with fan-out**: how many of its answers ran a search at all;
- **Sub-queries**: how many searches they ran.

Expand a prompt to see its searches, each with its **Engine**, **Times searched** and **Intent**.

## High frequency

**High frequency** lists every search behind your prompts' answers, the most searched first:

- **Sub-query**: the search the engine ran;
- **Engine**: the engines that ran it;
- **Times searched**: how often it ran in the range;
- **Sourced prompts**: the tracked prompts whose answers ran it;
- **Intent**: the kind of search, such as How-to, Comparison or Best / Top. The most searched ones fill in first; the others when you open their page or prompt.

Both views have a search box to narrow the list, and show 10 rows a page. Under the list, **Rows per page** changes that to 50, 100, 250, 500 or 1000; your browser keeps the choice.

## Download the searches

The download icon (**Export CSV**) at the top of the page saves the tab's searches as a CSV file. It holds every search the tab finds for the date range, the engine you picked and the search box's words, not just the page on screen. Each row gives:

- **sub_query** and the **platforms** that ran it;
- **times_searched**: how often it ran in the range;
- **sourced_prompt_count** and **sourced_prompts**: the tracked prompts whose answers ran it;
- **intent**, once it is known, and whether it is **tracked** as a prompt.

When the tab has no searches, the icon is faded and says why.

## Track a search as a prompt

Admins and managers can click **+** on a search to track it as a prompt of its own and measure your visibility on it. The first **+** asks which platforms to use; the next ones use the same, and **Change** in the note picks others. The row then reads **Tracked**, which opens the new prompt. A brand without topics is asked to add one first.

Each search you track uses one of your plan's prompt locations; a line under the tab's short description says how many are left. When none are left, **+** still adds the search, saved **Waiting · plan full**, and the line and the button's hover say so first.

## Pick the date range

The tab uses the **Prompts** page's date range: 24h, 7d, 30d, 90d or custom, at the top of the tab's table, beside its views. It opens on 7d, because one day of answers holds few searches; a range you picked on another tab carries over. When you switch, the last range stays on screen, faded, until the new one is in. The tab has no **Location** filter: it shows the searches from every location you track.
