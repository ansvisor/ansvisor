---
title: Work with Action Center actions
route: /dashboard/action-center/actions
keywords: [actions, source, action source, where did this action come from, source filter, worked by, agent filter, results by kind, scorecard in summary, summary view, month summary, copy summary, who did the work, stuck actions, measured results, affected demand, demand column, filters stay in view, scroll the list, went live, mark as live, start measuring, measure my change, when did it go live, proof, proof card, proven, measuring, net effect, did it work, revenue after the change, see in revenue ledger, do it for me, one click agent, ready-made agent, board, board view, kanban, list view, in review, move an action, jira, linear, notion, copy as ticket, today, agent work, i approve first, agent starts on its own, action status, assign action, dismiss action, export actions, top actions, run agent, run with chat, runs on this action, agent run status, stale actions, still relevant, replaced actions, no new actions, confidence, sort actions, recently updated, action number, find action by number, action code, previously, translated, your language, new since your last visit, closed this week, refreshed this week, deleted actions, delete several actions, bulk delete, select all actions, new action, add an action, manual action, added by hand, missing actions, why no action, finding stays a signal, held as a signal, merged actions, one action per kind of work, fewer actions, start here, open actions, at risk, opportunities, waiting work, audit pages waiting, content opportunities waiting, suggested, suggested actions, accept action, to do, take on an action, all actions, today playbook all, do these first]
synonyms: [did my change work, prove a change worked, do this for me, let an agent handle it, recommendations, issue tracker, create a ticket, project management tool, work items, to-dos, action list, let an agent do this, agent on an action, what should I do today, what to do first, who starts agent work, order actions, newest first, oldest first]
plan: all
updated: 2027-01-02
last_checked: 2027-01-02
owner: Cihan
app_version: 0.5.0
approved: true
sources: [docs/guides/action-center.mdx, web/src/lib/action-center/source.ts, web/src/lib/action-center/goal.ts, web/src/components/action-center/went-live-dialog.tsx, web/src/components/action-center/proof-card.tsx, web/src/components/ledger/change-revenue.tsx, web/src/lib/impact/proof.ts, server/src/lib/impact-ledger/manual.js, server/src/lib/action-center/generate.js, server/src/lib/action-center/close-resolved.js, server/src/lib/action-center/net-action.js, server/src/lib/action-center/definitions/index.js, web/src/components/action-center/action-result-section.tsx]
---

An action is one piece of work with an outcome, built from the evidence behind it. Ansvisor groups many signals into one action: six valuable pages with no AI traffic become one "Capture AI traffic" action with six linked signals, not six rows. New actions are added after the daily tracking run. The **Actions** tab shows them in three views: **Today**, **Playbook** and **All**. This article is about **All**, the whole list.

## What to do first

What to do now is on **Today**: **Do these first** lists your three highest-impact open actions that are yours or no one's yet, ranked as your daily suggestion in Chat is. That's the **Priority Score**, plus a little for each day an action has waited and for writing you can start in the Content Editor now. **All** lists every open action, highest Priority Score first.

## Agent work

When Chat is on, the **Agent work** gear beside **Do these first** on Today sets how far your workspace's agents go without a person:

- **I approve first**, where every workspace starts: each change an agent makes waits for someone's OK.
- **Agent starts on its own**: each agent follows its own mode, **Ask me first**, **Auto** or **Full auto**.

Either way, agents always ask before publishing or sending. The exception is an agent an Admin has allowed to publish and send on its own. Only Admins change the setting; everyone sees it, with who changed it last and when. The panel opens above the gear, clear of the rows' buttons. It is also in **Settings › Chat**.

## Action categories

- **Growth**: ground you could win, such as demand, topics, platforms or pages where you could appear more.
- **Protect**: ground you hold that is starting to slip.
- **Recover**: ground you held and lost, in visibility, citations, mentions or traffic.
- **Fix**: issues on your own site, such as low audit scores, blocked crawlers or broken links AI sends people to.
- **Compete**: places where competitors lead you.

## Dots on actions

A dot beside an action's title, in the list and in its drawer, says what changed. It sits next to the status, which stays as it was.

- **Red, with a !**: a task failed, the agent's last run on it failed, or its page didn't reach your CMS.
- **Yellow**: a task waits for approval, a draft is in review, or the action is due today or overdue.
- **Green**: its outcome was measured (Improved or No change) since you last opened it. Opening it clears the dot.
- **Grey, pulsing**: an agent is working on it, its tasks are being written, or its draft is being written.

Red and yellow are for admins and managers. Point at a dot to read why.

## Summary cards

Four cards open **Summary**, beside **List** and **Board**. Click **Start here**, **At risk** or **Opportunities** to see the actions it counts on the **List**; the chip's **×** there clears it.

- **Open actions**: how many are open, a bar splitting them into at risk (red), opportunities (green) and the rest, and a line with **closed this week**, **in progress** and **refreshed this week**. Click **in progress** to list the actions someone is working on.
- **Start here**: your top actions, the five highest-priority open ones, with the highest priority level among open actions, such as **Critical**.
- **At risk**: open Recover and Fix actions, with their share of the open ones.
- **Opportunities**: open Growth actions, with their share.

## Filters

The list's card has **New action** beside the views, then its filters: the category chips and the sort on top, then **Priority**, **Status** (including **Open** and **Stale**), **Assignee**, **Source**, **Worked by** and search. The rows scroll inside the card, so the filters and column titles stay in view down the list. **Status** starts on **Open** (new, in progress and on hold, anyone's), the number beside **All**; pick **All** to add closed ones. Each row shows the action's code under its title, such as AC-07, the code Chat uses for it: search for AC-07 or 7 to find it. For an online shop, the **From Products** chip lists only the actions sent from Products. From a Visibility card's **N open actions · View**, a **KPI** chip lists only the actions for that KPI; its **×** takes it off.

## Where an action came from

Each row and Board card has a source chip: **Signals** for actions the nightly run found, or the page it was sent from, such as **Site Audit**, **Content**, **Prompts**, **AI Traffic**, **Mentions**, **Products** or **Chat**. **Added by hand** marks one added with **New action**. The **Source** filter lists one source's actions. **Worked by** lists the actions an agent works on (one of its tasks is an agent's), or those only people work on.

## New and closed actions

The **Open actions** card on **Summary** reads like "55 open actions", "3 new since your last visit" when something is new, and "12 closed this week" under its bar. The open count doesn't always grow: a new finding on the subject of an open action joins it, closed actions leave the count, and a refreshed action is replaced by its new one.

- **New**: a mark beside each action created since your last visit on this browser, gone on the next one.
- **Closed this week**: completed or dismissed in the last 7 days. Click it to list them; the chip's **×** goes back.
- **Refreshed this week**: untouched for 30 days and replaced by a new action built from fresh data. Not counted as closed; its **History** names the new one.

Actions the nightly run closed itself aren't in **Closed this week**. Closed ones stay under **Status: All**, with why in **History**.

## When a finding becomes an action

The nightly run opens an action only when it can say four things:

- **What it is about**: the prompts, pages, topics, competitors, sites or search queries, by name. "Your visibility fell" alone names nothing.
- **Where**: a page's address, a suggested new page, the site to be mentioned on, or the AI answers of the prompts it names.
- **Done when**: how you, or Ansvisor, know the work is finished.
- **Evidence**: the signals it was found from.

A finding that can't say all four stays a signal on the **Signals** tab, and the next finding in line takes its place that night. It is checked again each night as more data arrives. A drop across your brand names the prompts that fell most, so its action says which answers to win back.

## One action for one kind of work

Some findings mean the same work, so they share one action:

- Sites AI answers cite where you never appear, whether or not a competitor does: **Earn third-party brand presence**.
- Sites where you appear, but rarely: **Earn third-party citations**.
- Searches the AI engines ran that no page of yours answers: **Capture query fan-out opportunities**.
- A competitor gaining fast, in the weekly pulse or the nightly check: **Respond to competitor momentum**.
- AI traffic falling across the whole site: evidence on **Recover AI traffic**, beside the pages that lost visits.

**Fix low-scoring pages** lists only the pages no more specific fix names, such as **Fix structured data issues** or **Fix canonical tags**. Actions opened before this change keep their names and work until you close them.

## Action codes

Each brand numbers its own actions from AC-01, in the order they were made, and an action keeps its code for good. A number is never used again, so the list has gaps where actions were done, dismissed or removed. Actions made before this had an older code, such as AC-648: the drawer shows it as "Previously AC-648" beside the new code, searching for it still finds the action, and links made with it still open it.

## Sort the list

The list opens on **Priority**: the highest Priority Score first. **Sort** also offers **Recently updated**, the most recently changed action first, by the date in the **Updated** column, and **Due date**, the soonest first.

Click the **Updated** column's header to sort by it, most recent first, and click it again for the oldest first. While the list is sorted by a header, each click turns it the other way round. The **Priority Score** header works the same way: highest first, then lowest. An arrow shows which way the list is sorted.

Filters and the sort are kept in the page's address, so a sorted, filtered view can be shared.

## Board view

**List** and **Board**, at the right of the tabs, switch how **All** shows the actions. It starts on **List**; a Board link opens on it.

The Board's columns are **Suggested**, **To do**, **In Progress**, **On Hold** and **Completed**, the last with the past 30 days (older ones are on **List** with **Status: Completed**). Dismissed actions aren't shown. Each column is ordered by Priority Score and shows 20 cards; **Show more** adds 20. Its titles stay in view as you scroll down; scroll sideways when they don't fit.

A card shows the score, source, category, title, steps done, owner and due date. **In review** marks one awaiting approval. Its title opens the action. Its button moves it on: **To do** to **In Progress**, **In Progress** to **Completed**, **On Hold** back to **In Progress**. Other filters apply too; **Status** and **Sort** are the List's.

## Suggested and To do

Both hold **New** actions. **Suggested** has the ones the nightly run found that no one has taken on: no one accepted them and no one is assigned. Each card has three buttons:

- **Accept**: moves it to **To do**. It becomes yours if no one has it, and its History says you accepted it.
- **Assign**: opens the action, to pick someone in **Assignee**.
- **Dismiss**: asks why, as the row menu does.

**To do** has the New actions someone took on: accepted, assigned, or sent from another page, such as Site Audit, Content, Prompts or Chat. Those skip **Suggested**.

## Waiting in other areas

At the top of **Suggested**, three cards show work waiting in other areas that no one has sent here yet:

- **Site Audit pages**: pages in the Audit's Opportunities list, highest priority first. Pages being audited, and pages with an open Audit action, are left out.
- **Content opportunities**: opportunities still New or Reviewed, best score first.
- **Prompts**: tracked prompts marked **To do** on the Prompts board, then new prompt ideas.

Each card shows how many are waiting and the first three. A row opens the item in its own area, where you send it to the Action Center as before. The cards are read again each time you open the Board. A card with nothing waiting says so and stays in place.

## Summary view

**Summary**, beside **List** and **Board**, shows this month so far for the brand on one screen, under the four cards. It's for an account manager or an executive and only reads; the list's filters don't apply to it.

- **Came in**: actions created this month.
- **Taken on**: actions accepted from Suggested or sent here by a person this month.
- **Done**: actions completed this month.
- **Stuck**: open actions that are stale or past their due date.

**Who did the work** splits the month's done actions three ways: agents on their own, agents with the team (an agent prepared it and a person approved or finished it), and the team alone.

**Measured results** lists the latest done actions whose result was measured as better: a higher position or more citations. Nothing is estimated.

**Copy summary** copies these lines for a report or a chat.

## Results by kind in Summary

**Results by kind**, at the bottom of **Summary**, is History's Scorecard for the past 90 days: how many of each kind of action were completed, their success rate and the median change. Switch it to **By play** to see the same by the play an action was opened with. **KPIs** opens your brand's goals.

## Status, dismiss and delete

An action's status is **New**, **In Progress**, **On Hold**, **Completed** or **Dismissed**. The **...** menu on a List row or Board card sets In Progress, Completed or Dismiss, or deletes, without opening the action.

Dismissing asks why: it doesn't matter to us, it's already done, the data behind it is wrong, or not now. You can also dismiss without saying why. History shows the reason.

**Delete**, for admins and managers only, removes an action for everyone, and it won't come back on its own the next day.

Admins and managers can also work on several at once: tick the box at the start of each row, or the box in the header to tick every action shown (filters and search count). A bar at the bottom says how many are ticked and offers **Dismiss**, which asks why once for all of them, **Delete**, which asks once and names them, and **Clear**.

## When its change went live

Setting an action to **Completed**, in the action, from a row's menu or on the Board, asks **When did the change go live?** Pick the day (today or up to 30 days back), what changed (**Content**, **Technical** or **Outreach**) and, if you like, the page.

**Start measuring** completes the action and adds the change to **What Ansvisor did for you**. Its target prompts and similar untouched prompts are compared, from data you already track: 14 days before against the latest 14 at each checkpoint. Day 7 gives a direction, day 14 a verdict, days 30 and 90 their own. A verdict needs at least 3 target prompts (a topic action's are its topics' prompts); the dialog says when there are fewer.

**I made no change, just complete** only completes it; closing the dialog changes nothing. An action already measured, such as one whose page your CMS confirmed, keeps that measurement.

## Proof: what the change did

Once an action's change is live, **Proof** leads its **Overview**. It says in one sentence what the change did, such as "Visibility on these prompts rose 6.2 more than on similar prompts you didn't touch", with its outcome and confidence. Under it: its target prompts and similar untouched prompts, before and after, the **Net effect** with its 90% interval, and the day 7, 14, 30 and 90 strip. Before a verdict it says when the early direction and the verdict come.

When a change couldn't be measured, it says why and how your next change can be, such as adding prompts on its topic (**Prompt ideas**). **How we measure** opens the method; **See in Reports** opens **What Ansvisor did for you**.

On the list, a row says **Proven +6.2** for an Improved verdict with Medium or High confidence, or **Measuring** before a verdict.

## Proof: revenue on the changed page

When the change's page had AI orders, forms or deals, **Proof** has one more line: what AI visits to that page brought in the 30 days after the change, or the days so far, against the 30 days before, such as "17 orders (€3,370)". Each kind and each currency is said on its own, never added together. **See in Revenue ledger** opens **AI revenue on changed pages** on **AI Traffic**.

The line says what the visits brought, not what the change earned: the proof is about visibility, and seasons, campaigns and prices move revenue too. Without AI orders, forms or deals on the page, the card is as before.

## Result of a closed action

A completed or dismissed action has a **Result** section near the top of its **Overview**, the detail the History tab's panel showed:

- its readings a week, two weeks and a month after it closed, such as "day 7, Improved", and when the final one comes;
- each metric it moved, before → after, and how many days it took from start to close;
- the whole brand over the same days, and the change net of the prompts it didn't touch;
- whether the signals that raised it ended, and for a Site Audit fix, how many pages pass when audited again;
- why it was dismissed, when someone said.

An action not measured yet says why.

## Add an action yourself

Admins and managers can add work of their own with **New action**, at the right of the **Actions** card on every view. Only the title is needed. You can also add why, a category, a priority, tasks, an assignee and a due date.

The priority you pick sets its Priority Score: Low 30, Medium 60, High 80, Critical 92. The score stays the same every night, since a hand-made action has no signals to score.

Under **About**, add the prompts or pages it's about. Ansvisor then reads where they stand now and measures the result once the action is done. Without them, it is a to-do you track here.

The action shows **Added by hand** in the list, and History says who added it.

## Stale actions

An action that has stayed **New** for 30 days, with no one assigning, editing, sending or updating its tasks, is marked **Stale** each night. It isn't closed or dismissed: its row keeps one status, **New**, with "No update in 44 d" under it, the open action shows a **Stale** label, and the **Status** filter's **Stale** lists them all.

If it still matters, click **Keep** in the open action, or **Still relevant** in the row menu. The hint and label go, its 30 days start again, and History says who kept it. Any other change to the action, or moving it out of New, clears the label too. If it no longer matters, click **Dismiss**.

## Actions whose signals resolved

When every signal behind an action has resolved, the problem is over:

- **Nobody had started**: the nightly run closes it 3 days after the last signal resolved or moved to a newer open action. It moves to **Dismissed** with the tag **Closed: signals resolved**, and its **History** says why. It doesn't count as completed, as dismissed by you or in your results. If the problem comes back, a new action opens.
- **Someone had started**: it stays open and shows **Signal resolved, review**. Check whether the work is done, then complete or dismiss it.

Started means anything a person or an agent did: assigning it, setting a date, accepting it, **Keep**, changing a task, running an agent or making a draft. Actions you sent from another page or added by hand never close on their own.

## Replaced actions

If a stale action's kind still finds something, the nightly run replaces it: it closes the old one and opens a new action of the same kind from the latest findings, the old one's open signals included. History shows the old one as **Replaced by a newer action**, not as dismissed by you. An action someone is working on, or kept with **Still relevant**, is never replaced.

## The top of an action

Click a row to open the action. Its top line shows the priority and the action's code, and **⋯** beside them holds **Run agent**, **Copy Data** and the exports. **Do it for me** sits beside **⋯** when a ready-made agent fits the action. Under the title, small boxes count what it affects (prompts, pages, platforms and so on), and you set **Status**, **Assignee** and **Due date**.

A title names what the action is about when it can: the region ("Expand AI visibility in United Kingdom"), the competitor, or the first prompt or fan-out query and how many more. With a single region or query, its tasks name it too.

## Inside an action

An open action's tabs:

- **Overview**: **Why this priority?**, with how many kinds of evidence agree (Single source, Confirmed or Well confirmed, and why, such as one kind of finding from one source), **Why this action?** with the signals behind it, the **Goal**, with **Done when** (what done looks like, with a date) and the linked **KPIs**.
- **Affected**: the prompts, pages, topics, competitors or platforms it is about, with each prompt's **Demand** bars and Google keywords, as on **Tracked Prompts**.
- **Tasks**: the work, step by step, with how many are done, such as **Tasks 2/5**.
- **Signals**: the evidence. Click one to open it on the Signals tab.
- **History**: every change, from status and assignee changes to tasks updated or sent.

The title's count, **Why this action?** and the **Goal** all count the same prompts, pages or sites as the **Affected** tab. No action shows estimated AI searches.

## How the goal is set

The **Goal** is a target to measure the action against, not a forecast. It fits the kind of work:

- **Winning back**: 70% of what you lost, rounded up. Seven prompts lost their citations, so the goal is 5 of 7.
- **Keeping or fixing**: all of it.
- **A topic that fell**: the AI visibility it fell from, such as "back to 40%". It's a rate because a topic's prompts change over time.
- **A gap**: the next step from where you are now. That is 1 in 5 of the prompts or pages, 10 at most, or 10 points more for a topic.
- **Sites AI answers cite**: being named on, or linked from, 1 in 5 of the listed sites, 10 at most. The prompts listed with them are examples.
- **Pages with no AI visits**: their first ones.

Prompts you delete or pause leave the count.

## A topic action's prompts and pages

An action about topics, such as "Create content for 3 topics", names the work behind each topic. On **Overview**, **Prompts and pages** sums up the last 7 days in one line, then gives one line per topic. **See every prompt** opens the **Affected** tab, where each topic lists:

- **Its prompts**, the least seen first, five at a time.
- **One column per platform**: the days AI named or cited you, out of the days it answered. **2/7** means 2 of 7 days.
- **Cited in your place**: the sites AI cited in answers that didn't cite you.
- **Pages for these prompts**: your pages linked to them. "No page is linked to these prompts yet" means the work starts with a page.

The counts come from your own tracking, so they read the same for every kind of site.

## A goal date that has passed

The **Goal** is set for the action's due date, or 30 days after work on it starts. While an action is **New**, the goal reads 30 days from today, so an old action you haven't started isn't late. The days start counting when it leaves New: when you change its status or finish its first task.

Once the goal's day has gone and the action is still open, **Goal date passed** shows under it, with **Set a new date**, which takes you to **Due date**. The date doesn't move once work has started, so a missed goal stays visible.

## In your language

Most of an action's words come from the interface, so they follow your language. Actions sent from Chat or Improve carry a title, a "why" and a goal written in English, and an action sent from a content opportunity carries the opportunity's title. When your interface language is another, these show in your language: in English for a moment the first time, then translated. Each is translated once and kept for teammates who use the same language.

## Run an agent on an action

When Chat is on, Admins and Managers see **Run agent** on each open action: an agent button next to its title in the list, and in the **⋯** menu at the top of the open action.

It lists your agents that work on the action's brand, the ones used on this kind of action first. Pick one, and Chat starts a run on this action alone and opens it beside the action. **Run with Chat** does the same without an agent, in your default mode. **Create an agent for this kind of action** starts a new agent from a fitting skill.

The run drafts the work, but closing tasks stays your click. If the action is completed or dismissed, an agent's run stops; a **Run with Chat** run doesn't. The action's **History** shows when a run started and ended, and who started it.

## Do it for me

When Chat is on, Admins and Managers see **Do it for me** beside the **⋯** at the top of an open action that a ready-made agent fits: **Citation Win-back** for Recover actions, **Competitor Watch** for Compete, **Content Freshness** for Protect and outdated content, **Fan-out Gap Filler** for fan-out gaps and **Crawler & Technical Fixer** for blocked crawlers. Other actions keep **Run agent**.

Click it, and it asks first: which agent works the action, the most one run may use of your monthly AI limit, its estimate and what is left. A brand without that agent gets one set up from its template as a draft, which runs only when you ask: **Activate** it in **Agents** to have it take new actions by itself. Click **Do it**, and the run starts on this action, opens beside it and shows under **Runs on this action**.

## Find a run later

A run stays on the action after its message goes away: the top of **Overview** lists **Runs on this action**, the newest five, each with the agent's name (or **Chat**), where it stands (such as **Queued · starts when its turn comes**, **Working**, **Needs you**, **Done** or **Failed**) and when it was asked for. **Open chat** opens the run's chat, when it is yours; a run waiting for its turn has none yet.

## Assign work

An action with no one on it belongs to **Everyone** in the workspace until someone takes it. Pick a teammate in the action's **Assignee** field, and set a **Due date** if it has one: click the date to open a calendar in your language, pick a day with the mouse or the arrow keys and Enter, or use **Today**; **Clear** removes it. The date saves as you pick it. The **Assignee** filter on **All** shows one person's actions, or **Everyone** for the unassigned ones.

## Export actions

**Export CSV**, the download icon at the right of the Action Center's tabs (point at it to see its name), downloads the actions in the current view, as filtered, with their number, priority, status, assignee, due date, task progress and affected items.

Inside an action, the **⋯** menu's **Copy Data** gives the whole action as Markdown to paste into a doc or ticket, and **Export CSV** or **Export Excel** downloads it. The Excel file has one sheet each for the action, its affected items, tasks, signals and history. Each affected prompt carries its **Demand** level: 4 or 5 bars are **High**, 2 or 3 **Medium**, fewer **Low**.

## Copy for Jira, Linear or Notion

To track an action in your team's tool, pick **Copy for Jira, Linear or Notion** in the action's **⋯** menu, or a tool at the top of **Copy Data**. It gives a title, with the action's code, and a description to paste into a new Jira issue, Linear issue or Notion page. Each has a copy button.

The description holds why the action matters, its goal, priority and due date, its steps and what it's measured on, and a link back to the action. Untick **Add the steps…** or **Add why and what it's measured on** to leave them out. Jira gets the steps as a numbered list; Linear and Notion get a checklist. Skipped steps are left out.

Jira's issue view, Linear and Notion format the text as you paste it. Ansvisor doesn't connect to these tools: a change there doesn't come back, so mark the action done here.

## Send work here from other pages

Most actions come from signals each night, but you can also send work to the Action Center:

- **Mentions**: select answers, or open one, and click **Send to Action Center**.
- **Content**: **Send to Action Center** on a content opportunity, or **Assign to…** on a Content Plan row.
- **New content**: send it to a teammate with **Send to Action Center**.
- **Site Audit**: **Send to Action Center** on a page's audit report.
- **AI Traffic & Revenue**: select pages and click **Send to Action Center**.
- **Visibility**: **Send action** on a topic in Opportunities.
- **Product Visibility**: pick the work in a product's plan and click **Send … actions to Action Center**.
- **Prompts**: **Send Actions** on a prompt's Improve tab.
- **Chat**: **Send to Action Center** under an answer. Its Overview links back to the chat.

Sending the same thing twice doesn't create a second action: the page says it is already in the Action Center.
