# Public Metrics API examples

Runnable examples of the [Metrics API](https://docs.ansvisor.com/api-reference/metrics). Each one reads `ANSVISOR_API_KEY` (and optionally `ANSVISOR_BASE_URL`), lists your brands, and exports the AI visibility data for one brand.

| Language | Folder | Needs | What it does |
| -------- | ------ | ----- | ------------ |
| Python | [`python/`](python/README.md) | Python 3.9+ | Exports `visibility-trend` and `prompt-performance` to CSV |
| Node.js | [`node/`](node/README.md) | Node.js 20+ | Prints a weekly Markdown summary |
| PHP | [`php/`](php/README.md) | PHP 8.1+ | Exports `visibility-trend` and `prompt-performance` to CSV |
| Go | [`go/`](go/README.md) | Go 1.22+ | Exports `visibility-trend` and `prompt-performance` to CSV |

All four use only their language's standard library, so there is nothing to install. Create the API key under **Settings → MCP & API Keys**.

For the full list of endpoints and parameters, see the [Metrics API reference](../../docs/api-reference/metrics.mdx). Postman and Bruno collections are in [`../postman`](../postman) and [`../bruno/ansvisor-public-metrics`](../bruno/ansvisor-public-metrics).
