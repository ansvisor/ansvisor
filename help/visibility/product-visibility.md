---
title: Visibility’s Products tab
route: /dashboard/shopping
keywords: [product visibility, target countries, ai shelf, shopping, products tab, shelf share, readiness, categories, shopping cards, chatgpt shopping, wrong price, price differs, catalog price, sold out, out of stock, stock, best sellers, top sellers, sales]
synonyms: [best selling products not in AI, products that sell but AI never shows, which of my products AI recommends, AI shopping results, products in AI answers, shopping visibility, product shelf, online store visibility]
plan: growth
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/answer-engine-insights.mdx, docs/guides/mcp-server.mdx]
---
**Product Visibility** is the fourth tab of **Visibility**, named **Products**, for brands that sell online. It shows which of your products AI shopping answers put on their shelf, why some don't make it, and what AI visits sell. Open it from the tabs under Visibility's header, or from **Visibility › Products** in the sidebar. It used to be a page of its own in the sidebar; links to it still open it.

## Who sees it

The tab, and **Products** in the sidebar, show for a brand that sells online: one with **Shopping mode** on in its brand settings, or one whose site type is an online store. Your plan needs to include Product Visibility. Other brands see no fourth tab.

When the brand's site is an online store but Shopping mode is off, the tab says so at the top. Admins and managers can click **Turn on Shopping mode** there: it adds ChatGPT Shopping to the brand's prompts. Others see who can turn it on.

## Its views

A second row of tabs holds its views, as on the Mentions tab:

- **Shelf**: your share of the product slots in AI answers, your products on the shelf, AI revenue and the top AI channel; where AI sends shoppers, resellers cheaper than you, prices that differ from your catalog, sold-out products AI recommends, and each shopping question's latest shelf, with **Why not you?** where you're missing.
- **Categories**: each category of your catalog, its shelf share and its rival.
- **Products**: your catalog's products with their shelves and readiness, or, before a catalog is connected, the products AI showed, with **Add feed**.
- **Readiness**: a checklist of what AI shopping needs from your catalog and feed. Each platform's card says where its products come from, such as Google Merchant Center or OpenAI's product index.
- **Competitors**: your competitors' products in AI answers.

## Colors listed separately

On **Readiness**, **Colors and models listed separately** shows when one product in your catalog lists several colors in one item, such as "Red, Blue, Green". It names one such product and counts them all. Google's product data asks for each color as its own item, so give each color its own item in your feed, under the product's shared item group, with its sizes kept inside it. A color written with a slash, such as "Black/White", is read as one multicolored product, not as a list. The check counts as a warning in your score, and doesn't show when no item lists several colors. Ansvisor doesn't change your feed or store for you.

## Countries in your feed

On **Readiness**, **Countries your products are sold in** reads your feed's target_countries column, which OpenAI requires for every product. It counts:

- **No country**: products that name none.
- **Wrong country code**: anything that isn't a two-letter code in capitals, such as UK or us. The right code shows beside it when only one country can be meant.
- **Currency doesn't match the country**: a price in USD for Germany, for example. This may be fine: check it.

Ansvisor never guesses a country, and your score doesn't change. Products from a store or Google Merchant Center say **Not checked**, since those don't tell us the countries. OpenAI's standard feed upload targets only the US for now; other countries need OpenAI's approval first. A feed is checked each time it's read. For an uploaded file, choose **Update** and upload it again.

## Sold-out products AI recommends

On **Shelf**, once a catalog is connected, **Sold-out products AI recommends** lists the products AI answers still showed after they sold out in your catalog, over the last 7 days. Each row shows the answers, platforms and questions, and up to three products in stock from the same category to link to.

- A product is listed only when all its sizes and colors are sold out. Pre-order, backorder and no stock given keep it off the list.
- Only answers given after it sold out count. A product matched only by a similar name doesn't.
- It leaves the list once it's in stock again.
- Stock last read more than two days ago shows its date.

When AI shows a sold-out product on 3 of the 7 days, Action Center can suggest linking its page to products in stock. Stock older than three days raises no action.

## Best sellers AI never shows

On **Products**, once a catalog is connected, **Best sellers, not in AI** takes your 50 best-selling products of the last 30 days and lists those no AI answer showed on a product card in the same days. The page's filters don't change it.

- Units and revenue come from one source: your store's orders, else Google Analytics, else marketplace orders. They're never added together. Without one, the view says what to connect.
- **Was AI asked?** counts the prompts about the product's category or name. A prompt not answered yet is said apart.
- **Improve** opens the product's page in the Content Editor. **Add prompt** suggests prompts for a product nobody asks AI about.
- Products sold out in every variant aren't listed. Sold products your catalog doesn't have are counted under the list.

## Reading a shelf

Each shelf shows a question's latest products in order, with their photos, prices and shops. Your products are ringed and marked **You**. When a marketplace or reseller sells one, its shop says **not your site**; when shops other than yours sell all of them, the shelf adds **your site isn't here**: shoppers who pick them buy elsewhere. A shelf without yours says **You're not on this shelf**, with **Why not you?** when your catalog has a product the question asks for. When the answer names your brand but shows none of your products, it says **Named in the answer, not on the shelf**: AI knows you, so your product pages are what to work on. A photo that can't load shows a bag and the product's first letter.

## Prices that differ from your catalog

On **Shelf**, once a catalog is connected, **Prices that differ from your catalog** lists your products whose latest price in an AI answer isn't yours, over the last 7 days. Each row shows both prices, the answer, your product page and on how many days it was wrong.

- Only cards that link to your own site count, and never a product matched only by a similar name.
- Prices are compared only in the country's own currency. A product with no target countries is compared in your brand's country.
- A price within 1% of any variant's price or sale price counts as right.
- An answer given before your price last changed is skipped.

When a price differs on 3 of the 7 days, Action Center can suggest checking your product page and feed. AI platforms read prices in their own time, so an answer can stay behind after you fix it.

## Shelves of ideas, and what's counted

Some questions are informational, such as which fabric weave breathes best: AI then shows ideas, cards with no brand, shop or price. Such a shelf says **Ideas, not products** and comes last. When an answer mixes ideas with products, the shelf shows only the products, and ideas don't count as slots. **Create content** opens the Content Editor on that question: a guide on the topic can bring your products into the answer.

Which brand a card is counted for follows your brand's names, other names, domains and competitors. After you change them in Settings, the stored cards are checked again within minutes. On **Competitors**, the counts come from every AI shopping answer tracked in the period, not from your product feed.

## Filters, market and sources

The date range sits at the right of Visibility's tabs: **7d**, **30d**, **90d** or **All**. Under the views, **Platform** and **Region**. All three are shared by every view. The **ChatGPT Shopping market** switch picks the US or Europe, where ChatGPT's products come from different sources. For a brand elsewhere, such as Türkiye, a line says there's no product source to connect yet. The **Data sources** strip shows your product catalog, Google Analytics and Search Console, with **Connect** where one is missing. The question-mark icon at the right of Visibility's tabs, **Why Ansvisor Product Visibility?**, explains what the tab does.

## Loading

The tab opens on the view in its address, the Shelf by default, and loads only that view's figures, all at once. Each other view loads when you open it. A view you opened before shows its figures at once while they're refreshed. A shelf that can't be read says so, with **Try again**, and the rest keeps working.

## Before your first shopping cards

Until AI answers show a shopping card for your brand, as on its first day, each view says what it will show. Under that, while the brand's first run goes on, you see how many answers are in, such as **Your first answers are arriving (16 of 300)**, and about how long is left once that can be told. While a run you started goes on, it says answers are being collected. Otherwise it explains which prompts bring shopping cards.

While the brand has no product catalog, **Add feed** shows there too, and on **Products** and **Categories**: a feed brings your prices, stock and product pages into AI answers. It opens **Settings › Integrations › Product catalog**. Admins and managers can add one; others are told who can.
