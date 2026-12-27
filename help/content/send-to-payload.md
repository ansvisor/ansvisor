---
title: Send pages to Payload as drafts
route: /dashboard/settings/integrations
keywords: [payload, payload cms, headless cms, draft, collection, api key, send to cms]
synonyms: [publish to payload, connect payload, payload drafts, payload blog]
plan: all
updated: 2026-12-27
last_checked: 2026-12-27
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/send-to-cms.mdx]
---
If your site reads its content from Payload, Send to CMS can put each Content Editor page in it as a draft. You publish it in Payload. Ansvisor never publishes on its own. It works with Payload 3 and Payload 2.

## Connect your Payload

In Payload's admin panel, open the user pages should come from, turn on **Enable API Key**, copy the key and save. If you don't see the option, your developer can turn on API keys for the users collection (auth.useAPIKey). The user needs read, create and update access to the collection your pages go to.

In **Settings › Integrations** in Ansvisor, open the **Payload** card with the brand selected. Enter the site's address and the key, and click **Connect**. The address must be public and use https, without a port. Change **Users collection** only if yours isn't called users. The key is kept encrypted and never shown again. Only admins and managers can connect.

## Pick where pages go

Pick the **collection**, then the field for each part of the page. Title and body are required; slug, excerpt, meta title, meta description and structured data are optional. The body can be rich text or text.

Payload doesn't list a collection's fields, so Ansvisor looks for the usual names. If yours isn't there, type it under **Field not listed?** as your config has it, such as meta.title for a field in a group, and click **Add**. Fields inside blocks can't be picked.

Enter the **live address** with {slug} in it, where a published page shows on your site, and click **Save**.

## Why a collection is refused

With **drafts** off, Payload puts every new document live at once, so Ansvisor doesn't send there. Your developer turns them on in the collection's config (versions.drafts) and deploys the site. Then pick the collection again. Ansvisor checks this before every send, so turning drafts off later stops the send too.

A body field that uses Payload's old Slate editor isn't supported. Pick one with the Lexical editor, or a text field.

## Send and publish

In the Send dialog, pick **Payload**. The page goes as a draft. Sending again updates the same one. If it's already published, the change waits as a draft until you publish it in Payload.

A rich text body takes no images: add them in Payload. Its tables go as lists. If your collection has other required fields, fill them in before you publish.

Once you publish, the page shows as **Published** in the Library.

## Change the key or disconnect

**Change key** takes a new key. If Payload refuses the saved one, the card says **Key refused**. **Disconnect** removes the key from Ansvisor. To stop the key working, generate a new one on the user's page in Payload.
