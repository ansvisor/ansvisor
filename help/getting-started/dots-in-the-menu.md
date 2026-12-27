---
title: Dots in the menu
route: /dashboard
keywords: [menu dot, green dot, yellow dot, red dot, grey dot, grey ring, new results, needs you, needs attention, working on it, waiting for answers, settings dot, account menu dot]
synonyms: [what does the dot mean, colored dot, notification dot, badge in the menu, unread]
plan: all
updated: 2026-12-27
last_checked: 2026-12-16
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/menu-access.mdx, docs/guides/action-center.mdx]
---
Small dots in the main menu show where something is new since you last opened a page, where something broke, and where Ansvisor is working right now. While an area's pages are open under it in the menu, each dot is on its page; closed, the area shows its pages' strongest dot.

## Green: New results

A green dot means new results since you last opened the page. After each nightly tracking run, it shows on **Visibility** and **Prompts** in the menu, and on the page's tabs that have them: **Overview**, **Mentions** and **Citations**, and **Tracked** in **Prompts**. On **AI Traffic & Revenue**, a green dot means the snippet or Google Analytics is now connected. Each dot goes once you open its page.

## Yellow: Needs you

A yellow dot means something waits for you. It shows on **Actions** in the **Action Center** when new actions arrive, on **Opportunities** in **Content** when new opportunities arrive, on **Prompt Suggestions** when there are new suggestions, and on **Tracked Prompts** while prompts wait because your plan is full. On **AI Traffic & Revenue**, it stays until the snippet or Google Analytics is connected. Only admins and managers see yellow dots.

## Red: Needs attention

A red dot with a **!** means something broke and needs fixing. It shows on **AI Traffic & Revenue** when Search Console or Google Analytics is disconnected, on **Audit** when the latest audit found your site blocking AI crawlers, on **Library** in **Content** when a page didn't reach your CMS, and on **Agents** when the latest run of one of your agents failed. Opening the page doesn't clear it: it goes once the problem is fixed. **Today** lists it first under **Waiting for your OK**, with a link to fix it. Only admins and managers see red dots, and the demo brand shows none.

## Grey: Working on it

A grey dot that pulses means Ansvisor is working on it right now: an agent is running (**Agents**), the Content Agent is writing a page (**Editor**), or an audit is running (**Audit**).

While tracking runs, **Visibility** and **Tracked Prompts** show a pulsing grey ring instead, **Sent · waiting for answers**: your prompts were sent to the AI engines and their answers are on the way. Visibility then says how many are in.

Grey goes soon after the work ends. Everyone sees grey dots. If you have asked your device for less motion, it holds still.

## Areas and their tabs

The menu has one line per area, and an area's dot is the strongest of its pages': red wins over yellow, yellow over green and green over grey. The tabs at the top of the area's page show which page it is, with the same dot beside the tab's name. When the menu is folded to icons, the dot shows on the area's icon. Point at a dot to read what it means, such as **Needs attention: Search Console disconnected**; screen readers say it too.

## In Chat and on agent cards

Chat's chats and the agent cards in **Action Center › Agents** use the same dots. A chat is grey while Chat works in it, yellow while it waits for you, green when it finished while you were away, and red when its last run stopped with an error. An agent's card is grey while it runs, yellow while it waits for your OK, and red when its last run failed.

## In Settings

Admins and managers also see dots for **Settings**: on the account menu under your name, on the matching Settings tabs, and the strongest one on your avatar and the gear. **Members & invites** is green when people joined since you last opened it, with their names at the top of the tab, and yellow when an invite expired without being accepted or every seat is taken. **Integrations** is red while a Google sign-in, CMS site or Slack is disconnected, and green when a teammate connected one. **API & MCP** is green when an MCP client such as Claude connected. **Plans & billing** is yellow in a trial's last 3 days and red when a payment failed. Green goes once you open the tab; yellow and red stay until they're dealt with.

## Dots on pages

The same dots show inside some pages, beside a title: on actions in **Actions**, on rows in **Content Plan** and **Library**, and on the status line and **Issues** tab in **Site Audit**. They follow the same colours and rules, and never replace a row's status.

## Who sees which dots

The demo brand shows green and grey dots only, a workspace whose plan ended shows no yellow, and a section off your menu shows none. **Action Center** has no number beside it in the menu, nor do its **Actions** and **Signals** tabs: their dots say when something is new or waiting, and each list shows its own count.
