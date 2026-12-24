---
title: Check drafts in WordPress with the AI readiness panel
route: /dashboard/audit
keywords: [wordpress, block editor, gutenberg, ai readiness, draft check, wordpress plugin]
synonyms: [check a post before publishing, wordpress panel, readiness score, audit a draft in wordpress]
plan: all
updated: 2026-12-25
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [integrations/wordpress/README.md]
---
The **Ansvisor AI Bots** plugin for WordPress adds an **Ansvisor AI readiness** panel to the block editor. It checks the post you're writing against Site Audit's content rules as you type, so you can fix it before it goes live. Open it from the Ansvisor icon in the editor's top bar.

## What the panel shows

A score from 0 to 100 for the draft, with one bar for each group: Content, Structure, Authority and E-E-A-T. Below them, each group lists the checks to fix, with a one-line fix for each. Some have a link that takes you to the block, such as an image without alt text. The checks that pass are listed on one line.

A draft with only a few words isn't scored yet. When every check passes, the panel says the draft is ready for AI answers.

## What it checks

It runs 14 of Site Audit's checks: a direct answer first, page length, readability, promotional tone, an FAQ section, H2 sections, question headings, lists, tables, alt text, statistics, authority links, an out-of-date year in the title and first-person evidence. They use the same pass marks as Site Audit.

The score is an estimate for the draft. After you publish, Site Audit also checks the live page, such as its schema, its speed and whether AI bots can reach it.

## Your draft stays on your site

The checks run in your browser and use no AI. Nothing leaves your site for them.

## Show your brand's visibility

To see your brand's visibility in AI answers next to the draft, create an API key under **Settings › MCP & API Keys**. In WordPress, paste it on the plugin's settings page, save, then choose the brand. The panel then shows the last 30 days' visibility and its change from the 30 days before. The draft is never sent.

## In your site's language

The panel and the plugin's settings page follow your WordPress language. They come in English and Turkish: set **Settings › General › Site Language** to Türkçe, or choose it in your own profile, to see them in Turkish.
