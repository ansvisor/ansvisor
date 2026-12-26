---
title: Send a brief or draft to Notion
route: /dashboard/settings/integrations
keywords: [notion, send to notion, brief, draft, export]
synonyms: [export to notion, notion page, share draft for review, send brief to notion]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/lib/content/send-to-docs.ts, server/src/lib/notion-export.js]
---

Send a Content Editor draft or its brief to Notion, so your team can plan and review it there before it goes to your site. Each send creates a new private page in your own Notion workspace.

## Connect your Notion workspace

Each person connects their own Notion workspace in **Settings > Integrations > Notion**. It is yours alone: teammates see their own connection there, and no one else can use or disconnect yours. Ansvisor can only add pages to your workspace; it can't read your other pages. On a self-hosted installation, the card says when Notion needs setting up.

## Send a draft

In the Content Editor, choose **Export**, open **Platforms** and pick **Notion**, then choose **Send to Notion**. The page has the same content as the Word file: the page fields' table, headings, lists, links, tables and images. Its title is the page's title. When Notion can't take an image's address, its link takes its place. Choose **Open in Notion** to see it. Next time, the dialog shows the last page you sent from this browser. **Copy instead** still copies the page to paste into Notion yourself. Not connected yet, **Connect Notion** opens Settings.

## Send a brief

On the **Brief** tab, choose **Send to Notion** under the outline. The page lists the brief's fields, its outline with each heading's answer, key points and facts, and its keywords.

## Where pages go

Each page lands at the top of your workspace's **Private** section. Move it to any page or teamspace in Notion as you like.

## Every send is a new page

Sending again never changes a page you already have. Edit the page in Notion as you like; to send the latest draft, send it again.
