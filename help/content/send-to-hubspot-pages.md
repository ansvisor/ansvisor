---
title: Send pages to HubSpot as site pages or landing pages
route: /dashboard/settings/integrations
keywords: [hubspot, hubspot site page, hubspot landing page, page template, send to cms, draft page]
synonyms: [hubspot pages, hubspot website page, hubspot cms pages, hubspot landing pages]
plan: growth
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/messages/en.json, docs/guides/send-to-cms.mdx]
---

Send to CMS can put each Content Editor page into HubSpot as a draft site page or a draft landing page, instead of a blog post. You publish it in HubSpot. Ansvisor never publishes on its own.

## Choose site pages or landing pages

On the **HubSpot** card in **Settings › Integrations**, turn on **Send pages to HubSpot as drafts**. Under **Pages go to HubSpot as**, pick **Site pages** or **Landing pages**. Then pick a **Template** and click **Save**. Only admins and managers can change it; others see what was picked.

## Which templates you can pick

HubSpot makes every page from a template. The card lists the templates your HubSpot pages of that kind already use, with how many pages use each, so a new page looks like the others. If the account has no page of that kind yet, create one in HubSpot first. The page's text goes into the template's drag-and-drop area, as one rich text module.

## What goes to HubSpot

The page goes as a draft with its title, slug, meta title, meta description and featured image. Its structured data goes into the page's head. Sending the page again updates the same draft; a published page keeps what people read until you publish the changes in HubSpot. Once you publish it, the Library shows the page as **Published** with its address.

## Back to blog posts

Pick **Blog posts** under **Pages go to HubSpot as** and click **Save**. Pages then go to the blog picked under **Blog posts go to**. Pages already sent as site or landing pages stay in HubSpot.
