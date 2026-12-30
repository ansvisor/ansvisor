---
title: Action tasks and how they are checked
route: /dashboard/action-center/actions
keywords: [tasks, task status, send to webhook, confirm send, check now, regenerate tasks, done when, how we check, attached from chat, ready for review, removed prompts, re-plan, task language, tasks in english, brand language, suggested address, new page address, topic prompts, closest page, technical fix, robots.txt, blocked bots, gptbot, canonical tag, broken page, redirect, structured data, internal links, failing checks, target urls, link from, ai traffic, ai visits, google analytics, key events, engaged sessions, bridge links, product pages, competitor, competitor ahead, competitor sources, cited sources, target url, visibility score, third-party sites, review sites, forums, outreach, get listed, search console, google searches, impressions, clicks, click rate, fan-out searches, country, region, platform, perplexity, google ads, ad spend, paid overlap, wrong price, product feed, sold out, out of stock]
synonyms: [steps, subtasks, to-do items, task checks]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/action-center.mdx, server/src/lib/action-center/tasks/page-facts.js, server/src/lib/action-center/tasks/work-context.js, server/src/lib/action-center/tasks/traffic-facts.js, server/src/lib/action-center/tasks/competitor-facts.js, server/src/lib/action-center/tasks/source-facts.js, server/src/lib/action-center/tasks/search-facts.js, server/src/lib/action-center/tasks/place-facts.js, server/src/lib/action-center/tasks/paid-facts.js, server/src/lib/action-center/tasks/price-facts.js, server/src/lib/action-center/tasks/sold-out-facts.js]
---
Each action comes with tasks: concrete steps such as "Update /subscriptions to answer “Is a coffee subscription worth it?”" or "Add structured data to these pages". You find them on the action's **Tasks** tab. A new action's tasks name the prompt, page or competitor they are about, and come with **Where**, **How** and **Done when** already filled in from what the action found.

## What a task tells you

Open a task to see:

- **What**, **URL** (the exact page), **Where** and **Why**;
- **Change**: the text before and after, or the text to add;
- **How**: one step per line;
- **Done when** and **How we check**;
- **Type** (Content, On-page, Technical, Outreach, PR or Product), **Effort** and **Role**.

Click **Edit** to change any of them.

## Tasks for a topic

A topic action's tasks name its prompts: the first three, and how many more. A page to write gets **Where** "New page · suggested address", such as /guides/cold-brew. **Why** says no page on your site is linked to those prompts yet and, when one of your pages comes close, names it so you can check it first. A task links that page to the new one.

The address uses the folder your site keeps such pages in, such as /blog, else one that fits the page and the **Site type** in the brand settings. The brief plans its shape, such as a comparison table or steps in order. The draft asks for the proof your kind of site needs: products and prices for a store, who it's for and a customer example for B2B, price, where it's available and how to book for a B2C service, screenshots for an app.

## Tasks for an AI traffic action

An action about AI visits names its pages by path, and what the night measured on them:

- **AI visits**: how the first page's AI visits moved, such as "fell from 40 to 12", and the platforms that sent most of them.
- **Google Analytics**: the share of AI visits that engaged and the key events per 100 visits, next to the whole site's. A page only the tracking snippet measures shows its visits only.
- **Prompts**: the prompts whose **Target URLs** include the pages. For product pages, the prompts each product is asked in most.
- **Bridge links**: each suggested link, the page it goes on, the page it points to, its link text and why.

These come from what **AI Traffic & Revenue** and Google Analytics already counted: nothing is fetched again. An AI traffic action whose tasks can't name a page stays a signal.

## Tasks for sold-out products

When AI answers still show a product on 3 of the last 7 days after every size and color of it sold out in your catalog, the task names up to three such products, how many answers showed each, and the products in stock from the same category. Link each sold-out product's page to them, then mark the task done. Ansvisor doesn't change your store or your feed. **Visibility › Products › Shelf** lists every such product.

## Tasks for a technical fix

A technical fix's tasks name its pages by path, such as "/pricing, /guides/crm and 4 more", and what was found on them:

- **AI crawler access**: the bots robots.txt blocks, such as GPTBot, and your robots.txt address to change. Bots a firewall or CDN refused are named too.
- **Broken cited pages**: the error AI visitors get, and the working page to redirect to.
- **Canonical tags**: what the tag gets wrong, such as pointing to another site, and the address it should point to.
- **Structured data**: the types your pages already have and the checks that fail.
- **Internal links** and **outdated content**: how many links a page gets, and how long ago the oldest page was updated.

These come from Site Audit and the nightly checks: nothing is fetched again. A technical fix whose tasks can't name a page stays a signal.

## What a technical fix reads from your data

Some technical fixes also read your own data in Ansvisor, so their tasks can say more:

- **Low AI-readiness pages**: the checks each page fails on its latest Site Audit, the most common first.
- **Content gaps**: the prompts whose **Target URLs** include the pages, so the tasks open those prompts' AI answers. With none, a task asks what Site Audit found the pages leave unanswered.
- **Internal links**: up to three of your pages on the same subject to link from. They're matched on the words in their titles and addresses, so check that each fits.

These are read when the action opens. Nothing is fetched and no AI is used.

## Tasks for a competitor action

An action about a competitor names the competitor, even with no prompt to name, and what the night measured about it:

- **How far ahead it is**: its mentions or citations against yours, or its visibility score this week and last.
- **Where it leads most**: the prompt and platform, and where each of you is named there, such as "position 1.5 on average, and you aren't named".
- **Sources**: the sites cited most in the answers that name it and not you, and in how many of them.
- **Its pages**: a page of its that your answers started citing lately, or one it changed, with the Site Audit checks it gained.
- **Your page**: the prompt's **Target URL**, when you set one.

These come from what tracking already recorded: nothing is fetched again, and no contact details are collected.

## Tasks for a third-party site

An action about a site AI answers cite, such as a review site or a forum, names the site in every step, and what tracking measured there:

- **How often it's cited**: in how many AI answers to your prompts, and in how many of those you're named, or a competitor is and you aren't.
- **Who is named there**: the competitor named most in the latest answers citing it.
- **Its pages**: the pages of it AI cites most, and the prompts those answers answer.
- **How to get on it**: a step that fits the kind of site, such as claiming a listing on a review site or answering a thread on a forum.

Requests go through the site's own submission or contact page. No step names a person or an address to write to.

## Tasks for a search action

An action about Google searches from **Google Search Console** names the searches, the first three and how many more, with what was measured for the first in the last week:

- **Impressions and clicks**, and, after a drop, the clicks the week before.
- **Average position**, and the share of searchers who click your result next to the share that usually does at that position.
- **Your prompt**: the tracked prompt the search matches, and the page its **Target URL** names.

An action about **fan-out searches**, the web searches AI runs while answering your prompts, names each search, how many of your prompts' answers ran it, the prompts, and the competitor named most where it ran.

## Tasks for a country or platform action

An action about a **country** names it and the country where AI names you most, with the share of AI answers that name you in each. It starts with the prompts AI answers there without naming you, those it names you for in the best country first. You're done when the share rises past the one measured when the action opened.

An action about a **platform**, such as Perplexity, names how often it names you next to the best platform, or next to the week before after a drop, and starts with the prompts it doesn't name you on.

## Tasks for a paid overlap action

When AI already names you near the top for a prompt and your **Google Ads** spend on its searches is rising, the task names the prompt, the spend in the last 30 days next to the 30 before, the clicks and the search terms. You decide whether to keep, lower or pause the spend.

## Tasks for prices AI shows wrong

When AI answers send shoppers to your own product pages with a price that isn't your catalog's, on 3 of the last 7 days, the task names up to three products with both prices. Check that the product page, its structured data and your product feed give the same price, then mark the task done. Ansvisor doesn't change your store or your feed. **Visibility › Products › Shelf** lists every such product.

## The language tasks are written in

A task's title, **Where**, **How** and **Done when** are written in your brand's language, the one picked for its target market, when the task is made. A Turkish brand gets Turkish tasks, whatever language each teammate reads the app in. Prompts, page addresses and names stay as they are. Tasks the AI writes with **Regenerate tasks** follow the same language. A language the app doesn't offer gets English.

Tasks made before this stay as they were written until the action's tasks are made again, by **Regenerate tasks** or when a newer action replaces it. A task you edited keeps your words.

## How we check

**How we check** says how a task is confirmed:

- **Automatic**: Ansvisor fetches the page again.
- **Re-run**: the prompts run again.
- **Manual**: you confirm it.

Automatic checks run every night, and when you click **Check now**. Only pages on the brand's own site are read. A task that passes is completed by itself, and History says so. One that doesn't shows **Last check** with what is still missing. Site Audit fixes are checked by your next audit.

## What an automatic check looks for

- **A broken page**: the page answers again.
- **Publishing**: the page answers where it wasn't before.
- **Structured data**: the audit checks that raised the action now pass on the page.
- **Crawler access**: robots.txt lets the AI crawlers in, and the page isn't noindex. When the audit saw a CDN or firewall turn AI bots away, the page is asked as those bots again, and the task stays open while they're still turned away.
- **Optimizing or refreshing**: the page changed by more than a date, a price or a rotating quote. Blocks that change by themselves, such as the latest posts, don't count.
- **New text**: the task's new text is on the page, and the text it replaces is gone.
- **Internal links**: each page links to its page under **Link to** or **Links**, else the action's page.

A task you reopen after it passed stays open: the call is yours.

## Task status

A task's status is **To Do**, **In Progress**, **Completed**, **Skipped** (with a reason), **Waiting Approval**, or **Failed** when Ansvisor couldn't carry it out itself and it needs doing by hand. Skipped tasks leave the count, so they don't hold an action short of done. Use **Add task** for work of your own, and delete tasks you don't need.

## Hand a task on

From a task you can:

- **Create content** or **Optimize page**: open a draft in the Content Editor for this task. **Open draft** returns to it, and marking the draft ready completes the task.
- **Send to Content**: send a content task to Content as an opportunity, where a brief can be written for it.
- **Send to webhook**: post the task to the brand's webhook, for a workflow outside Ansvisor. It asks first, naming the webhook's site, such as hooks.zapier.com, since Ansvisor can't undo the send. Set it up under **Content › Webhook Settings** with the **Action Center task sent** event selected. It's for admins and managers.

## Files attached from Chat

When Chat attaches a file or a draft to a task, the task's details list it under **Attached from Chat**: its name, who attached it, when, and **Open**. A draft opens in the Content Editor; any other file downloads. A paperclip with a count shows on the task row.

Each attachment is also a line in the action's **History**, as is a task Chat set to **Ready for review**. Neither changes the task's status: you mark it done yourself.

## Regenerate tasks

Where AI task writing is on for your workspace, **Regenerate tasks** writes the action's tasks again from its evidence, in your brand's terms, by the **Site type** in the brand settings. Done, under-way and hand-added tasks stay. It uses your plan's monthly AI allowance, so it's for admins and managers.

The AI also reads this brand's last three closed rounds of the same action. It builds on what improved results here, and doesn't hand out again a task that was done without effect. A task it writes without its URL, Change, Done when or How we check waits on **Needs review**.

## Prompts removed since the action was created

An action keeps the prompts it was made for. When some are deleted or paused later, the action says so next to its count, such as "(4 prompts removed since this action was created)", in the list and in the open action. Click that note to see which prompts they are, each marked **Deleted** or **Paused**.

When more than half of an action's prompts are gone, its tasks may no longer fit. Admins and managers then see **Re-plan with the remaining prompts** under the list. It works like **Regenerate tasks**: it asks first, writes the tasks again for the prompts left, and keeps done, under-way and hand-added tasks. Regenerated tasks never cover removed prompts.

## Tasks Ansvisor does itself

Some tasks that only read data, such as checking a page's traffic in your connected Analytics, can be carried out by Ansvisor overnight. The action's History says so. Nothing that would change something outside Ansvisor runs without your approval: such a task waits as **Waiting Approval**.

## Comparing pages overnight

Two tasks compare pages for you overnight:

- **Compare competitor content and coverage** reads up to three pages AI answers cited for the action's prompts, your competitors' first, and your own cited page. It says which checks at least half of their pages pass that yours doesn't.
- **Find what sets your winning pages apart** compares up to three of your winning pages with your other pages that Site Audit checked. It lists what most winning pages have and the others lack, and the pages missing the most of it.

When there is nothing to compare, the task stays open with the reason, and Ansvisor tries again a week later.
