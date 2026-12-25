---
title: Check a product feed without an account
route: /dashboard/shopping
keywords: [free feed checker, product feed check, OpenAI product feed, ChatGPT shopping feed, public tool, no account, target countries]
synonyms: [is my feed ready for ChatGPT, feed validator, test my product feed, check feed before sending to OpenAI, free product feed tool]
plan: all
updated: 2026-12-26
last_checked: 2026-12-26
owner: Cihan
app_version: 0.5.0
approved: false
sources: [help/visibility/product-visibility.md, help/settings/add-a-product-feed.md]
---
The free feed checker is a public page on Ansvisor Cloud, so anyone can use it without an account. Drop in a product feed file, or choose **Try an example**, and it shows what the feed lacks of what OpenAI's product feed schema asks of every product. Below the tool, **How it works** and **Questions and answers** explain it, and **More free tools** opens the others.

## What happens to your file

It stays on your computer. The check runs in the browser: the page sends nothing of the file to Ansvisor or anyone else, saves nothing and runs no visitor analytics. A large file shows how many products are read so far, and **Stop** ends the check.

## Files it reads

CSV, TSV, Google's product feed (XML) and JSONL, in UTF-8. It can't read Excel files: save the sheet as CSV (UTF-8) first. Unpack a compressed file before dropping it in. XML is checked too, but OpenAI's schema doesn't name it, so the result asks you to save the feed in another format for OpenAI.

## What it checks

- The required fields: ID, name, description, address, brand, seller, image, stock, price and the countries the product is sold in.
- Country codes, and prices in a currency the country doesn't use.
- Prices without a currency or in another form, and stock words OpenAI doesn't use.
- IDs used more than once, and addresses that aren't whole links.
- Column names. Google's names are read all the same, and shown with the name OpenAI uses.

The countries follow the same rules as **Readiness** in Product Visibility.

## Reading the result

Problems of the whole file come first, then those of some products, then what to check but may be fine, such as a currency. Each shows a few products with their row, what the file says, and the right way to write it when that can be told. **Download** gives the list as a CSV file. Nothing is filled in or guessed for you, and your file isn't changed.

The page says when it was last compared with OpenAI's schema. It isn't an OpenAI page, and a feed with nothing to fix isn't a promise that ChatGPT shows its products.

## Have it checked every day

The checker reads a file once. To have your feed read and checked every day, connect it in **Settings › Integrations** under **Product catalog**.
