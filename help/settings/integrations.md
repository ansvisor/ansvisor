---
title: Connect and manage integrations
route: /dashboard/settings/integrations
keywords: [integrations, connect a tool, integration status, coming soon, request an integration, built in integrations]
synonyms: [connections page, tableau, power bi, screaming frog, lovable, search integrations, which tools are connected, ask for an integration, i want this, vote for an integration, missing integration]
plan: all
updated: 2026-12-26
last_checked: 2026-12-26
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/config/integrations-guides.ts, web/src/components/settings/integrations-section.tsx, web/src/components/settings/integrations-soon.tsx, web/src/config/integrations-soon.ts]
---
**Settings › Integrations** shows every integration as a card, for the brand you're on. Hover the **(i)** next to the line at the top for how connections work.

## The cards

Each card shows the integration, its group, a line on what it does, and its state: **Connected** in green, **Not connected**, or amber when it needs you, such as **Reconnect**. **Coming soon** means it isn't open yet; on a self-hosted server the card says **Not configured** until its keys are set. A short line beside it adds a detail, such as how many brands are mapped or where pages go. The word at the end says what clicking does: **Connect**, **Manage**, **Add feed** or **Details**.

The tabs on top filter the cards: **All**, **Connected**, **Built in**, **Data**, **Stores**, **CMS**, **Workflow**, **Reporting**, **Alerts & CRM**, **Security**, **AI builders** and **Soon**. **Search integrations** looks through every card, by name or by what it does.

## Connect or manage one

Click a card: its panel opens on the side, with everything it always had, such as **Connect**, **Disconnect**, the property for each brand or the fields a CMS fills. Close it with **X** or **Esc**. A link from elsewhere in Ansvisor, such as **Connect** in Chat's Connections, opens the right panel by itself.

Each store, such as **Shopify** (once it’s open to your workspace), **WooCommerce**, **BigCommerce**, **Squarespace**, **OpenCart**, **Magento**, **Trendyol**, **Hepsiburada** or **n11**, opens the product catalog, where it connects. **Google Merchant Center** opens above the catalog.

## Built in

**Built in** lists what works with no setup: **MCP Server**, which opens **MCP & API Keys**. On Ansvisor Cloud, **DataForSEO** and **Google Keyword Planner** are there too, included in your plan.

## More tools

**More tools** lists what is set up somewhere else. **Open the guide** goes to our docs: **Looker Studio**, **Tableau**, **Power BI**, **Grafana**, **GitHub Actions**, **Screaming Frog**, and the free prompts for **Lovable**, **Bolt**, **v0**, **Replit** and **Base44**. **Set up** goes to the page in Ansvisor: **Cloudflare**, **Vercel**, **Fastly**, **Netlify**, **Akamai** and **AWS CloudFront** to AI Traffic's bots, **Okta**, **Microsoft Entra ID** and **Google Workspace** to your team, **Splunk**, **Datadog** and **Elastic** to the activity log. The last two groups come with Enterprise.

## Coming soon

**Coming soon** lists the integrations in the works. Click **I want this** on the ones you need: it turns into **Requested**, and the most requested ones come first. Click it again to take your request back.

Don't see yours? Write the tool's name in the last card and click **Send request**. You can send up to five a day.

On a self-hosted server, each card links to its plan on GitHub instead, where you can follow it.
