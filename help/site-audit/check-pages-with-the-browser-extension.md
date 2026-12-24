---
title: Check any page with the Ansvisor browser extension
route: /dashboard/audit
keywords: [browser extension, chrome extension, firefox, ai readiness, page check, extension]
synonyms: [check a page in chrome, audit the page I'm on, chrome add-on, readiness score in the browser]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [integrations/browser-extension/README.md]
---
The Ansvisor browser extension for Chrome checks the page you have open against Site Audit's rules: can AI crawlers read it, and is it built so AI answers can cite it? Click the Ansvisor icon in the toolbar to check the page. No account is needed for the check.

## What the check shows

A score from 0 to 100 for the page, with one bar for each Site Audit group: Structure, Content, Authority, E-E-A-T and Trust. Below them, each group lists the checks to fix, worst first, with a one-line fix for each. For example, it names the AI crawlers your robots.txt blocks, or how much of the text only shows after JavaScript runs.

The checks that pass are listed under **Passed**. The few that need AI, such as entity coverage, are listed under **Need a full audit in Ansvisor**. The icon shows the page's score once you've checked it.

## Your page stays in your browser

The checks run in your browser and use no AI. The extension reads the page only when you click the icon. Besides the page itself, it reads only the site's robots.txt and llms.txt, and the page as it's sent before JavaScript runs. Nothing is sent to Ansvisor for the check.

Browser pages, extension stores, PDFs and local files can't be checked.

## See your brand in AI answers

Create an API key under **Settings › MCP & API Keys**. In the extension, open **Settings** with the gear icon, paste the key and choose **Save**. Your browser asks once to let the extension reach Ansvisor.

The **My brand** tab then shows the last 30 days next to the 30 before: visibility, mentions, citations and share of voice. It also shows the rivals AI picks most, and how often AI answers cited the open page. The brand is picked from the open site, and you can change it. Only the key goes to Ansvisor, never the page.
