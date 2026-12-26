---
title: Send a brief or draft to Google Docs
route: /dashboard/settings/integrations
keywords: [google docs, send to google docs, brief, draft, export]
synonyms: [export to docs, google doc, share draft for review, send brief to drive]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/lib/content/send-to-docs.ts]
---

Send a Content Editor draft or its brief to Google Docs, so your team can review and edit it there before it goes to your site. Each send creates a new Doc in your own Google Drive.

## Connect your Google account

Each person connects their own Google account in **Settings > Integrations > Google Docs**. It is yours alone: teammates see their own connection there, and no one else can use or disconnect yours. Ansvisor asks Google only for access to the Docs it creates for you, never to the rest of your Drive. On a self-hosted installation, the card says when Google Docs needs setting up.

## Send a draft

In the Content Editor, choose **Export**, open **Platforms** and pick **Google Docs**, then choose **Send to Google Docs**. The Doc has the same content as the Word file: the page fields' table, headings, lists, links, tables and images. When Google can't load an image, its link takes its place. Choose **Open in Google Docs** to see it. Next time, the dialog shows the last Doc you sent from this browser. **Copy instead** still copies the page to paste into a Doc yourself. Not connected yet, **Connect Google Docs** opens Settings.

## Send a brief

On the **Brief** tab, choose **Send to Google Docs** under the outline. The Doc lists the brief's fields, its outline with each heading's answer, key points and facts, and its keywords.

## Every send is a new Doc

Sending again never changes a Doc you already have. Edit the Doc in Google Docs as you like; to send the latest draft, send it again.
