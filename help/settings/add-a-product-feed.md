---
title: Add your product feed
route: /dashboard/settings/integrations
keywords: [product feed, product catalog, feed URL, catalog import]
synonyms: [import products, add catalog, catalog still loading, feed reading]
plan: all
updated: 2026-12-28
last_checked: 2026-12-25
owner: Cihan
app_version: 0.5.0
approved: false
sources: [server/src/routes/catalog.js, web/src/components/settings/catalog-sources-card.tsx]
---

Add your product feed's address so a brand's catalog has your products, prices, stock and categories. The feed is read every day after that, so they stay current.

## Add the feed

An admin or a manager with access to the brand can add one. Select the brand, open **Settings › Integrations** and choose **Product catalog**. Paste the feed's address and choose **Add feed**. Google product feeds (XML), Meta catalog files, OpenAI product feeds (CSV or TSV) and store CSV exports work.

If the feed has a target_countries column, **Visibility › Products › Readiness** checks the countries it names.

## How prices are read

A price is a number and its currency, such as 15.00 USD. Both ways of writing a number work: 1,249.90 and 1.249,90 are the same amount. A single mark with three digits after it counts as thousands, so 1.500 EUR is one thousand five hundred euros.

Kuwaiti, Bahraini, Jordanian, Libyan and Tunisian dinars and Omani rials have three decimals. In these currencies a dot with three digits after it is a decimal: 4.750 KWD is 4.75 dinars. With a comma they stay thousands: 4,750 KWD is four thousand seven hundred and fifty. A price that starts with a zero, such as 0.125, is a decimal in every currency. The catalog keeps two decimals.

## While it's read

The feed is read in the background. Its row says **Reading** and how long ago it started. Most feeds take under a minute; a large catalog can take up to 5 minutes. You can leave the page and keep working.

## When it's done

A message at the top right of whatever page you're on says **Product catalog import finished**, with how many products and categories were read. Choose **Write suggestions** for prompt ideas: catalog suggestions come with the next list. Choose **Open catalog** to see the feed. If the feed couldn't be read, the message says why.
