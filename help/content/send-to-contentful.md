---
title: Send pages to Contentful as draft entries
route: /dashboard/settings/integrations
keywords: [contentful, headless cms, draft entry, content type, personal access token, send to cms]
synonyms: [publish to contentful, contentful space, connect contentful, cma token]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/send-to-cms.mdx]
---
If your site reads its content from Contentful, Send to CMS can put each Content Editor page in your space as a draft entry. You publish it in Contentful. Ansvisor never publishes on its own.

## Connect your space

In Contentful, open **Settings › CMA tokens** and create a personal access token, as a user who can create and edit entries. Copy the **Space ID** from **Settings › General settings**.

In **Settings › Integrations** in Ansvisor, open the **Contentful** card with the brand selected. Enter the Space ID, the environment (usually master), the data region and the token, and click **Connect**. Ansvisor checks the space before it keeps anything. The token is kept encrypted and never shown again. Only admins and managers can connect.

## Pick where pages go

Pick the **content type**, then the field for each part of the page: title and body are required; slug, excerpt, meta title and meta description are optional. The body can be Rich Text or Long text (sent as Markdown). Enter the **live address** with {slug} in it, where a published page shows on your site, and click **Save**.

## Send and publish

In the Send dialog, pick **Contentful**. The page goes as a draft entry. Images and structured data aren't sent. Sending again updates the same entry; if it's published, the change waits until you publish it. Once you publish the entry, the page shows as **Published** in the Library.

## Change the token or disconnect

**Change token** takes a new token. If Contentful refuses the saved one, the card says **Token refused**. **Disconnect** removes the token from Ansvisor; revoke it in Contentful too.
