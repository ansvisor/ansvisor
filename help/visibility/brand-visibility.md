---
title: Visibility and its Overview tab
route: /dashboard/insights
keywords: [brand visibility, ai share of voice, leads on prompts, you vs rivals, rivals by platform, chosen first, who does ai name first, prompts where a rival is first, highlights, hide highlights, rival alerts, competitor passed you, you overtook, recover, first measurement, first days, trend from day 3, tracked ai answers, how many ai answers, answer count, coming back to visibility, keep date range, remember filters, open actions on a card, kpi actions, prompts with a mention or citation, pin metrics, metric row arrows, slide metrics, named first, citation share, win rate, pinned cards, show all metrics, waiting for answers, answers arriving, overview tab, what to do first, next goal, do these first, hide suggestions, show suggestions, mentions tab, citations tab, product visibility tab, answer engine insights, visibility score, key metrics, leaderboard, by AI platform, data health, missing answers, retried answers, failed answers asked again, catch up, caught up answers, prompts a platform keeps leaving empty, repeated gaps, no ai overview, no ai answer shown, topics vs competitors, completed actions on the trend, action markers, own notes, notes on the trend, add note, campaign note, what happened that day, share of funnel, funnel share change, funnel stages, funnel stage filter, learn compare choose, tofu, mofu, bofu, top of the funnel, lost and won prompts, lost prompts card, won prompts, where is the lost tab, opportunities, how opportunities are ordered, opportunity volume, first suggestions, writing your first suggestions, filters, run all, run every prompt]
synonyms: [visibility page, AI visibility report, analytics hub, insights page, dashboard overview, visibility dashboard]
plan: all
updated: 2027-01-02
last_checked: 2027-01-02
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/answer-engine-insights.mdx, docs/guides/competitors.mdx, docs/guides/prompts.mdx]
---

**Visibility** is the main analytics page for a brand (it used to be called Brand Visibility, and before that Answer Engine Insights). It has three tabs, **Overview**, **Mentions** and **Citations**, and a fourth, **Products** (Product Visibility), for brands that sell online. The Overview, described here, is your daily view of how AI answers treat your brand across your tracked prompts, and where to act next. Each time you come back, Ansvisor opens on **Prompts › Tracked Prompts**; Visibility is first in the **Analytics & Data** group of the menu, with Prompts right after it.

## The tabs and how to reach them

The tabs sit under the page's header. In the sidebar, **Visibility** under **Analytics & Data** opens and closes a group with the same entries, **Overview**, **Mentions**, **Citations** and, for an online shop on a plan with it, **Products**; it is open whenever one of them is showing.

Each tab loads its own data when you open it, and shows a placeholder while it loads. The date range, AI platform, country and topic you picked stay set when you switch tabs; Mentions has no **All** range, so it opens on its 30 days instead. **Products** keeps its own filters. On **Overview**, a part that can't be read is read again by itself a moment later, and shows as loading meanwhile. A tab or part whose data still can't be read says so, with **Retry**, and the other tabs keep working.

## Coming back to Visibility

Leave Visibility for another page, such as **Prompts**, and come back with **Visibility** in the menu: the Overview opens on the date range, funnel stage and filters you left it on, in the same browser tab. With another brand active, only the date range and funnel stage carry over. Figures you already opened show at once, then refresh in the background. A new browser tab starts from the defaults.

## The header

The header is the same on every tab: the brand's name, when the last run finished and when the next is due. At the right of the tabs, after the date range, the page's actions are icons; point at one for its name, or for why it can't be used yet. **Reports** opens the Reports page. On the Overview, **Formulas** explains how every number is calculated, and **Export CSV** downloads the answers behind the tab, with its filters.

A self-hosted instance also has **Test Single Prompt** and **Run All**, for admins and managers to start a run. **Run All** asks first: it says how many active prompts it runs, on which platforms, and up to how many answers that makes (one per prompt, platform and location). Each answer is a paid request on your own AI keys, so nothing starts until you click **Run All** in the question.

## A paused brand, or no new run

When the brand is paused, or its last run finished more than 36 hours ago, its figures stay on screen, dated. The header says **Last data** and the day, then **tracking paused** or when the next run is due. The date range's **24h** reads **Last data:** and that day. The key metric cards, the **Leaderboard** and **By AI platform** show no change against the period before, **What won and lost you points** is left out, the summary line says the day it is as of, and **Your next goal** and the first moves wait for new answers. The **Mentions** tab's overview shows no changes either. Once a run brings new answers, everything shows as before.

## Highlights

**Highlights**, under the filters, keeps what stands out in one card: the summary line, then up to two lines about a competitor that passed you and the week's sharp changes. **Show more** at the card's foot lists the rest. The heading counts what went up and down, a competitor that passed you among the falls. The eye icon on the heading hides the card or shows it again; the heading and its counts stay. It stays as you leave it, per brand, on all devices. Your teammates see their own choice.

## What to do first

The top of the **Highlights** card shows what to do first. It starts as one line: your Visibility score and rank, what moved, and **Ask why in Chat** on its right. **Show suggestions** opens your next goal and **Do these first**; **Hide suggestions** (the arrow at its corner) folds it back into one line. It stays as you leave it, open or one line, per brand, on all devices.

## Your next goal and first moves

**Your next goal** names the brand right above you and the points to pass it, such as **Pass Acme for #5**, as on **Competitors**. At #1 it says **Stay #1**.

**Do these first** lists up to three moves:

1. The AI platform where that rival leads you most: **Build my plan** opens Chat with the goal, ready to send.
2. The topic you trail its leader in most: **Create content** writes a content suggestion for it, then its draft.
3. The first item on **Opportunities**: **Review & track** opens it there.

A move without data doesn't show. **Create content** and **Review & track** are for admins and managers.

## Your goal's period

Your next goal names the period it's set over, such as **Your next goal · last 24 hours**. Over the same date range, **Competitors** sets the same goal, and the range carries between the two pages: **Head-to-Head** opens Competitors on this range, and **Open this period on Visibility** there opens this tab on its range. With a topic, region or AI model filter on, the goal adds **with your filters**: it's set over the filtered answers, like the **Leaderboard** below it, while Competitors has no filters, so its goal can differ.

## The summary line

Under your goal, one line says what moved **Since yesterday**, or since the week, month or period before: your Visibility and where it came from, such as **Visibility up from 11**, and the platforms that moved most, such as **Google AI Mode 37/100, up from 25**. On a brand's first measurement, it says **First measurement · no earlier period to compare**, and no card shows a change until there is one. At its end, **Ask why in Chat** opens Chat beside the page with that question and the whole summary in its box, ready to send. **Copy summary**, the icon after it, puts that summary on your clipboard. While the card is one line, the line also shows your Visibility score and rank.

## Rival alerts

Under the summary line, a line names a competitor that passed your 7-day visibility, such as **Acme passed you**, with both scores and the nightly runs it was seen in. It shows only once the pass has lasted at least three runs in a row, never for one day's swing. **Recover** opens the Action Center action the pass started; until there is one, **Why?** opens the signal instead. When more competitors passed you, **+2 more** lists them in **Signals**. A green line, **You overtook Bravo**, names a competitor you passed this week; **See** opens your comparison with it. The **×** closes a line for a week in this browser.

## A brand's first days

Until a brand's answers cover three days, a trend has only a point or two and a change compares a day with a day. So on a new brand's first two days the Overview shows its first measurement instead:

- The trend and the **Leaderboard** move up, right under **Highlights**, above the key metric cards.
- In the trend's place, **First measurement** shows your Visibility score as a gold bar beside your strongest six competitors, with your rank and how much more the leader scores, such as **Acme scores 14 more**.
- The key metric cards say **first measurement** instead of **vs previous period**, with no change and no small daily line. The **Leaderboard** shows no change.
- The summary line says **First measurement · trend from day 3**, without what moved most.

From day 3, the trend line and the changes show as usual.

## The key metric cards

Twelve cards, most with their change **vs previous period** and a small daily line:

- **Visibility**: your score from 0 to 100, and your rank among the tracked brands, or, before you track competitors, how many prompts you appeared in. It opens the **Visibility Breakdown** panel.
- **Mentions** and **Citations**: how often answers named your brand and cited your pages. They open their tabs.
- **Net sentiment**: the positive minus the negative share of the answers that name you. It opens **Mentions**.
- **Tracked prompts**: the prompts answered in the period; on plans with a limit, a bar shows the prompt locations in use. It opens Prompts.
- **Tracked AI answers**: the AI answers your prompts got, rounded down, such as **19K+**.
- **Coverage**, **Share of voice**, **Avg. position**, **Citation rate**, **Named first** and **Citation share**.

A rate based on fewer than 20 answers says **Low sample** and shows no change.

## The cards' row and pins

All twelve cards sit on one row, each with a filled daily line. **Scroll right to see more** shows while cards wait at the end. A thin line on each card's top shows its change: green better, orange worse, yellow held. As many as fit show at once; the round black arrows at the row's ends slide to the rest. Your pinned cards come first: at the start, Tracked prompts, Tracked AI answers, Visibility, Mentions and Citations, then Share of voice, Avg. position, Coverage, Citation rate, Citation share and Named first. **Net sentiment** stays last. Click a card's pin to move it to the front, or back to its place. Up to five cards are pinned; pinning one more sends the oldest back, and one always stays. Your pins are kept on your account, so they follow you to every device and brand.

## Coverage and the rates

**Coverage** says in words where you appear, such as **You appear in 15 of 60 prompts**. Coverage, **Share of voice**, **Citation rate**, **Named first** and **Citation share** show what the share was before, such as **up from 20%**, so it isn't read as a number of prompts. **Visibility** shows **/100** after its score, and **Mentions** and **Citations** say how many more or fewer, such as **1.7K fewer**.

When answers came in but none names you yet, **Net sentiment**, **Avg. position** and **Named first** say **Not named yet**: they're measured in the answers that name you, and fill in once one does.

## The answers behind a card

Under the **Visibility** card, **Based on N answers · See answers** (N rounded down, such as **1.6K+**) opens the **Visibility Breakdown** panel on its **Answers** tab: the answers the score is read from, for the same range and filters. Under **Mentions**, **N answers name you · See answers** lists the answers that name your brand. Open any of them in full from there. Each prompt counts once a day on each platform and location: if it got two answers the same day (UTC), the later one is counted and listed.

## Open actions on a card

**Visibility**, **Mentions**, **Citations**, **Share of voice** and **Net sentiment** each serve an Action Center KPI. When that KPI has open actions (new, in progress or on hold), the card shows **N open actions · View** at its foot. **View** opens **Actions** with only that KPI's actions listed, under a **KPI** chip. The other cards have no KPI of their own, so they show no count.

## Visibility trend

The trend and the Leaderboard are shown once you track competitors; until then, a card links you to adding them.

The trend draws your Visibility over the date range as a bold dark line, its logo ringed in gold, next to your competitors' thin grey lines, each ending in its logo. Point at a competitor, on the chart or its chip, to bring its line forward. Admins and managers can **Pin** up to 5 competitors to keep on the chart; with 5 pinned, ticking another replaces the oldest pick. Without pins, the strongest four are shown. Outside the 24-hour view, the chart also marks the days prompts were added and your Action Center goal for AI visibility, if one is set.

## Completed actions on the trend

The trend also marks the latest three days on which actions were completed, each with a ✓. The list under the chart names them. Click a day with one action to open that action, or a day with several to see the completed actions. Clicking a ✓ on the chart does the same. Actions belong to the whole brand, so the topic, region and model filters don't change these marks.

## Your own notes on the trend

Write down what happened outside Ansvisor, such as a new site, a campaign, a price change or press coverage. Admins and Managers click **Add note** under the trend, pick the **Day** and give it a **Title**; **Details** are optional. The day gets a small paper icon on the chart, one icon even with several notes, and the list under the chart names the latest five days. Click either to read; there you can also edit or delete.

Everyone who can see the brand can read its notes. Only days inside the date range are drawn, and the filters don't change them. When you ask Chat why a number moved, it sees the notes of the compared days as context, never as a proven cause. **Reports** can print the period's notes too: switch the **Notes** section off to leave them out.

## A goal with a date

Admins and Managers click **Set a goal** under the trend, pick a measure (**Visibility score**, **Leaderboard rank** or **Share of voice**), a target and an end date at least two weeks away. With a score target already in the Action Center, the button reads **Date the goal**. A brand has one goal, and it is the same number as that KPI's target.

The line under the chart shows the start, now, the target, the days left and a status. Start and now are 7-day averages over the same prompts, so adding or pausing prompts doesn't move them, nor do the page's filters.

## What the goal's status means

- **On track** or **Behind**: the change so far against an even pace to the target. It is not a forecast.
- **Reached**: the last 7 days meet the target.
- **Too early**: the goal's first two weeks.
- **Too few answers**: too few of the same prompts were answered in both weeks.
- **On hold**: the brand is paused.
- **Time’s up**: the end date passed. The result stays until you set a **New goal**.

The goal also shows in the Monday summary and in reports.

## Rolling and Daily trend

**Rolling**, the default, plots each day as your score over the window of the selected length ending that day, so the last point equals the headline; its tooltip names the window and its answer count. **Daily** scores each day on that day's answers alone, with the count in the tooltip; a hollow dot marks a day with fewer than 20 answers (**Low sample**). Daily moves can come from a different mix of prompts or platforms, or from runs that didn't finish, so they aren't a like-for-like change. The headline stays the score for the whole period, shown as a dotted line in Daily. Your choice is remembered in this browser.

## Leaderboard

The **Leaderboard** ranks you against your competitors, with each brand's score, change, Coverage and share of voice. Each brand's line also counts the prompts it shows up in, mentioned or cited, out of the prompts with answers in the period, such as **20/200 prompts**. A score's change says where it came from, such as **↑ from 11**. Under your row it shows how much more you need to pass the brand ahead, such as **4.1 more to pass #2**, and the platform where that brand leads you most.

**Head-to-Head** opens the **Competitors** page on the same date range. A competitor's name opens it with that competitor selected. Before a brand has competitors, **Head-to-Head Comparison** appears in the Leaderboard's place and opens the same page.

## You vs. rivals

Under the trend and the leaderboard, **You vs. rivals** lists every tracked brand, with its logo, on one metric; your row is marked **You**. Pick the metric with the tabs:

- **Visibility**: the share of answered prompts each brand shows up in, under **All** and on each AI platform, ChatGPT, Gemini and Google AI Overviews first. Many platforms scroll sideways. Stronger gold marks higher values.
- **Share of voice**: each brand's mentions out of every tracked brand's mentions.
- **Position**: where AI usually names each brand, such as **#1.4**; lower is better, best first. **vs. the leader** shows how many places each brand trails. Every brand is measured alike, so your figure can differ slightly from the **Avg. position** card.

- **Chosen first**: who AI names first when people choose, described next.

There's no Sentiment tab: AI's tone is measured only for your brand.

## Chosen first

The **Chosen first** tab of **You vs. rivals** shows, of all AI answers to your Choose prompts (best-of and recommendation questions), the share that names each brand before any other tracked brand, under **All** and on each AI platform. **Named first** counts only the answers that already name you; Chosen first also counts the answers that leave you out. A line under the table says how many answers put none of these brands first.

**Prompts where a rival is first** lists the prompts whose answers name one rival first more often than you, as counts of answers, widest gap first. Click one to open it.

It always counts Choose prompts, whatever the **Funnel stage** filter; the other filters apply, and past dates work too. Under 20 answers it says **Low sample** instead of a rate; a platform with fewer than 20 shows a dash.

## AI share of voice

The **AI share of voice** card shows, of every tracked brand AI names in your prompts' answers, how often it names each one. The donut puts your share in the middle, beside the top five brands and **Others**. The line next to it follows your share against all rivals together over the range.

Its leaderboard lists every brand with its logo, **Mentions**, **Share**, what its share was in the period just before, such as **was 22%**, and **Leads on**: the prompts whose answers name that brand more often than any other tracked brand. A tie leads for nobody, and the 24-hour view has no **Leads on**. When a rival leads on more prompts than anyone, a note under the board names it: those answers are where your share can grow.

## By AI platform

**By AI platform** is a table with each platform's **Visibility**, **Change**, **Coverage**, **Share of voice** and **Avg. pos**. The row with the biggest drop is highlighted.

A platform with too few answers shows **Low sample** or **No runs this period** instead of numbers. Use the table to send your content work toward your weakest platform.

Each platform has one name everywhere in Ansvisor, in reports and e-mails too: Google's Gemini app is **Gemini**. Answers from an AI model asked directly, not through its app, have **API** after the name: **ChatGPT API**, **Gemini API** and **Claude API**.

## Data health

Under **By AI platform**, **Data health** shows that your data is complete: per platform, the **Expected** answers, those **Received**, those **Caught up** the same day, the **Missing** and the **Last answer**. Its header sums it up: "Last 7 days · 233 prompts in 237 prompt locations · 98% of expected answers received". A prompt tracked in two countries counts twice.

Expected is today's tracked prompts × their locations × the days since each was added, without the places a platform never answers from. The day a prompt is added counts only if it was asked. Paused days and a weekly prompt's other days aren't missing either. A day with no answer counts as not tracked, never as not mentioned. Today's answers count as they arrive.

**Last 24 hours** counts the last finished run, plus prompts tracked after it once their answers arrive. Data health follows the date range, region and topic you pick.

## Data health while the daily run goes on

While the day's run goes on, a line in **Data health** says **Today's answers are arriving**, with how many are in and a bar per platform. They join the table when the run ends.

## Prompts a platform keeps leaving empty

Under the Data health table, **Prompts a platform keeps leaving empty** lists each prompt that the same platform gave no answer on 2 or more of the last 7 days, even after Ansvisor asked again. Each row shows the platform, the empty days and why, for example "platform didn't answer", "no answer came back" or "answered from another country". The (i) explains the list. Five show first; **Show all** shows the rest.

**No AI answer shown** lists apart the prompts whose platform showed no AI answer on 2 or more days, such as a Google search with no AI Overview. That is a result, not an error.

The lists follow the region, topic and funnel stage you pick, but always look at the last 7 days. Weekly prompts aren't listed.

## Missing answers are caught up the same day

When a platform fails to answer a prompt, Ansvisor asks it again by itself, with nothing for you to press. A failed answer is asked again about 20 minutes later, at most twice. A couple of hours after the day's run ends, every prompt location still without an answer that day is asked once more.

A prompt is never asked twice on the same day once it has its answer, so catching up doesn't add answers beyond your plan. A Google search that shows no AI Overview is a result, not a failure: it isn't asked again. Paused brands, and workspaces without an active plan, aren't caught up.

In **Data health**, **Caught up** shows per platform the answers that came in this way, and a line under the table sums them up. **Missing** counts only what is still empty after that.

## What moved your score

**What moved your score** lists the platforms, topics and prompts that moved your Visibility most, under **Raised your score** and **Lowered your score**. Each row shows its own score before and after, and its effect on your overall score. A note counts the prompts added during the period, which aren't counted in the change. On a first measurement, the card says there is no earlier period to compare instead.

Click a row, or **Full breakdown**, to open the **Visibility Breakdown** panel.

## Share of funnel

The **Share of funnel** card splits your prompts into three stages by their intent:

- **Learn · TOFU**, the top of the funnel: how-to, what-is and problem-solving questions.
- **Compare · MOFU**, the middle: comparisons and X vs Y questions.
- **Choose · BOFU**, the bottom: best-of and recommendation questions, closest to a purchase.

Each stage shows your share of the brand mentions (the Share of voice card's), and the competitor named most there, marked **Behind** when it leads you. Beside your share is what it was in the previous period, such as **was 50%**: green up, red down. A stage under 20 answers says **Low sample**, with no gap or change. The card follows the page's filters except **Funnel stage**; a line under it gives your gap at Choose.

Prompts whose intent hasn't been read yet have no stage; the card counts them. With no staged prompt, the card isn't shown.

## Topics you win and lose

**Topics you win and lose** has one row per topic, with your score and the score of each competitor on the trend, each a gold pill that grows stronger the higher the score, as in **You vs. rivals**. The last column, **Gap to leader**, shows how far you trail the topic's leader, or **Lead** when you lead. Click a topic to open its page. The card is as tall as **Share of funnel** beside it and shows the topics that fit; **Show all** opens the rest.

The **AI model** choice at the top right of this card and of **Share of funnel** is the page's own filter: pick ChatGPT there and the whole tab shows ChatGPT, with the card still in front of you.

## Lost and won prompts

Above **Opportunities**, **Lost and won prompts** counts, over the period closest to your date range, the prompts where you lost ground and those where you gained:

- **Lost prompts**: an AI platform stopped naming you, or names you 2 or more places lower.
- **Won prompts**: a platform names you for the first time, or 2 or more places higher.

24h compares your latest tracked day with the day before, 7d the last 7 days with the 7 before, and longer ranges the last 30 days with the 30 before. Click a half to open **Tracked Prompts** with its **Lost** or **Won** filter on. **Lost prompts in detail** opens the Lost prompts page, with who took each place. The card counts your country, not your topic. It's hidden when both are 0 or there's too little data to compare.

## Opportunities

**Opportunities** shows what to track next, from your prompt suggestions:

- A topic has **Review & track** and **Send action**, which opens a Growth action in the Action Center. **Review & track**, or the topic's name, opens it in place: its prompts, all ticked. Untick any you don't want, then click **Track N prompts**.
- A prompt has **Track**, and **Suggest content**, which writes a content suggestion for its topic from your monthly content allowance.

Each tracked prompt uses one prompt location, at your brand's location. On plans with a limit, the card's header shows how many your workspace uses and has left. When a topic doesn't fit, only its most searched prompts are ticked. Prompts ticked past the limit show **Waiting · plan full**. **Add slots** for more room. **Track**, **Review & track** and **Suggest content** are for admins and managers. **See all** opens **Prompt Suggestions** under **Prompts**.

## Your first suggestions

You don't need to ask for them. A few minutes after your brand's first results come in, Ansvisor writes its first prompt suggestions by itself. Until they're ready, **Opportunities** says **Writing your first suggestions**, and they show on the card without reloading the page. A read-only workspace and the demo brand don't write any.

## How Opportunities are ordered

Opportunities come first when they fit your brand best, are likely searched most and where competitors lead you. How much each is searched is an AI's guess, since no keyword behind a suggestion is measured yet, so it only orders the list and isn't shown. Track a prompt to see its **Demand** level on **Tracked Prompts**.

## Create content and its draft

**Create content** on the band does what you'd do by hand in two steps. It writes a content suggestion about that topic, then starts **Write this** on it: the Content Agent builds the brief and writes the page as a draft. The toast shows each step, from **Writing a content suggestion…** to **Writing a draft…**, then **Draft ready**; **Open** goes to the draft in the Content Editor. It uses one of the month's content suggestions and some of your AI usage, as Write this does.

If the draft can't start, for example when the month's AI usage is spent, the toast says why, and **Open suggestion** opens the suggestion on Content to write it later. **Suggest content** on Opportunities writes the suggestion only.

## Filters and date range

The date range sits at the right of the tabs: **24h** (default: latest run + **Track now**), **7d**, **30d**, **90d**, **All** or **Custom**. With **Custom**, **From** and **To** appear under the tabs and open a calendar in your language: pick a day with the mouse, or the arrow keys and Enter.

Under the tabs, each filter is a button showing its choice, such as **Region: All**:

- **Topic**: one topic, shown when the brand has topics.
- **Region**: one region your prompts run in.
- **AI Model**: one AI platform; versions of the same engine count as one.

The filters apply to everything on the tab except **Opportunities**, which lists your stored suggestions, and **Data health**, which leaves out the AI model. They're kept in the page's address, so a link you share opens with the same filters, and the date range, AI model, region and topic carry over to the other tabs.

## Compare with another period

**Compare with**, first in the filter row, picks what the date range is measured against:

- **Previous period**: the days just before it, as usual.
- **Same period last year**: the same dates a year earlier.
- **Custom dates**: any period that ends before the range starts.

A line under the filters names both periods and how many prompts were answered in both; changes use only those prompts. Each key metric card shows both figures, the trend adds the other period as a dashed line, and **What changed** lists the prompts, topics and platforms that moved most.

If the periods differ in length, counts are compared as daily averages. A period without data says so instead of showing 0. **All** has nothing to compare with.

While you compare, **Highlights** are hidden: they're about recent changes. The choice stays in the page's address.

## Funnel stage

**Funnel stage**, before the other filters, narrows the tab to one stage of the **Share of funnel** card: **All**, **Learn · TOFU**, **Compare · MOFU** or **Choose · BOFU**. Every card, **Data health**, the answers in a card's breakdown and the CSV export then count only that stage's prompts. Prompts with no stage yet, whose intent hasn't been read, are left out. **Share of funnel** keeps all three stages: it compares them. **Chosen first** always counts Choose.

The stage is kept in the page's address, so a link you share opens on it. It stays when you switch brands, and it doesn't carry over to the other tabs.

## A weekly review

1. Set the range to **7d**. Is your Visibility up or down? If it's down, **What moved your score** shows which platforms, topics and prompts moved it.
2. In **By AI platform**, find the platform with the lowest score or the highlighted biggest drop: that's your next investment.
3. Look at the suggested topics and prompts in **Opportunities**, and track one to three of them.
4. From **Opportunities** under **Content** in the sidebar, open the opportunity for the topic that did worst this week and click **Build brief**.

## While answers arrive

While a tracking run goes on, a band under the tabs says so on every tab. For a run started in your browser, such as the first run after setup, **Track now** or **Run All**, it counts the answers in of those expected: **Your first answers are arriving (16 of 300)**, or **New answers are arriving (3 of 40)** for a brand that has answers. Once the pace shows, it adds about how long is left. A tab with nothing to show yet, such as Mentions or Citations, says the same instead of an empty state. The figures update when the run finishes. In the menu, a pulsing grey ring beside **Visibility** means **Sent · waiting for answers**.
