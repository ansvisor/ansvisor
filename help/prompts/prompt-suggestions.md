---
title: Prompt Suggestions and Track All
route: /dashboard/prompts/suggestions
keywords: [monthly prompt limit, prompts written this month, how many prompts can ai write, writing limit, suggestion rules, my own rules, rules for prompts, only buying questions, 50 prompts, 25 prompts, pick the rest for me, first prompts, keyword behind a suggestion, green label, monthly searches on suggestions, locked suggestions, 0 left on your plan, plan limit reached, more questions your buyers ask, upgrade to see suggestions, not now, track on, pick platforms for suggestions, add all platforms, track all progress, pick pages, site pages, catalog only, picked items, start from, pick urls, pick products, pick categories, suggestion source, how many suggestions, suggestion count, 25 50 100, 250 suggestions, bigger list, keep suggestions, rows per page, more rows, next page, earlier suggestions, 200 suggestions, list full, model comparison, product comparison, x vs y, from ai searches, prompt suggestions, data sources, suggestions ready, connect gsc and ga4, first suggestions, add all, clear all, suggested prompts, source filter, product prompts, catalog suggestions, budget prompts, price tiers, where to buy, store questions, generate by topic, edit suggestion, regenerate prompts, suggestion language, discover new areas, new topics, find new topics, new prompts, get prompt ideas, funnel stage, tofu, mofu, bofu, balanced, mixed, find new prompts, list runs low, fill up suggestions, chatgpt follow-up, follow-up questions, export csv, download suggestions, chatgpt fan-outs, fan-out searches, searches chatgpt ran, high frequency searches, suggestions from search console only, suggestions from analytics only, source counts, visibility gaps, close gaps, rising on google trends, prompts rivals win, your own keywords, use my keywords, prompt data sets, ansvisor prompt data sets, prompts for my industry, google searches a month]
synonyms: [prompt ideas, recommended prompts, new prompt ideas, suggest queries, ai generate prompts, prompts for a topic, suggestions in the wrong language, prompts in turkish, empty topics from suggestions, top of funnel prompts, bottom of funnel prompts, prompts by buyer stage, more suggestions, suggestions ran out, questions chatgpt suggests, chatgpt next questions, what chatgpt searched, chatgpt web searches as prompts]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/prompts.mdx, web/src/lib/prompts/locked-preview.ts, server/src/lib/catalog-suggestions.js, web/src/lib/label-tones.ts, web/src/lib/actions/discover-topics.ts, web/src/lib/funnel-stages.ts, server/src/lib/follow-up-suggestions.js, server/src/lib/fanout-suggestions.js, server/src/lib/gap-suggestions.js, server/src/lib/data-set-suggestions.js, server/src/lib/suggestion-source-counts.js]
---
**Prompt Suggestions** gives you new prompts to track. Open it from the **Suggestions** tab of the **Prompts** page, after **Tracked**; the number beside it is how many suggestions are waiting. Each refresh writes a list of up to 100 prompt ideas (50 on a plan that tracks up to 50 prompts, but always 100 during the free trial), each with a topic label and a one-line reason. Your first list is written by itself: right after the two-step setup, or a few minutes after your brand's first results come in.

## Where suggestions come from

Suggestions come from eight sources. The sources filter (**All sources**) shows one of them, **From your data** for both Google sources and your catalog, or **Ansvisor Agents only**:

- **Ansvisor Agents**: written by AI from your brand and tracking data. Track one to see its **Demand** level.
- **Google Search Console**: queries people search, with impressions over the last 28 days.
- **Google Analytics (GA4)**: pages that earn revenue or conversions, or already get AI visits, with that evidence on the row.
- **Product catalog**: an online shop's questions about its categories and top products. The **Shopping** filter shows them.
- **ChatGPT follow-ups**: questions ChatGPT suggests after your answers.
- **ChatGPT fan-outs**: web searches ChatGPT ran while answering your prompts.
- **Gaps**: prompts whose AI answers name rivals and rarely you.
- **Prompt Data Sets**: prompts for your industry.

When Search Console or Analytics is connected, a share of each refresh is drawn from their data.

## Your first 50 prompts

For a new brand's first two weeks, a bar under the list counts the prompts you've picked, those from setup included, such as **25 of 50 picked**, for admins and managers. On a plan that tracks fewer than 50, it counts up to your plan's number.

Press **+** on the questions your buyers would ask. The first one asks which platforms to use; the rest of your first prompts use the same ones, and **Change** picks others for the next. AI is asked each one within a minute, on any day until you reach 50, so you don't wait for the daily run.

**Pick the rest for me** adds what's missing in one go: for every five, two near a purchase, two comparing and one learning, spread over your topics. **×** closes the bar for good. Once all are picked, **See answers** opens your tracked prompts.

## Google searches on your first list

Some prompts of your brand's first list carry a green label, such as **running shoes 12K/mo**: the Google search behind the question, and about how many times a month people in your brand's country make it. Point at it for the full figure.

Only keywords with at least 50 searches a month show, each on one prompt; a prompt without a label can still be worth tracking. These are Google searches, not AI ones: AI engines don't share theirs. Later lists don't carry the label. A self-hosted install needs DataForSEO's keys for it.

## Questions ChatGPT suggests next

ChatGPT often ends an answer with follow-up questions it suggests to the person, such as "Would you like me to compare these tools?". Ansvisor keeps them from your tracked ChatGPT answers. Those suggested after at least two answers in the last 30 days, and not yet tracked, are written as prompts and marked **ChatGPT follow-ups**. Hover the label for the question and how many answers suggested it. The **ChatGPT follow-ups** filter lists them.

They come from answers your tracking already gets, so they use no extra AI. They start once your ChatGPT answers have them, and appear with your next new list.

## Searches ChatGPT ran

While answering your tracked prompts, ChatGPT runs its own web searches. Pick **ChatGPT fan-outs** under **Source** in **Find New Prompts** to bring them in as suggestions, as ChatGPT searched them, most searched first. They use no AI. The year ChatGPT adds for fresh results is taken out; a model year, such as "2021 or newer", stays. Searches you track, are waiting, dismissed in the last 30 days or nearly repeat one are skipped.

Each is marked **ChatGPT fan-outs**, says how many answers searched it, and names a prompt it was searched for. One searched in five answers or more also says **High frequency**. The **ChatGPT fan-outs** filter lists them.

## Close your gaps

A gap is a tracked prompt whose AI answers keep naming your rivals and rarely you: in the last 14 days, rivals in at least half of its answers, you in one in five at most, over two days or more. A single bad day is never a gap.

Pick **Gaps** under **Source** in **Find New Prompts** to get up to three suggestions for each, widest gap first. They ask a nearby need, never the same prompt, and stay on what you offer. Lists from **All sources** draw on your gaps too.

Each is marked **Gap**, with how many answers named rivals and you, such as "Rivals 5/6 · You 0/6". Hover the label for the prompt it came from. **Rising** means its keyword is up on Google Trends over the last 12 months. A gap written from rests for 30 days.

## Prompts for your industry

**Ansvisor Prompt Data Sets** are prompts we wrote for an industry from what people search on Google. Pick it under **Source** in **Find New Prompts**. It starts on your brand's industry; **Industry**, the line under it, picks another. While no industry is ready, it says **Soon**.

Only prompts that fit what your brand offers come in, so a list can be shorter than you asked for. Ones you track or have waiting are left out. If your suggestions are in another language, they are translated.

Each is marked **Prompt Data Set**, with the Google searches a month behind it, worldwide. Hover the label for the keywords. These are Google searches, not AI ones: AI engines don't share theirs. The **Prompt Data Sets** filter lists them.

## Label colours

Each source's label has its own colour: **Google Search Console** green, **Google Analytics (GA4)** orange, **Gap** rose, **DataForSEO** purple, **Prompt Data Set** indigo, **Business Hub** teal, and **ChatGPT follow-ups** and **ChatGPT fan-outs** cyan. Your own topic labels and **Product catalog** labels are gold. **Ansvisor Agents** and the goal labels, such as **Capture demand**, stay plain.

## Your data sources

At the top right of the **Prompt Suggestions** card, **From N sources (i)** says how many sources feed your suggestions now: your AI answers and the competitors in them, our search data and, on an online shop, your product catalog. While Search Console or GA4 isn't connected, **Connect** stands beside it and opens **Settings › Integrations**: Ansvisor then also suggests topics and prompts from your site's searches and visits.

Click it for each source's card, those always on first, then those you connect, each with its status or **Connect**, **Map property** or **Add feed**.

## Prompts or New topics

The switch beside the card's title has two views, each with its count:

- **Prompts**: questions your buyers ask AI, for the topics you track. Add one with **+** and we track it.
- **New topics**: subjects you don't track yet, for admins and managers on a plan with topic suggestions. Add one and it comes with its own prompts.

New topics lists every idea, those from your own data first: **From your catalog**, then **From AI searches** (searches AI engines made while answering your prompts), then **AI research**. A new brand's first ideas come by themselves once its first answers are in. **Find New Topics** gets up to 10 fresh ideas, and **×** dismisses one. Links from the Topics tab and Today open this view.

## Add a topic with its prompts

**Get prompt ideas** writes five prompts for a topic, all ticked. Pick **10** or **25** beside **How many** to write that many instead. On an online store, questions asked right before buying are marked **Buying**. Untick or edit any, then **Add topic and N prompts** adds the topic and those prompts together: if the prompts can't be added, neither is the topic. Their first answers come within 24 hours. **Cancel** saves nothing.

You never need a new topic to add prompts: the suggestions under **Prompts** go to the topics you have.

## Shopping suggestions from your catalog

For an online shop with a product catalog, each refresh adds three kinds of suggestions, marked **Product catalog**:

- the questions a shopper asks before buying in a category, using its price band. A category with a wide price range gets a question at each budget shoppers name in it, such as "best phones under 50,000 TL" and "under 100,000 TL";
- buyer questions about the products that sell most, or that AI shopping answers show most;
- model comparisons of two of them (see below).

Every refresh for an online shop also suggests a few questions where AI picks a store, such as where to buy an original product with warranty, or the most reliable online store for a category. Those answers are where your store can be named.

Each row names what it's about; hover **Product catalog** for more. A product one of your prompts already names isn't asked about again.

## How much of a list comes from your catalog

About one in five of each new list comes from your catalog, up to four questions a category. A line above the list says how many this list has, with **Show** to list them, or that your next list brings them, with **Find**.

## Model comparisons from your catalog

Shoppers often ask AI to choose between two models. Each refresh pairs two of your top products from the same category, both selling or both shown on AI shopping cards, and asks the question a shopper would, such as "Trail 40 or Summit 45 for a long hike?". It is written in your brand's language, like every suggestion.

A category gives two comparisons at most, six in all, with different products first. A pair is asked once, whichever product comes first. A pair you already track, named together in one of your prompts, or dismissed isn't suggested again; neither is one still waiting when the list fills up. Add one and both products stay linked to the prompt.

## A brand without topics

Suggestions are written for a brand's topics. If the brand has none, **Generate Suggestions** and **Find New Prompts** ask you to add a topic first and open **Prompts › Topics**, without using any AI.

## Add, dismiss or refresh suggestions

Use the search button (**Search prompts**), at the right of the card's title, to open a box that narrows the list, **+** to add a suggestion, **×** to dismiss it and **Find New Prompts** to add a fresh list. **Clear All** asks first, then dismisses every suggestion listed. Admins and managers can add and generate suggestions; analysts can also dismiss them. Those from Search Console, Analytics or ChatGPT follow-ups stay hidden for 30 days once dismissed.

A suggestion's topic label becomes one of your topics only when you add one of its prompts. Suggestions you dismiss or clear leave no new topic behind.

The first **+** asks which platforms to use; the next ones use the same, and **Change** in the note picks others.

A prompt added with **+** gets its first results with the next daily run. A new brand's first 50 are asked within a minute.

## Choose where to start

**Start from**, at the top of the **Find New Prompts** menu, has these choices:

- **Data**, picked for you: the sources, stage and count below it.
- **Topics**: pick topics and get prompts for each.
- **Pages**: pick your site's own pages. An online shop whose catalog is read has **Products** instead, for its categories, products and pages.
- **Keywords**: paste or upload your own keyword list.

## How many to find

**How many**, above the button in the **Find New Prompts** menu, picks 25, 50, 100 or 250 suggestions for the next list. It starts on your plan's full list: 100, or 50 on a plan that tracks up to 50 prompts and during the free trial. **250** is for plans that track 1,000 prompts or more, such as Enterprise, and is never picked for you. Hover the **i** beside it for your plan's most.

## How many prompts AI writes a month

On Ansvisor's cloud, a workspace has a monthly number of prompts AI writes when you ask: 500 on Starter, 2,500 on Growth, 20,000 on Enterprise and 250 in a free trial. **Find New Prompts**, **Topics** and your own **Keywords** share it. The line *340 of 2,500 prompts written this month* in each of them shows where you are.

Prompts you type or import don't count, nor do lists that fill up on their own. A prompt counts once it is written, also if you don't track it. With fewer left than you ask for, that many are written.

Once the month is used, asking again shows the larger plans to an admin. The count starts again with your plan's month; hover the **i** beside the line for the date. Self-hosted Ansvisor has no monthly number.

## Set rules for your suggestions

**Your rules** in the **Find New Prompts** menu, above the button, says how many rules apply. Click **Edit** to write your own, one per line, such as "No questions about rentals" or "Keep prompts short". **Buying only**, **Keep them short** and **Use city names** add a ready one. It is optional.

Every prompt suggested for the brand from then on follows them: **Find New Prompts**, **Topics**, your keywords, a page's prompts and lists that fill up on their own. ChatGPT's searches keep their words, and those about a subject you ruled out are left out. Suggestions already waiting and prompts you track don't change. Rules are the brand's, shared by your team; admins and managers edit them. **Settings › Content** has separate rules for content.

## Pick where a list comes from

**Source** in the **Find New Prompts** menu picks where the next list comes from:

- **All sources**: your AI answers, rivals, Search Console, GA and the catalog, as before.
- **Catalog only** (online shops): every suggestion from your catalog's categories and products.
- **Gaps**, **Google Search Console**, **Google Analytics**, **ChatGPT fan-outs** or **ChatGPT follow-ups**: that source alone, with how many items it has. One not connected or with nothing new is faded; its **i** says why.
- **Ansvisor Prompt Data Sets**: prompts for an industry.

The choice lasts while the page is open. It uses as much AI as any list, except **ChatGPT fan-outs**, which use none: pick it, then **As ChatGPT searched them**.

## Pick pages, categories or products

**Pages** or **Products**, under **Start from**, opens a window. An online shop has **Categories** and **Products** tabs. The **Pages** tab lists your site's pages from Google Analytics, most visited first. Without Analytics, it lists the pages your sitemap and AI answers name, most cited first, once your first tracking run has read them. The list asks the questions they answer, marked **Picked page**. Tick up to 25 in all, then **Find** writes the list from those only.

Open the menu again and the box says how many are picked. **Find prompts** then writes from the same ones; click **Data** to go back to the sources.

## What "8 new searches" means

The number beside **Google Search Console** in the **Find New Prompts** menu counts Google searches that showed your site in the last 28 days and that no prompt covers yet. It is 20 at most, as a list takes up to 20 of them. Searches seen only a few times are left out. A source still being counted shows its last number, or a grey bar until its first one is in: you can pick it meanwhile.

## Start from your own keywords

**Keywords** in the **Find New Prompts** menu, or **Use my keywords** when the list is empty, turns your keyword list into prompts. Ansvisor groups the keywords, shows you the groups with a topic and a funnel stage each, and writes prompts only for the ones you keep. See **Prompts from your own keywords**.

## New lists add up

Suggestions stay until you add, dismiss or clear them. **Find New Prompts** puts its new list on top, under a **New** heading, and your earlier suggestions stay below under **Earlier**, so two lists of 100 make 200. A list keeps up to 500 suggestions waiting; past that, track, dismiss or clear some before finding more. New suggestions don't repeat ones already waiting.

The list shows 50 rows a page. Under it, **Rows per page** changes that to 100, 250, 500 or 1000; your browser keeps the choice. **Track All** and **Clear All** take every page.

## Download the suggestions

The download icon (**Export CSV**) at the top of the page saves your suggestions as a CSV file. It holds every suggestion waiting for the brand that the sources filter, the stage filter and the search keep, not only the rows on screen, however long the list. Each row gives:

- **prompt**, as edited if you changed it, and its **source**;
- **topic** and **funnel_stage**;
- **demand**: high, medium or low compared with the other suggestions waiting, blank when unknown and for **Ansvisor Agents** suggestions, as on the screen. The file never shows search numbers;
- **reason**, **created_at** and **status**.

When no suggestion is waiting, the icon is faded and says why. **Tracked**'s own icon still saves your tracked prompts.

## Where the controls are

The search sits at the right of the card's title. The row below holds the sources filter, the language and the stage filter on the left, and the buttons on the right. In a long list, the rows scroll inside the card, so the title, search and buttons stay in view.

## The language suggestions are written in

Suggestions are written in your brand's content language, with their topic labels and reasons. Admins and managers can pick another beside **Find New Prompts**, or above **Generate Suggestions** when the list is empty, for example when the brand was set up in the wrong language. Any common language can be picked: type its name in the picker's search box. The language picked writes the next list on this page; new suggestions on their own keep the brand's. To change it for good, change the brand's content language in **Settings › Brands**.

## New suggestions on their own

When every group of prompts already has a content opportunity, Ansvisor writes a fresh list by itself after the daily run, so you have new prompts to add and new opportunities can follow. It does that at most once a week, only when no suggestion is waiting for you, and for a brand with a topic. The **Suggestions** dot in the sidebar then shows there's something new.

A full new list also comes when your plan renews: on the first night of each billing period, Ansvisor adds a fresh list on top of the suggestions still waiting.

A new brand doesn't wait for the night: its first list comes a few minutes after its first results, and shows under **Opportunities** on **Visibility** too.

## When the list runs low

Once adding prompts leaves fewer than 20 suggestions waiting, Ansvisor fills the list up again, back to its full size: 100, or 50 on a plan that tracks up to 50 prompts. The suggestions still waiting stay, and the new ones join them, in the language picked on the page. They are written for the stage you last asked **Find New Prompts** for in this browser, such as **Choose · BOFU**, or for **Mixed** if you haven't picked one. A note says how many came.

It happens at most once a day for each brand, for admins and managers in a workspace that isn't read-only. **Find New Prompts** is there for more at any time.

## Edit a suggestion before adding it

Admins and managers can change a suggestion's words before adding it. Click the pencil beside its text, edit it, and press Enter or the tick to keep it; Esc or the cross drops the change. The row then says **Edited**, and **+** and **Track All** add it as you wrote it, under the suggestion's topic.

## Generate prompts by topic

**Topics**, at the top of the **Find New Prompts** menu (or **Generate by topic** when the list is empty), lets admins and managers pick some of the brand's topics, each showing how many prompts it already tracks. Under the list, **How many** picks 25, 50, 100 or 250 prompts in all, up to what your plan writes at a time (50 in a free trial), shared evenly among the topics.

The prompts are listed at the top of the suggestions, grouped by topic. Untick the ones you don't want now, edit any text and click **Add selected**: each is added under its topic, at the brand's location. The ones left unticked join your suggestions. **Regenerate** writes them again; **Dismiss** drops them all. Nothing is saved until you click **Add selected**.

## More prompts for a large topic

A topic can grow to hundreds of prompts, so you never need a new topic to add more. **Topics** reads the prompts each topic already tracks and writes new angles: comparisons and alternatives, the best options for a use or a budget, how-tos and problems, buying decisions. A prompt that repeats one you track, even with other capitals or punctuation, is left out, so you may get fewer than you picked. With more topics than prompts, the ones that track the fewest get them.

## Suggestions for a funnel stage

Every new list is written for the stages of the buyer's funnel, the ones the **Funnel stage** filter on **Visibility** uses: **Learn · TOFU**, people learning about a need; **Compare · MOFU**, people comparing options; and **Choose · BOFU**, people ready to pick one.

- **Find New Prompts** asks which prompts to find. **Mixed**, the recommended choice, writes an equal share of each stage. Or pick **TOFU**, **MOFU** or **BOFU**: a line under the row says what it means, with an example question. **Find prompts** then starts the search.
- **Generate Suggestions**, and the first list a brand gets, write **Mixed**.
- In **Generate prompts by topic**, **Funnel stage** starts on **Mixed**. On an online shop, **Learn** has no buying questions and **Choose** has more.

Each new suggestion wears its stage; **All stages**, beside the sources filter, narrows the list to one. The stage only shapes how each question is asked, not the data sources used.

## Add every suggestion at once

**Track All** adds every suggestion listed to **Tracked Prompts**, and the added ones leave the list. Like **Clear All**, it asks first and acts on what's listed, so a source filter or a search narrows it.

The question says how many it adds and what they use: each prompt is tracked at your brand's location, so it uses one of your plan's prompt locations. For example, "Uses 5 of your 3 prompt locations left · 3 go now · 2 wait because the plan is full". On a plan with no limit, that line is left out.

## Pick the platforms, then let it run

**Track on** in the question shows every platform your plan includes, each picked, as a chip. Click a chip's **×** to drop it; it stays below with a **+** to bring it back. **Track now** adds them and asks the AI engines right away; **Just add** waits for the next daily run. They run only on the platforms left. Change them later in **Tracked Prompts**: tick the rows, then **Platforms** in the bar.

The whole list is added in one go, up to 500 suggestions. A note says it's running, and it keeps going if you leave the page. When it's done, a note says how many were added. A suggestion your brand already tracks isn't added twice: it stays in the list, and the note says how many.

## When your plan's prompts are full

When **Track All** reaches your plan's limit, the suggestions past it become prompts **Waiting · plan full**, kept but not tracked. An amber note above the list says how many were added and how many wait.

A waiting prompt never starts by itself. **Go to Tracked Prompts** opens the list, where admins and managers can **Make room**, or raise the limit: Starter upgrades, Growth adds more tracking, and Enterprise asks us.

## Locked suggestions at your plan's limit

Once you track every prompt your plan allows, the card's title line says **0 left on your plan** in amber. The first 3 suggestions stay readable, with a lock in place of **+**: hover it to see that you can remove a tracked prompt or upgrade to track it. **Track All** is hidden.

The other suggestions are locked: their text is hidden and only their funnel stage shows. A card over them says how many more questions your buyers ask AI, with figures from your own data: how many are **Choose · BOFU**, the Google searches a month behind them, and how many name one of your competitors. **Upgrade** takes you to the next step for your plan. **Not now** folds the card to one line for 7 days. **Export CSV** then holds only the readable suggestions.

Read-only workspaces don't show this.

## How AI suggestions are written

The suggestion engine considers five signals:

1. Your brand's name, description and language.
2. Your tracked prompts, so it doesn't repeat them.
3. Your topics, so it reuses their labels when relevant.
4. The competitors named most in your recent tracked AI answers.
5. The estimated volumes of your tracked prompts, so its own estimates stay in proportion.

Many suggestions are worded as someone who wants what you offer would: "I'm looking for a two-bedroom flat for rent in Leeds" for a listings site, the best tool for a job for software. A clear brand description in Settings makes them fit better.

A prompt is asked every day for months, so suggestions leave out years such as "in 2026". Only a product's own model year may appear, such as "2026 model SUV".
