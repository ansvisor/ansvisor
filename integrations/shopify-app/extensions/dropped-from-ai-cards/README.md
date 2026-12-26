# Product dropped from AI shopping cards (Shopify Flow trigger)

A Shopify Flow trigger (#3812). The Ansvisor API sends it hourly
(`server/src/lib/shopify/flow.js`) with `flowTriggerReceive`, once per drop:
when a product that was on an AI shopping card in the last 7 days is missing
from the latest answer with cards on every shelf (question and AI platform) it
was on. It reads the AI shopping cards Ansvisor already keeps; no tracking run
is added.

The payload carries the product (`product_id`, a product reference) and the
fields listed in `shopify.extension.toml`. The handle and fields must match
what `flow.js` sends: `server/src/lib/shopify/admin-extensions.test.js` checks
it. Deploy it with the app (`shopify app deploy`).
