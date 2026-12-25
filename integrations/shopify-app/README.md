# Ansvisor Shopify app: theme extension

The Ansvisor Shopify app reads a store's products (`read_products` only; see
`server/src/lib/shopify/` and `server/src/connectors/shopify/`). This folder
holds its **theme app extension**, which adds AI-readable product data to
the store's product pages without changing a single product:

| Block                                                | Kind      | What it adds                                                                                                                                                                                |
| ---------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `blocks/product-data.liquid` (Ansvisor product data) | App embed | schema.org `Product` JSON-LD in the page's head: name, image, description, brand, SKU, GTIN, price, availability, and the rating when the store keeps Shopify's standard review metafields. |
| `blocks/product-faq.liquid` (Ansvisor product FAQ)   | App block | The product's FAQ approved in Ansvisor, shown on the page, with its `FAQPage` JSON-LD.                                                                                                      |

The merchant turns the embed on in **Online Store › Themes › Customize ›
App embeds** and adds the FAQ block to the product template (**Add block ›
Apps**). Turning the embed off, or removing the block, removes what it adds.

## Where the FAQ comes from

In Ansvisor (**Settings › Integrations › Shopify › Product FAQ**), Ansvisor
drafts questions and answers from each product's catalog facts and a person
edits and approves them. The approved ones are written as an **app-owned
metafield** on the app's own installation (namespace `ansvisor`, key
`faq_<product id>`, type `json`), which needs no access scope:
`server/src/lib/shopify/faq.js`. The block reads it with
`app.metafields.ansvisor[...]`. Removing the app deletes these metafields.

## Deploy

The extension ships with the app from the company's Shopify Partner account.
With [Shopify CLI](https://shopify.dev/docs/api/shopify-cli), from this
folder:

```bash
shopify app config link
```

Pick the Ansvisor app; this writes `shopify.app.toml` (keep it out of the
repository: it names the app's client id). Then:

```bash
shopify app deploy
```

Try it on a development store first: turn the embed on, add the FAQ block,
approve a question in Ansvisor, then check a product page with Google's
[Rich Results Test](https://search.google.com/test/rich-results).

## Tests

`server/src/lib/shopify/theme-extension.test.js` checks the blocks' schema
and that the Product JSON-LD stays valid JSON whichever optional fields a
product has; `server/src/lib/shopify/faq.test.js` checks that only approved
questions reach the store.
