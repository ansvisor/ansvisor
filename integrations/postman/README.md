# Ansvisor Public Metrics API — Postman Collection

Importable Postman Collection (v2.1) and environment covering every endpoint in the [Public Metrics API](../../docs/api-reference/metrics.mdx).

## Files

- `ansvisor-public-metrics.postman_collection.json` — all 10 `GET /api/v1/*` endpoints with collection-level Bearer auth (`Authorization: Bearer {{api_key}}`).
- `ansvisor-public-metrics.postman_environment.json` — starter environment with `base_url`, `api_key`, and `brand_id`.

## Import & use

1. Open Postman and click **Import**.
2. Import both `ansvisor-public-metrics.postman_collection.json` and `ansvisor-public-metrics.postman_environment.json`.
3. Select the **Ansvisor Public Metrics** environment in the top-right dropdown.
4. Set `api_key` to your Ansvisor API key (prefix `ans_`, created under **Settings → MCP & API Keys** in the dashboard).
   - For self-hosted instances, update `base_url` to your web app's origin.
5. Run **Whoami** to verify authentication.
6. Run **List brands**, copy a brand's `id`, and paste it into `brand_id`.
7. Send any metrics request. Optional filters (`model`, `region`, `topic_id`, `cursor`, etc.) are included as disabled query parameters so you can toggle them on when needed.

## Included endpoints

- `GET /api/v1/whoami`
- `GET /api/v1/brands`
- `GET /api/v1/visibility-summary`
- `GET /api/v1/visibility-trend`
- `GET /api/v1/competitor-comparison`
- `GET /api/v1/citations`
- `GET /api/v1/ai-traffic`
- `GET /api/v1/prompt-performance`
- `GET /api/v1/shopping-cards`
- `GET /api/v1/answers`
