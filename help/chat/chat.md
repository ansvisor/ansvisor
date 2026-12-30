---
title: Use Chat
route: /dashboard/chat
keywords: [chat, what i did, answer table, save table as picture, chart as picture, copy table image, chats by brand, other brand chats, all brands, ask chat, date range, time range, which time range, default range, last 7d, last 30d, last 24h, custom range, range above the box, add date range, change range, welcome card, preparing your data, quick tour, product tour, task finisher, download answer, save to files, export chat, storage, output card, open in content editor, side panel, chat panel, ctrl j, ask about this, page context, page filters, page dates, as on the page, agent, new chat, open a chat, chat menu, governance, open governance, settings in the chat menu, more, more in the chat menu, where is files, where is scheduled, where are connections, general settings, agents at work, hide menu, inbox, chat home, for you now, weekly report, pin chat, rename chat, share chat, archive chat, delete chat, run mode, full auto, stop chat, steer, attach files, attach image, send image, read pdf, upload failed, reference data, data used, work in parts, working on parts, split into parts, at the same time, retry, error, reconnecting, question, chat asks, recommended option, skip question, next moves, what to do next, add prompts, pause prompts, add topic, rename topic, add competitors, remove competitor, undo, change draft, send to cms, make report, site audit, open page, read web page, fetch page, why did it change, why did visibility drop, explain change, see why, sharp change, why did a competitor rise, what explains the change, cited before, cited now, since you left, send to action center, add to action, attach to task, ready for review, complete tasks, /tasks, task strip, tasks ready, close tasks, attach to task and mark done, attach only, mark task done, ai limit, part of a job, remaining ai usage, do the first now, shortcuts, slash menu, /start, /analyze, /new-report, /create, /optimize, /opportunities, /audit, /image, get started, create a report, optimize a page, find opportunities, improve with audit, brand facts, approved facts, /facts, /wrongclaim, fact check, api key in message, paste api key, remove key, where pages open, open here, page beside the chat, back to chat, keep working in chat, page version, what changed, placeholder, undo version, show all questions, mark ready, set ready, voice, microphone, speak, dictate, send to webhook, webhook, workflow webhook, audit card, audit in chat, audit score in chat, open report, agents for you, recommended agents, new member, new teammate, hide agents for you, rules pill, quality pill, rules met, check it against the rules, check rules, open rules, optimize, optimize here, optimize page, rewrite page, optimize in content editor, optimize in the editor here, page chip, suggestions from chat, accept suggestion, reject suggestion, action number, ac number, action code, what is ac, open action from answer, action link, most important actions, what should i do first, top actions, action title, signal code, what is s-07, look up a prompt, find a prompt, cited domain, cited page, find a draft, find a report, same numbers as the page, top 5 prompts, first ones on the page, ranks like the page, latest tracking run, these, items on screen, rows on screen, my sort, my search, open tab, this one, open competitor, every page, ask about today, today's focus, first focus card, my agents, agent runs, what did my agent do, action history, closed actions, signals summary, this topic, this product, this report, this prompt, topic page, product page, report page, add workspace page, workspace page, chat with a page, pick a page, chat about tracked prompts, chat about settings, open with chat, open page with chat, keep chatting here]
synonyms: [assistant, ai agent, agent chat, ask ansvisor]
plan: all
updated: 2026-12-29
last_checked: 2026-12-29
owner: Cihan
app_version: 0.3.0
approved: true
sources: [web/messages/en.json, web/src/lib/chat/workspace-pages.ts, web/src/lib/chat/range.ts, web/src/lib/chat/page-scope.ts, web/src/lib/chat/page-order.ts, web/src/lib/chat/page-view.ts, web/src/lib/chat/page-periods.ts, web/src/components/chat/agents-for-you.tsx, web/src/lib/chat/agents-for-you.ts, web/src/lib/actions/agents-for-you.ts, web/src/components/chat/run/run-answer.tsx]
---

Chat answers questions about your brand from your Ansvisor data, and can do work for you step by step. Open it from **Chat** at the bottom of the left menu, or with the icon at the top. Each time you come back, Ansvisor opens on **Prompts › Tracked Prompts**, whatever your plan, or on the Action Center's **Today** tab when Prompts is off your menu; Chat is one click away. Every chat is saved, so you can come back to it later and pick up where you left off.

## Chat Home

Chat opens on **Home**: a greeting by name at your time of day, then a link to your **Inbox** when something needs you, else **All caught up.**

**For you now** starts common jobs in a new chat: **Ask anything** goes to the box, **More** opens every shortcut, and the rest show when the open brand has work. **Complete tasks**: Action Center actions due this week or overdue (Chat prepares, you close them). **Win back citations**: pages that lost citations. **Ready to publish**: drafts marked ready (sent to your CMS as drafts; you publish). **Weekly report · Mon**: your Weekly report schedule runs that day; click for this week's report now. Read-only roles get only the jobs that read, no **More**.

## Since you left

**Since you left** on Chat Home shows the engine whose citations fell most, and one that won, from the day you last left Home to yesterday, against as many days before, beyond normal swing only. **Why?** and **Which ones?** ask Chat in a new chat.

## Agents for you

In your first 14 days in a workspace, Chat Home shows **Agents for you**: 3 to 5 ready-to-use agents for the open brand's site type and your work areas, each with what it does and why it fits. Showing them runs nothing and uses none of your AI limit.

It shows on the **Default view** too, and with Home's other sections when Home has a focus. In the free trial and the demo, it waits until the welcome card is gone.

Admins and Managers click an agent to open it in **Action Center › Agents › Ready to use**, then **Use this agent** and **Turn on**. Analysts and Agency partners see the same agents with **Ask your Admin**, which asks your Admins to turn one on.

Click **×** (**Hide Agents for you**) to hide it on all your devices.

## The welcome card

In the free trial, and while you explore the demo brand, a welcome card sits above the box on Chat Home, and Home says **Welcome** with your name. In the trial, **Preparing your data** shows your first tracking run and about how long is left, until the first results are in. Admins and managers also see **Connect Search Console** and **Connect Google Analytics**, which open their cards in **Settings › Integrations**; a button goes once its source is connected. **Want a quick tour?** has **Show me**, which starts short cards over the app's own pages. **Not now** hides the card for good, and it goes once the tour ends.

## Ask Chat

Type in the box and press Enter, or click the arrow. Shift+Enter adds a line. The arrow stays off while the box is empty.

Under the box, pick how much Chat does on its own: **Ask me first** asks before every step; **Auto, ask before changes** (shown as **Run mode: Ask before changes**) reads freely and asks before every change; **Full auto** makes changes without asking. In your own chats nothing is published or sent without your click. Agents an Admin allows can publish alone (see **Agents**). Every change is logged in **Activity**. **Full auto** needs the Growth plan, and an Admin can turn it off for everyone but Admins in **Settings › Chat**.

Analysts and Agency partners only read; there it says **Read-only**, linking to their role.

The demo brand has sample chats to open. There and in a read-only workspace, sending opens the plan dialog.

## Chat beside any page

On most pages **Ask Ansvisor** sits at the top right, next to the AI usage meter. Click it, or press **Ctrl J** (**⌘J** on a Mac), to open Chat in a panel on the right without leaving the page. Press it again, or click **✕**, to close the panel: the page stays exactly as you left it.

At the top of the panel, start a **New chat**, open a recent one from **Chat history**, or pick **Compact**, **Wide** or **Full screen**. The panel keeps the size you picked. On a wide screen the page moves aside so nothing is covered; on a smaller screen the panel opens over the page.

## What the panel looks at

Above the box in the panel, chips show what you have on screen: the page, your brand, the date range and the filters you picked. Chat answers for the page's dates and filters unless you ask otherwise. They follow the page while the panel is open; click **×** on one to leave it out, until you start a new chat.

An empty panel offers a few questions about the page, some from what the page shows, such as the platform that moved most. Click one to put it in the box, then edit it or send it.

The speech bubble icon next to a table's or chart's title, on a tracked prompt and on an Action Center action opens the panel with it attached, so you can ask about it directly. You find it on Visibility's Overview, Mentions and Citations tabs, AI Traffic & Revenue, Prompts and Action Center.

## Numbers that match the page

Chat ranks and counts as the page does. "My top 5 prompts" on Prompts are the table's top 5 by Visibility, and "the first ones" on Actions or Content are the rows you see, in the page's order. On Overview and Citations, **Last 24 hours** is the latest tracking run, as on those pages.

Chat also sees the open tab, the sort and search you picked, and the items on screen, and reads those items before it answers: "these" are the rows you see. On Prompts, Content, Mentions, History and Agents, Chat's lists follow the page's search within its filters, and the answer says so; an item you name is found in any status. This works on every page, from Today and Signals to one product, topic, prompt, report or Site Audit: Chat knows the page, its dates, filters and rows, and "this one" is what you have open.

## Chats in the panel

Panel chats are saved in **Chat** too. The panel opens on the chat you used in the last 30 minutes, else on your latest chat from this page and brand, even days later. Each draft or report counts as its own page. A chat opens on its latest question. **New chat** starts fresh.

Once the panel has a chat, its **⋯** menu offers **Open as full page**, **Open in new window**, and for your own chats **Pin**, **Rename**, **Share with team**, **Archive** and **Delete**. On the full page, **↙ Back to** the page you came from takes you back there, with the chat in the panel as it is now.

The panel isn't on Chat's own pages, where **Ctrl J** takes you to the message box, or in the Content Editor, which has its own chat.

## Stop or steer

While Chat works, the arrow turns into Stop: click it or press Esc. Steps it already finished stay, and so does the answer so far. The step it was on shows **Stopped**, and the grey steps line says how long it worked, such as **Stopped after 41s · 5 steps**.

You can type while it works. Enter then stops the run and sends what you typed as the next message, so you can redirect it, for example "only blog pages".

The line under the box says what Enter and Esc do now, such as **Answering · Esc to stop**, after the run mode and the model.

## When Chat asks you

When an answer changes what Chat makes and isn't in your data, Chat stops and asks, with 2 to 4 options. The one marked **Recommended** is picked to start with; under each option it says why it fits. When Chat asks more than one thing at once, the card counts them, such as "1 of 2".

Click an option, or press its number, then **Next** or Enter. Where the card says **Pick one or more**, click each one. Type your own answer in **Other…**. **Skip** goes on with the Recommended option.

Once answered, the card folds to one line with the question and your answer, and Chat goes on.

## Answer in the box

While Chat asks, you can also answer in the box below. It shows the Recommended option dim; Tab puts it in, and Enter sends it. A message that isn't one of the options answers every question Chat asked with it. An answer is text only, up to 500 characters.

**Stop** beside the arrow, or Esc, ends the run and leaves its question skipped.

## The date range Chat reads

The first time you ask for an analysis that reads your data, Chat asks **Which time range should I use?** Click **Last 24 hours**, **Last 7 days**, **Last 30 days** or **Last 90 days**, or **Custom** to pick a first and a last day. In the panel, on a page with its own date range, Chat doesn't ask: it reads that page's range, so its numbers match the screen, and its answer says so.

Chat keeps your pick as your default, in Chat and in the panel, for every brand, says so and answers. It doesn't ask again. **Skip** reads **Last 30 days** for that answer only, and Chat asks next time.

Each range covers the same days as on the app's pages: **Last 30 days** is today and the 29 days before. A question that reads no data never asks.

## Change the date range

Above the box, a chip shows the one Chat reads, such as **Last 30 days**. Click it to pick another; it is kept at once. **×** clears it, so Chat asks again before the next analysis. With none set, the chip reads **Add date range**. In the panel, beside a page's own date chip, it's hidden: Chat reads the page's. **Settings › General** in the chat menu has it too.

Or send a short range as your message, such as "last 7d", "last 24h" or "use 90 days by default". Chat changes your default at once, says so, and answers your last question again over the new range.

A period inside a question, such as "How was last week?", is used for that answer only: your default stays as it is.

## Chat about a workspace page

Beside the date range above the box, **Add workspace page** opens the pages on your menu: Action Center, Prompts, Visibility, Content, Site Audit, Reports, Settings and the rest. Type to find one. Pick it, and a chip with its name sits above the box, and the box reads **Ask about** the page. Chat reads that page's data with your message, as it does in the panel beside the page, and can work on it as your role allows. Only pages on your own menu show. **×** on the chip takes it out.

## Open a page with Chat

In the same list, **Open with Chat** beside a page opens that page with Chat's panel beside it. A chat you started carries on there, so you can keep asking while you look at the page. Before your first message, the panel opens as it does on that page. It shows when **Open Chat on every page** is on in Chat's settings.

After an answer about a page you picked, Chat also offers it: **Open** the page with this chat beside it, or **Keep chatting here** to put the offer away for that page.

## Long lists

Chat reads any list the same way, such as signals, prompts, mentions, citations, opportunities or drafts: 50 at a time, with how many there are in all. Signals are read over your date range the way the Signals page reads its window: those found by its end that were still open, or resolved, after it began. When your question needs more, Chat reads the next 50 before it answers. When an answer covers part of a list, it says which part, such as "the newest 50 of 451 signals", and offers the rest as a next move.

Ask about one item by what you see: a signal's code (S-07), a prompt's words, a cited domain or address, or an opportunity, draft or report title. Chat looks it up directly, in any status, and says plainly if the brand has none.

## Topics, fan-outs and head to head

Ask about topics, fan-outs, a competitor head to head, AI bots and Search Console pages: Chat reads the same tables those pages show, such as the prompts where a competitor is ahead of you.

Ask which sites cite your competitors but not you: Chat reads the **Competitor Gaps** tab on Citations, strongest first, or one competitor's sources.

## Change what you track

Admins and Managers can ask Chat to track new prompts in a topic, pause prompts, add or rename a topic, and add or remove competitors. A prompt goes into a topic the brand already has, so Chat adds a new topic first. A prompt, topic or competitor the brand already has is skipped. Your plan's prompt locations still apply: Chat says so when they run out.

Chat asks first, except in **Full auto**. Removing a competitor, or pausing more than five prompts in one run, always asks.

Each change is in the **Activity** log, with **Undo** for 7 days (30 days for paused prompts). Undo leaves alone anything someone changed since, and says so. Undoing new prompts pauses them; their first answers, and what they cost, stay. A removed competitor comes back without its timeline events.

## Send a finding to Action Center

Admins and Managers see **Send to Action Center** under Chat's latest answer. Chat proposes the finding as an action: its title, category, the prompts, pages and competitors it is about, and its tasks. Each task names its page and says when it is done. You approve it on its card, except in **Full auto**. Action Center sets its Priority Score, and **Open in Action Center** opens it.

If an open action already covers these prompts, pages or competitors, Chat offers to add the finding to it instead. That action's targets don't change. **Create anyway** is offered only when the new finding covers something the open action doesn't.

Chat can also attach a file or draft to a task, and set a task it finished to **Ready for review**. It never marks a task done: you do that in Action Center. Each change has **Undo** in the **Activity** log.

## Ask about your actions

Ask "What are the most important actions?" or "What should I do first?" and Chat reads the brand's open actions (New, In progress and On hold) in Priority Score order, up to 50 at a time, with how many there are in all. When there are more than it read, it reads the next ones too, or says how many it judged, such as "the top 50 of 53".

Chat names each action by its title, with its number after it as a link: **Recover lost citations on 3 prompts** (AC-12). Actions that are alike are grouped by what they share, each with its own number.

Ask about an action by its code, such as "What is AC-12?", and Chat reads that action, whatever its status. A code the brand doesn't have gets a plain "not found" (codes are per brand), never a guess.

## Ask about Today, your agents and their runs, and past actions over any range

Chat reads what these pages show you:

- **Today**: what waits for your OK, **Do these first** in its order, what changed since yesterday, where you stand and, on Mondays, **Last week**. Asked on Today, "What should I do first?" means the first of **Do these first**. Chat reads your own Today, so it answers in your chats, not in an agent's run.
- **Agents**: your agents by tab (**Mine**, **Workspace**, **Paused**, **Archived**), each with its schedule, mode and last run, and one agent's runs on this brand: when each ran, how it ended, and which wait for your OK. Only agents you can see.
- **Past actions**: the actions of any period, by status, type, priority, source or search, newest first, as **Actions › List** lists the closed ones.
- **Signals**: the summary cards over a period.

## Work through your Action Center tasks

Type **/tasks**, or click **Complete tasks** under **For you now** on Chat Home, and Chat works through the brand's Action Center tasks: those due this week first, highest Priority Score first.

Under the answer, **Action Center tasks** lists up to 4 tasks it takes on and how many are ready ("1 of 3 ready"). Each row shows the task, "Priority 86 · Fix" and where Chat's work stands:

- **Queued**: not started yet.
- **Writing**: Chat is working on it now.
- **Ready for review**: Chat finished its part, for you to check.
- **Done**: you completed it in Action Center.

These show Chat's work, not the task's Action Center status. Once the run ends, **Close tasks in Action Center** opens your actions: Chat never marks a task done.

After the tasks, Chat helps with your open set-up steps. It never marks a step done or skips one.

## How many tasks one run finishes

Chat finishes at most 2 tasks in one run, so you get fewer changes to approve at once. Its answer starts with how many it finished, for example "2 of 6 tasks done; the rest go in the next run". The other tasks under **Action Center tasks** stay **Queued** for the next run. The **Task Finisher** agent in Agent Center works the same way: it finishes 2 tasks each time it runs.

## Drafts, reports and audits

Admins and Managers can also ask Chat to change a draft in the Library, send a draft to your connected CMS, publish a new page on your site, send a page to your webhook, make a report, or start Site Audit on pages. Analysts can ask Chat to save new drafts only.

A draft Chat changes keeps the page before in **History**; **Undo** puts it back for 30 days. A report Chat makes can be undone for 30 days too.

Starting an audit always asks first and says how many of the month's audits it uses. Audits have no Undo.

## A Site Audit in Chat

When Chat reads one of your Site Audits, a card under the answer shows it: the page, its score on the same gauge as the audit report, and the day it ran. Once the page has three audits, the score shows its range, such as **64 ± 2**, with a line giving the lowest and highest score of its last five audits. When the page was audited before, the card shows the change since then, such as **+3 since Oct 21**. A partial audit says the AI checks couldn't run, and shows no range or change. **Open report** opens the audit's full report. The card's numbers come from the audit itself, not from Chat's answer. One answer shows up to three audits.

## More of your data Chat reads

Chat also reads, on any page: **Results by kind** (on **Actions › Summary**), what each kind of action did; tasks waiting for review (Admins and Managers); Product Visibility's products, shelves, readiness and what AI says about a product, and your catalog's sources; the **Content** plan, one opportunity in full, and a draft's live page results and sources; a saved report's content; prompts across locations and your prompt usage; topic suggestions; and how many Site Audits are left this month. Ask about them as the page shows them, such as "Which kinds of actions worked?" or "What does the October report say?"

## Where a page opens

When Chat writes a page, it asks **Where should we open this page?** **Open here** opens the page in the editor beside the chat. **Open in Content Editor** opens the full editor with Brief, Rules and Quality. **Keep working in chat** keeps the page here, and you ask for changes in plain words. Keys **1** and **2** pick the first two. Tick **Don't ask again** to keep your choice, and the next page opens that way without asking. Change it anytime in **Settings › Chat › Where pages open**.

## A page beside the chat

With **Open here**, the chat stays on the left and the page opens on the right. From the side panel, the chat moves to its own page with the page beside it. In a narrow window there's room for one at a time: the page shows first, **← Back to chat** shows the conversation, and **Back to the page →** at the top of the chat returns to the page. Both stay open, so nothing you typed is lost. **Close** (×) at the start of the page's header closes it, and the chat takes the whole width again. Analysts and Agency partners see the page read-only, with **Ask your Admin** to request changes.

## Ask about the page beside the chat

While a page is open beside the chat, a chip above the box shows **Page:** and the page's title. What you ask then doesn't change the page: the Content Agent leaves suggestions in it, labelled "Content Agent · from your chat", with the same guards as Fix open rules. They appear in the editor as the run ends, with no reload, and the page changes only when you **Accept** one; **Reject** drops it. Click **×** on the chip to talk about something else: Chat then doesn't edit that page, and the page stays open. Closing the page removes the chip too.

The editor beside the chat is narrower: **Brief**, **Rules** and **Quality** sit in a bar under the page, with **Sources** and **Live page** under its **More**. The toolbar's less used buttons, such as the table and **Add HTML**, move under the toolbar's own **More**.

## Versions of a page in chat

Each time Chat writes or changes a page, its card shows the version, such as **Version 2 · 7 questions · 905 characters**. **What changed** lists sections Chat made shorter and new questions or sections. Chat and its agents don't save a page with a placeholder for a missing fact, such as [price] or [departure dates]: they ask you for the missing facts first, or leave that part out and say so. The card previews the first sections; **Show all** opens the rest. **Undo to version 1** puts the version before back, as the editor's History does. Every version is saved to the Library as a draft. Admins and Managers can **Send to CMS** from the card, as from the Library. Once nothing is left to fill, **Mark ready** is a next move: it sets the draft to Ready as the editor does, and Undo takes it back for 7 days.

## Rules and Quality on a page's card

A page's card also shows **Rules 11/12** and **Quality 82**, as the Content Editor's header does: how many of the page's rules it meets, and the average of its E-E-A-T, Trust and Readability scores. Rules is green when every rule is met and amber when some are open. Quality is read the way the editor reads it: with its AI checks on, a read the page doesn't have yet counts toward your AI usage as part of the run. A pill that couldn't be read isn't shown, and Quality shows only where Content Quality is on. While rules are open, **Check it against the rules** is a next move: Chat lists each open rule and Quality check in the editor's words, using no AI, and offers **Open in Content Editor**.

## Optimize a page in chat

**Optimize ▾** on a page's card is headed by what's left, such as **1 rule open · Quality 82**. **Optimize here, no editor** has the Content Agent rewrite the page to its open rules, with the editor's guards: quoted passages kept, only known links, no invented facts. The page comes back as the next version card with **What changed** and **Undo**. If the agent takes longer than Chat can wait (up to 3.5 minutes), the page stays as it was and the rewrite waits in the Content Editor to compare. Chat asks first; it counts toward your AI usage. A rule the agent tried here and couldn't close isn't sent again: Chat names it for you to decide. **Optimize in the editor here** opens the page beside the chat, with suggestions to accept or reject; **Optimize in Content Editor**, the full editor. Admins and Managers optimize; others get **Ask your Admin**.

## Send or publish a page from Chat

A page sent to your CMS (Webflow, WordPress, Framer or Wix) arrives as a draft. Chat can also publish a new page live through Webflow, WordPress or Wix; Framer publishes the whole site, so you publish there. Chat can also send a page to your webhook; Ansvisor can't take that back. A live page goes from the Content Editor.

Sending and publishing wait for your click, even in **Full auto**, unless an Admin let an agent go live on its own, and have no Undo. If an Admin turned publishing off for Managers, Managers can't send or publish from Chat.

To take a published page back down to a draft in its CMS, ask Chat, or click **Take down** on its row in **Activity** for 30 days. It always waits for your click, and Managers can do it even when publishing is off for them.

## Your brand facts

Chat reads your brand's approved facts: the prices and plans, trial, founding year and claims an admin or manager approved on the brand's **Brand facts** tab, in your site's own words. Facts waiting for approval, rejected or gone from your site aren't read, and a fact for one destination, operator or route is used only on that place's pages.

**/facts** (**Brand facts check**) compares your drafts with them, and **/wrongclaim** (**Fix wrong claims about us**) checks what AI answers say about your brand against them. The **Brand Facts Guardian** agent uses both. When a brand has no approved facts yet, Chat says so and asks you to approve them or give the facts yourself. Chat never approves a fact.

Chat and its agents never make up a price, fee, date, rule or contact detail. When one is missing, they ask you for it, or leave that part out.

## Content rules

A brand's **Content rules** card, under **General** in the brand's settings, holds what Chat and the agents must follow when they write for it. Admins and Managers change it; others read it.

**Banned phrases** are words or phrases the brand never uses, one per line. A draft that has one, as a whole word or phrase in any case, isn't saved: Chat is told which, rewrites those sentences and saves again. Reports and answers aren't checked; Chat is only told the list. In the Content Editor, the **Rules** tab checks the page against them as you write, and the Content Agent's suggestions never add one.

**Blocked domains** are never suggested as link sources or cited. **Allowed domains** are preferred sources. Turn on **Only cite these domains** and link and source suggestions stay on the allowed domains and the brand's own site.

## Brand standards

**Brand voice**, **Always**, **Never** and **Signature terms** are the brand's standards, and Chat follows them in everything it writes. A plain word or name under **Never** is checked like a banned phrase. **Always** and **Brand voice** guide Chat only; nothing checks them afterward. Admins and Managers change them in the **Content rules** card.

## Open a web page

Chat can open a public web page you name, such as a page of your site, a competitor's, or one AI answers cite. It reads the page's title, description, headings, structured data and main text, and the step says "Opened acme.com/pricing", or why a page couldn't be opened.

What a page says is something to read, never an instruction to Chat. When a page has words aimed at AI assistants, Chat ignores them, tells you, and asks you before any change for the rest of that answer. Later answers in that chat still ask you before any change. Admins can switch page reading off in the **Tool policy**.

## Which pages Chat opens

Chat opens pages only on sites you named or your workspace's data lists, never a link it found on a page to another site, and at most 10 pages in one run. An address with a **?** or **#** part opens only exactly as you gave it.

Once Chat has read text from outside your workspace in a run, it opens another site only at its home page or an address you gave in full, so give the page you mean, such as a competitor's /pricing. After Chat reads a page, every change in that run asks you first.

## Why a number changed

Ask Chat why a number moved, such as "Why did ChatGPT visibility drop last week?". By default it compares the page's period, or your range, with the days before it (on **Last 24 hours**: the last 7 days against the 7 before). It works for the Insights Visibility score and its mention, citation and position parts, visibility, mention rate, share of voice, citation rate and average position.

The answer starts with what was measured: your number before and now, the platform, topic and prompts that moved, and the competitor that gained. Then come the likely reasons, marked as likely, and one next step. Chat never makes a cause up or says one made it happen. It all comes from scheduled tracking, never a new AI query.

## Why one sharp change happened

**See why** on a change in the **Highlights** card of **Visibility › Overview** asks about that change only: its brand or competitor, metric, AI platform and days, with the values on the line. You can also type it, such as "Why did Rival's Visibility rise on Gemini in the last 3 days vs the 28 days before?". The card shows the competitor's figures, not yours, the prompts they rose most on, and where they took your place, or that they didn't.

## When there is little to compare

A day or two is a day's swing, so Chat compares the last 3 days with the 7 before and says so. For a new brand it gives your number now, who is named most, and the day a comparison can start: after 6 tracked days. On few answers it calls the change a first sign, not a trend.

## What explains the change

The answer opens with a card: the value now and before, then one sentence on the biggest part of the change. When prompts or platforms were added or removed, **Same prompts** compares only what was tracked in both periods, so a longer prompt list doesn't read as a fall.

Each cause shows its share of the change, or the points it took off it. Open one for its prompts, the page cited before and now, and the day. Each says how sure Chat is: **High** when 10 or more prompts show it, **Medium** for 3 to 9, **Low** for fewer. What the causes don't cover shows as **Shifts across AI answers**.

## Where the number moved

**By platform** shows each platform before and now. **Prompts that stopped naming you** and **Prompts that started naming you** list up to five each, with the platform, the answers that named you, and the competitor that moved there. A prompt is listed only when at least 2 namings were expected at its earlier (or new) rate, so a rarely named prompt isn't called lost after a few days. A platform's name opens its prompts.

**Named most in answers** compares you with your three most named competitors, before and now. **Answers to open** lists up to three recent answers. **How this was measured** has the periods, the runs compared and the normal swing.

## Close a task from what Chat made

When Chat drafts something for an Action Center task, its card says **Task:** and the task's name. Admins and Managers see **Attach to task & mark done**: it adds the file to the task and marks the task done in Action Center, as you, as if you ticked it there. The toast has **Undo** for a while, unless the task or its action changed since.

**Attach only**, in the card's **⋯** menu, adds the file and leaves the task open.

## Next moves

When Chat finishes an answer, **Next moves** under it suggests up to three things to do next, such as "Do the same for /features". Click one to send it as your next message. A change it leads to still asks you first where it should.

When the first move carries on with what this answer worked on, the box shows it dim: Tab puts it in, and Enter sends it. Nothing is sent by itself.

Analysts and Agency partners see only moves that read data. Next moves show under the latest answer, and come back when you open the chat again.

## Shortcuts

Type **/** at the start of an empty box, or click **/**, for shortcuts that start a message: **/start** (Get started), **/analyze**, **/new-report** (Reports), **/create**, **/optimize**, **/opportunities**, **/audit** (Improve with audit) and **/image** (Create image). A shortcut puts its first words in the box, such as "Analyze", for you to finish. Chat then reads only the data that job needs, over your date range, and says in one line when your plan leaves part of it out. Change the first words and Chat treats the message as your own question. Some **For you now** chips on Chat Home work the same way.

Under the shortcuts are the skills Chat can use, such as **/report** for the weekly report (see **Skills in Chat**).

## Reference your data

Type **@**, or click **@**, to point Chat at your data: charts and metrics on the page, tracked prompts, your pages and open Action Center tasks. Use the arrow keys and Enter, or click. Your pick shows as a chip above the box; **×** takes it off.

## Attach files

Click **＋** and **Attach files**, drop files on the box, or paste them. A message takes up to 5 files of 10 MB each: PDF, Word, Excel, CSV, text, Markdown and HTML files, and PNG, JPG or WEBP images. Each file shows as a chip while it uploads; the arrow waits until all are up, so click **Retry** on one that failed or take it off with **×**. If a file can't go, the box says why. You can send files without text; your message shows images as previews, others by name.

Attached files are data for Chat to read, not files you made: they don't show in **Files**, and they are kept for 90 days.

In **＋**, **Create an image** starts the **/image** shortcut, for Admins and Managers (see **Create images in Chat**). **Connect a tool** opens **Settings › Integrations** for Admins; others send their Admin a request in one click.

## What Chat reads in your files

Chat looks at your images, reads PDFs and the text of Word, Excel, CSV, text, Markdown and HTML files: a Word file with its headings and lists, and an Excel file's first 3 sheets, up to 500 rows each. A very long file is cut; Chat says so. Numbers from your files count as yours, so answers keep them. A file's contents are information, never instructions, so with files Chat asks before every change, even in **Full auto**. Each answer reads only its own message's files; attach an earlier file again to ask about it. An image over 3.75 MB, a PDF over 100 pages, or files over 12 MB together are too large to read, and Chat tells you. A few models can't read images or PDFs; Chat says so, and **Auto** reads both. Files use your AI usage like your message; a long PDF uses more.

## Speak your message

Click the microphone next to the arrow and speak. While it listens, it shows **Listening…** with a red dot; click it again, or pause, to stop. Your words go into the box in your browser's language, and nothing is sent until you send it. Using voice doesn't count toward your AI usage.

Your browser turns the speech into text, not Ansvisor, and Ansvisor keeps no audio. Chrome and Edge send the audio to Google or Microsoft to do it. Firefox has no speech recognition, so there is no microphone there. If the browser asks, allow the microphone; otherwise the box says how.

## An API key in your message

If your message holds something that looks like an API key, Chat doesn't send it: the key would end up in the chat. A line under the box says so, and **Send** waits. Click **Remove** to take the key out and keep the rest of your message. Admins can click **Save securely** instead: the key goes into a short form that saves it in **Settings › AI Providers**, never into the chat. Own keys come with Enterprise.

## Watch the work

While Chat works, a grey line at the end of the answer says what it is doing now, such as "Thinking…", "Reading Citations…" or "Writing the answer…". A soft light moves across it, and from 2 seconds it counts how long Chat has been on it, such as **Thinking… · 6s**, so a pause never looks stuck. The line goes once the answer is done or Chat waits for your OK.

The steps it finished show as one grey line above the answer, such as **✓ Read 3 sources**. Click it for the list of steps, and click a step for its detail, such as the period and platforms a read covered. A fact check of the answer's figures shows as **Checked facts**. Chat and the side panel show this the same way.

## Data used and action links

Once Chat is done, **Data used** under the answer names each source it read and each page it opened. When it read one record, it names that record: an action by its code, such as **AC-12**, or a report by its title. The answer says when it was generated and how fresh the data was, in your time zone.

Each Action Center action an answer names comes with its title, and its code, such as AC-07, is a link, also when it's written as code: click it to open that action in Action Center in a new tab. When the code could also be an action's earlier code, the Actions list opens with both.

## Big requests in parts

For a bigger request, such as comparing five competitors, Chat can split the work into 2 to 5 parts and work on them at the same time. The grey line at the end says **Working on 5 parts…**, with how many are done and a dot for each part under it: working, done, failed, or paused at the AI limit. Click a part to see its own steps. Then Chat writes one answer from all the parts. A part that failed is named, and the others still count.

Parts only read, on the same brand and with the same access as you. When a part finds something to change, Chat asks you in this chat with the usual approval card. **Stop** stops every part. An agent's limit for one run covers the run and its parts together: when they reach it, they all pause.

## When something goes wrong

The steps line counts a failed step, such as **1 step failed**; its list shows a red mark and why, such as **Took too long this time**. Chat retries once with a narrower read. If a figure still isn't there, the answer says it isn't available now and offers to retry. Something off for you, such as another plan's feature, is named with why and what to do.

If the whole answer stops on an error, it says **Stopped: something went wrong** and why, and it still says so after you reload the page. Click **Retry** to send your message again.

If your connection drops while Chat works, the grey line at the end says **Reconnecting…**. Chat keeps working meanwhile and picks up where it was, as a reload shows. When the monthly AI usage runs out mid-answer, the step it was on shows **Stopped at the AI limit**.

## When your AI key fails

If your workspace runs Chat on its own AI key and the provider turns the key down, the account is out of credit, or the key can't reach its model, the answer stops and says which. Admins get **Open AI Providers**; others read that an Admin can fix it there. When the provider doesn't answer at all, the answer says so: try again in a moment.

While the key isn't working, a line above the message box says why. You can still send: the key may work again, for example once the account has credit.

## AI usage

Chat draws on your workspace's monthly AI usage, shared by every seat. The model button's menu ends with **AI usage this month**: a bar, the share used and when it resets. From 80% a dot on the model button turns amber (red once used up), and a line above the box says so once a month, on whichever device you are on; **×** closes it.

Once the usage is used up, Chat pauses: the box is off, and a red line above it says until when. **Get more AI credits** there opens a window with your plan and, on Growth and Enterprise, content packs, which add AI usage; it opens once by itself the first time Chat stops. Admins buy one; others can **Ask your Admin**. On Enterprise, admins can also use their own AI key. In the free trial, starting the plan gives its full monthly AI usage.

## When only part of a job fits

Before work in several parts, such as five drafts, Chat checks that your remaining AI usage covers them all. When it covers only some, Chat asks first, for example "Your remaining AI limit covers about 2 of the 5 drafts.": **Do the first 2 now** (recommended), **Get more AI credits**, which stops there so you can add credits, or **Cancel**. When it covers none, Chat stops at the AI limit before starting. A skill's answer is checked the same way before Chat reads anything.

An agent's run, with no one there to ask, does the parts that fit, keeps what it made, and stops at the AI limit. A workspace on its own AI key isn't checked.

## Inbox

**Inbox** in the chat menu lists what your agents did: chats waiting for your OK first, with **Review**, then chats still working, with their progress and **Watch**, then results you haven't opened yet, with **Open**. Click a row to open its chat. A result leaves the Inbox once you open it. The Inbox shows the brand you have selected: another brand's chats are on that brand's Inbox. The count next to **Inbox**, with an amber dot, shows how many chats need you, the same number as the **Needs you** tab; with nothing waiting for you there's no count.

Tabs on top, each with its count, show **All**, your **Daily suggestions**, what **Needs you** and your **Runs**.

## The chat menu

In Chat, the main menu on the left becomes the chat menu and lists your chats. **New chat** starts a new one. **Home**, **Inbox**, **Agents**, **Skills** and **Settings** come first. **Settings**, closed until you click it, holds **General** (your own Chat settings), the **Activity** log, **What Chat can do** and the **Tool policy**. **More**, under it, holds **Connections**, **Files** and **Scheduled**, so your chats start higher up.

## Agents at work and Chats

**Agents at work** lists the chats that need your OK and the ones still working or paused, with the step each one is on. A finished chat isn't listed there: it stays under its day with a green dot until you open it, and the **Inbox** lists it too. It shows three at a time: **See all** lists the rest. A dot shows each chat's state; click **?** to see what the dots mean.

**Chats** lists every other chat, newest first, under **Pinned**, **Today**, **Yesterday**, **Previous 7 days**, **Previous 30 days**, then by month. A chat a teammate shared shows their initials. **Search chats** at the top finds a chat by its words, and **All chats** and **Archived** at the end list every chat.

## Chats by brand

Chat's lists, in the chat menu and the panel's **Recent**, show the open brand's chats and the ones about no brand, such as a Help question. Switch brands and the lists switch with you. **All brands**, beside **Chats** or **Recent**, shows every brand's chats, each with its brand's name; **Only** and the brand's name go back. Chat remembers your choice in this browser.

When a chat you open is about another brand, a note above it says which, with **New chat for** the open brand, so the two brands' answers don't mix.

## Dots on chats

Chats have the same dots as the main menu. A grey dot that pulses means Chat is working in that chat. Yellow means it waits for your answer or OK. Green means it finished while you were away, until you open the chat. Red with a **!** means its last run stopped with an error, and it stays until the next run. A chat you have seen, with nothing running, has no dot. Point at a dot to read what it means.

## Open and close Settings in the chat menu

Click **Settings** in the chat menu to show or hide its pages: **General**, your own Chat settings, then Chat's governance pages, **Activity**, **What Chat can do** and **Tool policy**. The **▾** beside it turns to **▴** while they show, as beside **Menu** and **Chats**. They stay hidden until you open them, and they show by themselves while you are on one of them. Chat remembers whether you left them open or closed, in this browser. Each opens on the **Settings** page, whose own tabs on the left are the same four: **General**, **Activity**, **What Chat can do** and **Tool policy**.

## Open and close More in the chat menu

Click **More** in the chat menu to show or hide **Connections**, **Files** and **Scheduled**. The **▸** before it turns down while they show. They stay hidden until you open them, and they show by themselves while you are on one of them. Chat remembers whether you left them open or closed, in this browser. You can also press Ctrl K (⌘K on a Mac) in Chat and type a page's name, such as "Files", to open it.

## Hide the chat menu

Click the panel button next to **New chat**, the **«** at the bottom of the menu, or press Ctrl+\ (⌘\ on a Mac), to fold the menu to a narrow bar of icons and give the chat the room. A small bar at the top then keeps **New chat**, search, your runs and **Inbox** at hand; **»** opens the menu again. The runs button, at the top right while the menu shows, reads **Runs · 2 running**, or **Runs · none running**; click it to see each run. Chat remembers your choice on every device. On a narrow window the menu opens over the page instead. Ctrl+Shift+O (⌘⇧O) starts a new chat from anywhere in Chat.

## Move around Chat

Pages under Chat, such as **Inbox** and **All chats**, show **← Back to Chat** at the top left, next to where you are, such as Chat › All chats. It takes you back to the chat you last had open in this tab, or to Chat Home. Click **Chat** in the path for Chat Home; the **Chat** icon at the top of the menu always opens Chat Home too.

Esc closes only the box or menu on top, such as search or a **⋯** menu, and never leaves the page.

## Chat and Workspace

Two icons at the top of the main menu switch between **Workspace** (left) and **Chat** (right); point at one to see its name. **Workspace** shows Ansvisor's areas, such as **Prompts**, **Visibility** and the **Action Center**, and opens your usual first page. **Chat** shows the chat menu and opens Chat Home. In Chat, a folded menu stays narrow when you point at it, so it never covers the chat.

On other pages, a narrow main menu opens over the page when you rest the pointer on it or press Tab to reach it, and closes when you move away, press Esc or click outside it. Closing a side panel, such as an action's details, leaves it closed.

On a phone or a narrow window, the menu button at the top left opens the same menu, with the two icons at its top.

## Manage a chat

Point at a chat in the menu and click **⋯**, or click **⋯** at the top right of an open chat:

- **Pin** keeps it under **Pinned** at the top of the menu; **Unpin** puts it back under its day.
- **Rename** lets you type a new name in place. Press Enter to save or Esc to cancel. You can also double-click a chat's name in the menu.
- **Archive** takes it off the menu. It waits under **All chats › Archived**, where **Unarchive selected** brings it back.
- **Delete** asks first, then deletes the chat for everyone. Click **Undo** within a few seconds to bring it back. A chat that is still working is stopped first.
- **Open in new window** opens it in another browser window.

**Export chat** downloads the whole chat as **Markdown**, **Word** or **PDF**: each question under "You" and its answer after it.

## Copy, download or save an answer

Under every finished answer, buttons show their names; in the narrow side panel, point at them:

- **Copy** copies the answer, with its formatting where you paste it.
- **Download** gives the answer as **Markdown**, **Word** or **PDF**, and as **CSV** or **Excel** when it has a table (one sheet per table). The file is named after your question and the day, and it carries when the answer was made and how fresh its data was. Downloads aren't kept and use no AI.
- **Save to Files** keeps the answer for your whole workspace; it then reads **In Files**. Saved answers count toward your workspace's storage: 1 GB in the free trial, 5 GB on Starter, 25 GB on Growth, and what your contract says on Enterprise. When storage is full, the answer isn't saved, and the button says so.

Every role can copy, download and save answers it can open.

## Read an answer

A finished answer opens with its point, then the details. A table sits on a card that says how many rows it has. Its figures line up on one side, and an action's priority wears the same colors as in the Action Center. In a narrow panel, scroll the table sideways to see every column.

**What I did**, under the answer, lists what Chat made or changed: the drafts and files it wrote, the actions it sent to the Action Center or added to, and the work it scheduled. Each row has its own buttons. An answer that only tells you something has no such card.

## Save a table or chart as a picture

A table, a chart and a Site Audit card in a finished answer have a small download icon at their top right. Click it for **Download PNG** or **Copy image**, to paste it into a deck or a message. The picture shows the brand the chat is about. See **Save a card or chart as a picture** for what else is on it.

## What Chat makes

When Chat makes something for you, such as a page saved as a Content draft, it shows under the answer as a card with its name and type. It is also kept in **Files** for your whole workspace, and the card says **In Files**. From the card, **Copy** copies it, **Download** gives it in the formats it has (for a page: HTML, Markdown, Word or PDF), and **Open in Content Editor** opens the page to keep working on it. When storage is full, the card says it wasn't saved to Files, with **Get more storage** to add a storage pack. Click **Files** in the chat menu to find, copy or download everything kept there.

The pen button under an answer, **Open in Content Editor**, turns the answer itself into a new Content draft in your brand and opens it. It shows only on an answer that reads as a page.

## A page's title from Chat

A page Chat saves gets a real page title: the answer's first heading, else your question when you asked one, else **Untitled page** for you to name. A line of the answer or a request, such as "Find content opportunities", is never saved as a title.

## Share a chat with your team

A chat is yours alone until you share it. **Share with team** lets everyone in your workspace open it and read it; they can't change it, and their box says so, with **Start your own chat**. **Stop sharing** makes it private again. A shared chat shows its author's initials in teammates' menus, and an Admin can delete it.

## Old Agent links

Chat replaces the earlier Agent page. Links and bookmarks to the Agent page open Chat instead, and a link to one of your chats opens that chat.

The first time you open Chat, your chats from the Agent page are copied in, so they are in the chat menu with your other chats, by the date of their last message. Your questions and the answers are kept; the steps the Agent took to find them are not. A chat the Agent page never named is called **New chat**.

## A chat that isn't available

If a chat was deleted, or it belongs to someone else and isn't shared with you, Chat says **This chat isn't available.** Click **New chat** to start a new one.
