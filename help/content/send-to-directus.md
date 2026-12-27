---
title: Send pages to Directus as draft items
route: /dashboard/settings/integrations
keywords: [directus, headless cms, draft item, collection, static token, send to cms]
synonyms: [publish to directus, connect directus, directus status field, directus blog]
plan: all
updated: 2026-12-27
last_checked: 2026-12-27
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/send-to-cms.mdx]
---
If your site reads its content from Directus, Send to CMS can put each Content Editor page in it as a draft item. You publish it in Directus. Ansvisor never publishes on its own.

## Get a token in Directus

Pages are written by a Directus user, so make one for Ansvisor. Give its policy:

- **App Access**, so Ansvisor can list your collections and their fields.
- **Read**, **create** and **update** on the collection your pages go to. Read must cover every item, not only published ones.

Then open the user under **User Directory**, generate a **Token**, copy it and save the user. The token doesn't work until the user is saved.

## Connect your Directus

In **Settings › Integrations** in Ansvisor, open the **Directus** card with the brand selected. Enter the address of your Directus API and Data Studio and the static token, and click **Connect**.

The address must be public and use https, without a port. Ansvisor checks it before it keeps anything. The token is kept encrypted and never shown again. Only admins and managers can connect.

## Pick where pages go

Pick the **collection**, then the field for each part of the page. Title and body are required; slug, excerpt, meta title, meta description and structured data are optional. The body can be a WYSIWYG field, which gets HTML, or a Markdown or long text field, which gets Markdown. A Block Editor field can't be picked.

Then pick the **status field**, and which of its values mean draft and published.

Enter the **live address** with {slug} in it, where a published page shows on your site, and click **Save**.

## Why a collection is refused

Directus has no drafts of its own: a status field tells your site what to show. Without one, nothing would keep a page from going live, so Ansvisor doesn't send there.

Add a **Dropdown** field called **status** to the collection in Directus, with the choices **draft** and **published**. Make sure your site shows only items whose status is published. Then pick the collection again. Ansvisor checks the field before every send, so removing it later stops the send too.

## Send and publish

In the Send dialog, pick **Directus**. The page goes as a draft item. Sending again updates the same item while it's a draft.

Directus keeps no draft of a published item. If you already published it, the page goes as a new draft item and you move the text over.

Images keep their addresses: Ansvisor doesn't upload them to Directus. Once you set the status to published, the page shows as **Published** in the Library.

## Change the token or disconnect

**Change token** takes a new token. If Directus refuses the saved one, the card says **Token refused**. **Disconnect** removes the token from Ansvisor; remove it from its user in Directus too.
