# Ansvisor Shopify app: extensions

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

## Admin extensions

Two more extensions work in the Shopify admin. Both read only what Ansvisor
already holds: no tracking run is added and no model is called.

| Extension                                                                   | Kind                                                    | What it does                                                                                                                                                                                                  |
| --------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extensions/product-readiness` (AI shopping readiness)                      | Admin block (`admin.product-details.block.render`)      | A product's AI shopping readiness out of 100, each missing point with its fix, from `GET /shopify/admin/products/:id/readiness` (`server/src/lib/shopify/readiness.js`), called with Shopify's session token. |
| `extensions/dropped-from-ai-cards` (Product dropped from AI shopping cards) | Flow trigger (`product-dropped-from-ai-shopping-cards`) | Runs once when a product on an AI shopping card in the last 7 days is missing from the latest answer on every shelf it was on. Sent hourly by `server/src/lib/shopify/flow.js`.                               |

The merchant adds the block on a product's page (**⋯ › Blocks** in the
admin) and picks the trigger when creating a workflow in Shopify Flow.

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
repository: it names the app's client id). Two parts of it must match the
server (`https://api.example.com` is its `PUBLIC_SERVER_URL`):

```toml
[access_scopes]
scopes = "read_products"

[webhooks]
api_version = "2026-10"

  [[webhooks.subscriptions]]
  topics = ["app/uninstalled", "products/create", "products/update", "products/delete"]
  uri = "https://api.example.com/shopify/webhooks"

  [[webhooks.subscriptions]]
  compliance_topics = ["customers/data_request", "customers/redact", "shop/redact"]
  uri = "https://api.example.com/shopify/webhooks"
```

Remove `use_legacy_install_flow` from `[access_scopes]` if the file has it: it
doesn't work with the app's webhooks above. Then:

```bash
shopify app deploy
```

Try it on a development store first: turn the embed on, add the FAQ block,
approve a question in Ansvisor, then check a product page with Google's
[Rich Results Test](https://search.google.com/test/rich-results). Add the AI
shopping readiness block on a product's page, and create a Flow workflow with
**Product dropped from AI shopping cards**.

## Tests

`server/src/lib/shopify/theme-extension.test.js` checks the blocks' schema
and that the Product JSON-LD stays valid JSON whichever optional fields a
product has; `server/src/lib/shopify/faq.test.js` checks that only approved
questions reach the store. `server/src/lib/shopify/admin-extensions.test.js`
checks the Flow trigger's handle and fields against what the server sends, and
that the readiness block has words for every check and answer.
