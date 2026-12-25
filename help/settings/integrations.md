---
title: Connect and manage integrations
route: /dashboard/settings/integrations
keywords: [integrations, connect a tool, integration status, coming soon, request an integration, built in integrations]
synonyms: [connections page, which tools are connected, ask for an integration, i want this, vote for an integration, missing integration]
plan: all
updated: 2026-11-30
last_checked: 2026-11-30
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/components/settings/integrations-section.tsx, web/src/components/settings/integrations-soon.tsx, web/src/config/integrations-soon.ts]
---
**Settings › Integrations** shows every integration as a card, for the brand you're on. Hover the **(i)** next to the line at the top for how connections work.

## The cards

Each card shows the integration, its group, a line on what it does, and its state: **Connected** in green, **Not connected**, or amber when it needs you, such as **Reconnect**. **Coming soon** means it isn't open yet; on a self-hosted server the card says **Not configured** until its keys are set. A short line beside it adds a detail, such as how many brands are mapped or where pages go. The word at the end says what clicking does: **Connect**, **Manage**, **Add feed** or **Details**.

The tabs on top filter the cards: **All**, **Connected**, **Built in**, **Data**, **Stores**, **CMS**, **Workflow**, **Alerts & CRM** and **Soon**. The numbers count the cards in each.

## Connect or manage one

Click a card: its panel opens on the side, with everything it always had, such as **Connect**, **Disconnect**, the property for each brand or the fields a CMS fills. Close it with **X** or **Esc**. A link from elsewhere in Ansvisor, such as **Connect** in Chat's Connections, opens the right panel by itself.

Each store, such as **Shopify** (once it’s open to your workspace), **WooCommerce**, **BigCommerce**, **Squarespace**, **OpenCart**, **Magento**, **Trendyol**, **Hepsiburada** or **n11**, opens the product catalog, where it connects. **Google Merchant Center** opens above the catalog.

## Built in

**Built in** lists what works with no setup: **MCP Server**, which opens **MCP & API Keys**, and **Looker Studio**, which opens its guide. On Ansvisor Cloud, **DataForSEO** and **Google Keyword Planner** are there too, included in your plan.

## Coming soon

**Coming soon** lists the integrations in the works. Click **I want this** on the ones you need: it turns into **Requested**, and the most requested ones come first. Click it again to take your request back.

Don't see yours? Write the tool's name in the last card and click **Send request**. You can send up to five a day.

On a self-hosted server, each card links to its plan on GitHub instead, where you can follow it.
