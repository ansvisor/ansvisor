---
title: Visibility’s Mentions tab
route: /dashboard/mentions
keywords: [mentions, sentiment, what ai says about you, praise, criticism, fix criticism, answers that skip you, brand mentions, mention rate, net sentiment, co-mentioned, mentions tab, search mentions, filter by prompt text, search keywords]
synonyms: [where AI names my brand, tone of AI answers, brand mentions in AI answers, how AI talks about us, mentions and sentiment page, mentions overview, mentions summary, answers view, may refer to another, brand name confusion, wrong company with my name, same name as another brand]
plan: all
updated: 2026-12-28
last_checked: 2026-12-21
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/mentions.mdx]
---
The **Mentions** tab of **Visibility** (it used to be the Mentions & Sentiment page) shows where AI answers name your brand, in what tone, and next to which competitors. Open it from the tabs under Visibility's header, or from **Visibility › Mentions** in the sidebar. It reads the answers your tracking already stores, so opening it or changing a filter never asks an AI model again. It has three views of its own: **Summary**, **Answers** and **Perception**.

## Filters

All three views share the same filters, for the brand active in the sidebar. The date range, at the right of Visibility's tabs, offers 24h, 7d, 30d (the default), 90d or Custom; a custom range's **From** and **To** appear in the filter bar, and it is read as whole UTC days. In the filter bar, each filter is a button showing its choice, such as **Platform: All**. **Platform** picks one AI platform or all of them. **Country** appears only when the brand tracks more than one country, and **Topic** only when it has topics. **Search** matches the prompts' text on every view (see below). The view and the filters are kept in the page's address, so a refresh or a shared link opens the same view. The date range, platform, country and topic come with you from Visibility's other tabs, and go with you to them.

## Search

On every view, **Search** is a small search button at the end of the filter bar: **Search prompts** on Answers, **Filter by prompt text** on Summary, which narrows every figure to the prompts with those words, and **Search keywords** on Perception. Point at it to see its name above it. Click it to open the box in its place. It stays open while it holds words, so a shared link with a search opens with it. Press Esc in an empty box, or click its **×**, to close it; the **×** also clears the words.

## Summary view

The **Summary** opens with a summary line on a dark card, as on Visibility: net sentiment and its change, the platform behind most of that change, and the competitors AI usually names next to you. At its end, **Ask why in Chat** opens Chat beside the page with that question and the line in its box, ready to send. Four cards follow: **Total mentions**, **Mention rate**, **Prompts with mentions**, and **Net sentiment** with its positive, neutral and negative split. **Mentions & sentiment over time** draws one point per day; the 24h view has no trend. **By AI platform** compares the platforms and notes when two platforms' net sentiment is 40 or more points apart. **Competitor framing** shows how often AI names each competitor and, under **Also names you**, how many of those answers name you too; your own row shows a dash there.

## Answers that skip you

Under the four cards on **Summary**, one bar holds every AI answer to your tracked prompts in the period. It opens with the share that name you, such as **25% of AI answers name you**. The bar shows the answers that name you, split into positive, neutral and negative, then the ones that skip you, the room left to win. Beside **Skip you**, the competitor AI names most often in those answers says in how many of them it is named, such as **Profound named in 219 of them**. When sentiment is off for the brand, the answers that name you are one part.

## What AI says about you

Under the four cards on **Summary**, **What AI says about you** quotes the passages around your brand in the newest answers that name it, grouped **Praise**, **Neutral** and **Criticism** by the answer's tone; each group shows how many answers it holds. It opens on Criticism when there is any. Each quote shows its platform, prompt and day, five at a time; **See all** opens them on **Answers**, filtered by that tone. On a criticism, **Fix** sends the answer to the Action Center as one action, quoting the passage, with tasks on the sources the answer cites. The card isn't shown when sentiment is off for the brand.

## Changes from the previous period

Every change compares the selected period with the period of the same length just before it. It is taken only on the prompts that were answered in both periods, so adding or pausing prompts doesn't show up as a rise or a fall.

## Answers view

The **Answers** view lists every answer that names your brand, 100 per page. Each row shows the prompt, the platform, the country when the brand tracks more than one, the **Mention context** around your brand, the **Sentiment**, the **Position** (#2 of 5 means named second of five brands), the **Co-mentioned** competitors, the topic and the date. The table's own controls, buttons like **Sort: Newest**, filter by **Sentiment** and **Co-mentioned**, **Group by** prompt or platform, and **Sort** by Newest, Oldest, Most co-mentions or Most negative. Click a row to open the full answer in a side panel.

## May refer to another brand with your name

An answer can name your brand while it means another company, a person or a place with the same name. When a new answer points clearly that way, a quiet note says **May refer to another** and your name, with the reason: the answer links the name to another company's site, or describes it as a person or a town. The note is on the answer and on its row in **Answers**. Above the table, a line counts them; **Show** lists only those, and **Show all** goes back. When in doubt, no note shows, and answers from before this check have none. The note never changes your mentions, visibility or sentiment.

## Help AI tell your brand apart

Three things help when AI mixes your brand up with another. Add **Organization** markup to your home page, with your name, logo and address. In it, list your official profiles under **sameAs**, such as LinkedIn, Wikipedia and Wikidata. If your brand qualifies for a **Wikidata** entry, make sure it exists and names your site as its official website. **Site Audit** checks all three: see **Organization profile links (sameAs)** and **Brand entity in Wikidata** in its report. AI engines take time to pick such changes up, so watch the count over weeks, not days. If the note names a site that is yours, add it on the **Domains** tab of your brand's settings, and the note goes away.

## When sentiment is off for a brand

Ansvisor's team can turn sentiment analysis off for one brand while your other brands keep theirs, for example when a brand's answers are hard to judge. New answers for that brand are then not analysed and count as neutral; answers analysed before keep their sentiment. The app shows no sentiment for that brand. On this tab, the summary line, cards, platform table, trend and **Answers** leave it out, and so do **Copy summary** and **Export CSV**. Elsewhere, Visibility's **Net sentiment** card, the Action Center's **Positive sentiment** KPI, the prompt, topic and cited page details, Competitors' head-to-head answers, and reports generated while it is off show none either. To turn it off or back on, contact Ansvisor support.

## Copy summary and Export CSV

On this tab, two icons sit at the right of Visibility's tabs; point at one to see its name. **Copy summary** copies the Summary as plain text: the filters, the summary line, the four figures and the period, ready to paste into a doc or a ticket. **Export CSV** downloads the answers that name your brand under the filters, one row per answer, up to 5,000 rows per file. From the Mentions view, the file also follows the table's sentiment and co-mention filters and its sort. Lines above the rows record the filters, the period and the counts. **Reports** opens the Reports page.
