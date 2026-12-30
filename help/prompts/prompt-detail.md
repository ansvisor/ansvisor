---
title: A prompt's own page and its real demand
route: /dashboard/prompts/tracked
keywords: [prompt page, prompt detail, highlight names, highlighted answer, brand marked in answer, competitors marked, find my brand in the answer, demand, demand bars, google keywords, google searches a month, signal level, google trends, people also ask, search console, ai searches a month, where is the volume]
synonyms: [single prompt view, is this asked for real, real demand, prompt results]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/prompts.mdx]
---
Click a prompt's text in **Tracked Prompts** to open its own page. It shows the prompt's visibility, mentions and citations, and right below them its AI answers on each platform (**Platform Results**). **See AI answers**, in a prompt's row menu on Tracked Prompts or in its positions panel, opens the page on those answers. At the bottom, **Demand · is this asked for real?** shows measured signals of whether people really ask it.

## Your brand and competitors in the answer

In a full AI answer, your brand's names, its other names included, get a solid mark and the competitors tracked in that answer a grey one, so you can find them without reading everything. Names are found as tracking counts them: whole words, in any capitalization and any language. Code and link addresses are left as written. A long answer you open here starts shortened: press **Show full response** to read the rest.

A key above the answer shows the two marks. Untick **Highlight names** to read the answer without them; its **(i)** explains the marks. The same marks show wherever an answer opens in full: on a prompt's page, in the **Answers** tab of the **Visibility Breakdown** panel and on an answer's own page.

## The four demand signals

Each signal shows its source and the day it was read:

- **Search Console**: impressions and clicks over the last 28 days for your Google queries that match the prompt, how many matched and the most seen one. Read every night.
- **Google Trends**: a 12-month line for the prompt's keyword, **Rising**, **Steady** or **Falling**, and the change on a year ago. Read about once a week.
- **People Also Ask**: the related questions Google shows for the keyword. Read about once a week.
- **YouTube**: the views across YouTube's top videos for the keyword, and the most viewed one. Read about once a week.

A query matches a prompt when at least half of its words are in the prompt, and counts for the closest prompt only.

## When a signal is missing

Google Trends, People Also Ask and YouTube are read for the keyword with the most Google searches in the prompt's volume analysis, so the prompt needs its volume analyzed first. These weekly reads are off by default, and a self-hosted server can turn them on; until then only the Search Console card shows. A card that already has data keeps it. Search Console is read every night either way.

A card without its signal says why, for example **Connect Search Console to see real clicks** (with a **Connect Search Console** button for admins and managers), the first sync still running, or that it waits for the nightly keyword analysis.

## Track a People Also Ask question

Each People Also Ask question has a **+ Track** button for admins and managers. One click adds it as a tracked prompt in the prompt's topic, within your plan's prompt limit. A question your brand already tracks, even with different capitals, accents or punctuation, shows **Tracked** instead and isn't added twice.

## Demand

The KPI row's **Demand** card shows the same green bars as **Tracked Prompts**, with the prompt's Google searches a month. Point at it for its Google keywords and each one's monthly searches, in your brand's country: the ones made of the prompt's own words, which set the bars, and the broader searches that feed its topic. Search Console and the signals below don't change it.

The page no longer shows an **AI searches a month** card (removed 14 December 2026): AI assistants don't publish how often they're asked.

## How the signal level is scored

Each signal read gives 2 points when it's strong, 1 when there is some, 0 otherwise:

- **Search Console**: 1,000 impressions or more is strong, 100 or more is some.
- **Google Trends**: rising is strong, steady is some.
- **People Also Ask**: 4 questions or more is strong, 1 or more is some.
- **YouTube**: 100,000 views or more is strong, 5,000 or more is some.

The signals' level is **High** at 60% of the possible points or more with at least two signals read, **Medium** at 30% or more, and **Low** below. A signal that was read and found nothing counts; one never read doesn't.

## The signal level and the Priority Score

The signals' level, shown under the cards, feeds the Priority Score of the Action Center's actions about the prompt. **High** raises the score's demand part to at least that of a much-searched prompt, and **Medium** to that of a moderately searched one. **Low** leaves it as it is, because signals that found little don't prove nobody asks.

When a prompt's level changes, the brand's open actions are scored again that night, and **Why this priority?** names a High or Medium level.
