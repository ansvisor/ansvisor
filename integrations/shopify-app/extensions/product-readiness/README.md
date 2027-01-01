# AI shopping readiness (admin block)

An admin UI extension on a product's page in the Shopify admin
(`admin.product-details.block.render`, #3812). It shows the product's AI
shopping readiness, out of 100, and each missing point with what it costs and
its fix, two at a time. Keep it that short: Shopify puts what is past 300px
behind **Show more**, and warns that the block is too tall well before the full
list would fit.

It reads `GET /shopify/admin/products/:id/readiness` on the Ansvisor API
(`server/src/routes/shopify-admin.js`). The address is relative, so it goes to
the app's URL, and Shopify adds its session token, which names the store. The
score comes from data Ansvisor already holds (`server/src/lib/shopify/readiness.js`):
the catalog's feed fields (the same checks and points as Product Visibility's
Products table), the product page's structured data from its latest Site Audit,
and the product's AI shopping cards of the last 30 days. Nothing is fetched or
tracked for it.

Words are in `locales/en.default.json`; `server/src/lib/shopify/admin-extensions.test.js`
checks there are words for every check and answer the server gives. Deploy it
with the app (`shopify app deploy`, see the app's README).
