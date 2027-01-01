---
title: Connect and manage integrations
route: /dashboard/settings/integrations
keywords: [integrations, connect a tool, integration status, coming soon, request an integration, built in integrations, microsoft teams, discord, n8n, chrome extension, vs code, cli, shopify]
synonyms: [connections page, tableau, power bi, screaming frog, lovable, search integrations, which tools are connected, ask for an integration, i want this, vote for an integration, missing integration]
plan: all
updated: 2026-12-28
last_checked: 2026-12-28
owner: Cihan
app_version: 0.3.0
approved: false
sources: [web/src/components/layout/foot-nav-link.tsx, web/src/config/integrations-guides.ts, web/src/components/settings/integrations-section.tsx, web/src/components/settings/integrations-soon.tsx, web/src/config/integrations-soon.ts]
---
**Settings › Integrations** shows every integration as a card, for the brand you're on. Open it with **Integrations** at the foot of the left menu, right above **MCP**, on a phone too. Hover the **(i)** next to the line at the top for how connections work.

## The cards

Each card shows the integration, its group, a line on what it does, and its state: **Connected** in green, **Not connected**, or amber when it needs you, such as **Reconnect**. **Coming soon** means it isn't open yet; on a self-hosted server the card says **Not configured** until its keys are set. A short line beside it adds a detail, such as how many brands are mapped or where pages go. The word at the end says what clicking does: **Connect**, **Manage**, **Add feed** or **Details**.

The tabs on top filter the cards: **All**, **Connected**, **Built in**, **Data**, **Stores**, **CMS**, **Workflow**, **Reporting**, **Alerts & CRM**, **Security**, **AI builders** and **Soon**. **Search integrations** looks through every card, by name or by what it does.

## Connect or manage one

Click a card: its panel opens on the side, with everything it always had, such as **Connect**, **Disconnect**, the property for each brand or the fields a CMS fills. Close it with **X** or **Esc**. A link from elsewhere in Ansvisor, such as **Connect** in Chat's Connections, opens the right panel by itself.

After you sign in to Google, Slack or HubSpot, the same panel stays open for what comes next, such as picking the property for each brand.

Each store, such as **Shopify** (once it’s open to your workspace), **WooCommerce**, **BigCommerce**, **Squarespace**, **OpenCart**, **PrestaShop**, **Magento**, **Shopware**, **commercetools**, **Trendyol**, **Hepsiburada** or **n11**, opens the product catalog, where it connects. **Google Merchant Center** opens above the catalog.

## Built in

**Built in** lists what works with no setup: **MCP Server**, which opens **MCP & API Keys**. On Ansvisor Cloud, **DataForSEO** and **Google Keyword Planner** are there too, included in your plan.

## More tools

**More tools** lists what is set up somewhere else. **Open the guide** goes to our docs: **Looker Studio**, **Tableau**, **Power BI**, **Grafana**, **GitHub Actions** and **Screaming Frog**. **Set up** goes to the page in Ansvisor: **Cloudflare**, **Vercel**, **Fastly**, **Netlify**, **Akamai**, **AWS CloudFront** and **Google Cloud CDN** to AI Traffic's bots, **Okta**, **Microsoft Entra ID** and **Google Workspace** to your team, **Splunk**, **Datadog** and **Elastic** to the activity log. The bot logs come with Growth and above, the last two groups with Enterprise.

## Tools you run yourself

Also under **More tools**, each with **Open the guide**:

- **Microsoft Teams** and **Discord**: Daily Pulse and tracking updates in a channel, through a small relay you host.
- **n8n**: your AI visibility data in your workflows.
- **Google Sheets functions**: AI visibility numbers in any cell.
- **Ansvisor CLI**: the same numbers in a terminal or CI.
- **Chrome extension** and **VS Code**: a page's AI readiness score as you browse or write. You install these two from our GitHub repository; they aren't in the Chrome or VS Code store yet.

**Shopify** opens the brand's **Tracking** tab, at **Conversions from AI visits**. Tick **Track conversions from AI visits** to get the pixel that counts orders from AI visits.

## Connect an AI builder

Click **Lovable**, **Bolt**, **v0**, **Replit** or **Base44** under **More tools**. The panel shows where to paste Ansvisor's address in that tool, what to choose and what to ask it next, such as fixing what your last Site Audit found.

Connecting needs a paid Ansvisor plan. In the tool itself, Lovable allows it on every plan, Bolt from **Pro** and Base44 from **Builder**. v0 and Replit don't say which plans can.

Without connecting, copy the free prompt at the bottom of the panel: it makes the site ready for AI search. To disconnect a tool, open **Settings › MCP & API Keys**.

## Coming soon

**Coming soon** lists the integrations in the works. Click **I want this** on the ones you need: it turns into **Requested**, and the most requested ones come first. Click it again to take your request back.

Don't see yours? Write the tool's name in the last card and click **Send request**. You can send up to five a day.

On a self-hosted server, each card links to its plan on GitHub instead, where you can follow it.
