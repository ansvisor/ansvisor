---
title: Send pages to Ghost as draft posts
route: /dashboard/settings/integrations
keywords: [ghost, ghost cms, draft post, admin api key, send to cms, custom integration]
synonyms: [publish to ghost, ghost blog, ghost pro, connect ghost]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/send-to-cms.mdx]
---
If your blog runs on Ghost, Send to CMS can put each Content Editor page there as a draft post. You publish it in Ghost. Ansvisor never publishes on its own.

## Connect your Ghost site

In Ghost, open **Settings › Integrations** and click **Add custom integration**. Name it Ansvisor. Ghost shows an **API URL** and an **Admin API key**: copy both. Use the Admin API key, not the Content API key.

In **Settings › Integrations** in Ansvisor, open the **Ghost** card with the brand selected, paste the **API URL** and the **Admin API key**, and click **Connect**. Ansvisor checks the site before it keeps anything. The key is kept encrypted and never shown again. Only admins and managers can connect.

## Send and publish

In the Send dialog, pick **Ghost**. The page goes as a draft post with its title, slug, meta title and meta description, which is also its excerpt. Its structured data goes in the post's code injection. Sending again updates the same draft. If the post is already published or scheduled, a new draft is made: move the text over in Ghost. Once you publish the post, the page shows as **Published** in the Library.

## Change the key or disconnect

**Change key** takes a new key. If Ghost refuses the saved key, the card says **Key refused** and asks for a new one. **Disconnect** removes the key from Ansvisor; delete the integration in Ghost too, so the key stops working.
