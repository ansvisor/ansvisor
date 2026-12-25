---
title: Check a server log for AI bots without an account
route: /dashboard/traffic
keywords: [free log checker, access log, AI bots, GPTBot, ClaudeBot, public tool, no account, bot errors]
synonyms: [which AI bots read my site, log file analyzer, read nginx log, does ChatGPT visit my site, free AI crawler checker]
plan: all
updated: 2026-12-26
last_checked: 2026-12-26
owner: Cihan
app_version: 0.5.0
approved: false
sources: [help/ai-traffic/ai-bots.md]
---
The free AI bot log checker is a public page on Ansvisor Cloud, so anyone can use it without an account. Drop in your server's access log, or choose **Try an example**, and it shows which AI bots read your site and which pages gave them an error. Below the tool, **How it works** and **Questions and answers** explain it, and **More free tools** opens the others.

## What happens to your file

It stays on your computer. The log is read in the browser: the page sends nothing of it to Ansvisor or anyone else, saves nothing and runs no visitor analytics. Visitors' IP addresses are never shown, nor what follows a question mark in an address. A large file shows how much is read so far, and **Stop** ends it.

## Files it reads

Apache and nginx logs in the combined format, IIS logs (W3C extended format, with their Fields header line), Caddy access logs, or one request a line with the fields the webhook uses: the same files as **Upload a log file** in AI Traffic & Revenue. A gzipped file works too; unpack a zip first. There is no size or date limit.

The common log format doesn't name visitors, so the page can't tell whether AI bots came. It says so, and asks you to change the log's format.

## Fix these first

Pages an AI bot couldn't open come first, grouped as **Blocked**, **Not found** and **Server error**, each with how to fix it. A bot in bold came for someone asking an AI at that moment. A page leaves the list when a bot of the same type opened it later in the log.

## The rest of the result

- **Bots that came**: requests, pages and errors for each bot, by what it comes for.
- **Most read pages**, and **What your site answered**, by status code.

**Download** gives every page, bot and status as a CSV file, what to fix first.

If the log has no AI bots, the page lists possible reasons and the bots it looks for.

## Names can be faked

This page counts bots by name only. When you connect your site under **AI bots** in AI Traffic & Revenue, Ansvisor also checks that each request came from an address the bot's company publishes. A bot reading a page isn't a promise that AI answers use it.
