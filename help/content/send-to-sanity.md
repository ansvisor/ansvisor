---
title: Send pages to Sanity as draft documents
route: /dashboard/settings/integrations
keywords: [sanity, headless cms, draft document, document type, portable text, api token, send to cms]
synonyms: [publish to sanity, connect sanity, sanity studio, sanity blog, sanity dataset]
plan: all
updated: 2026-12-27
last_checked: 2026-12-27
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/send-to-cms.mdx]
---
If your site reads its content from Sanity, Send to CMS can put each Content Editor page in it as a draft document. You publish it in Sanity. Ansvisor never publishes on its own.

## Connect your Sanity

Open your project at **sanity.io/manage**. The **project ID** is at the top. Under **API › Tokens**, click **Add new token** and pick the **Editor** role.

In **Settings › Integrations** in Ansvisor, open the **Sanity** card with the brand selected. Enter the project ID, the dataset (often production) and the token, and click **Connect**. Ansvisor checks them with Sanity before it keeps anything. The token is kept encrypted and never shown again. Only admins and managers can connect.

## Pick where pages go

Pick the **document type**, then the field for each part of the page. Title and body are required; slug, excerpt, meta title, meta description and structured data are optional. The body can be Portable Text or text (Markdown). Fields inside an object, such as seo.title, can't be picked.

Enter the **live address** with {slug} in it, where a published page shows on your site, and click **Save**.

## When a type or field isn't listed

Ansvisor reads types and fields from the documents in your dataset, so an empty type, or a field that's empty in the newest documents, isn't listed.

Pick **Another type…** or **Another field…** and type its name as in your Sanity schema. Check the spelling: Sanity takes a field your schema doesn't have, and shows it in the Studio as an unknown field.

## Send and publish

In the Send dialog, pick **Sanity**. The page goes as a draft document. Sending again updates the same draft and leaves the fields Ansvisor doesn't fill.

If the document is already published, the change waits as a draft until you publish it in Sanity. A Portable Text body takes no images: add them in Sanity. Its tables go as lists.

Once you publish the document, the page shows as **Published** in the Library.

## Change the token or disconnect

**Change token** takes a new token. If Sanity refuses the saved one, the card says **Token refused**: it was deleted, or it expired. **Disconnect** removes the token from Ansvisor; delete it in Sanity too.
