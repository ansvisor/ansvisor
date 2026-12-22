# Ansvisor Public Metrics API — Bruno Collection

Plain-text [Bruno](https://www.usebruno.com/) collection covering every endpoint in the [Public Metrics API](../../../docs/api-reference/metrics.mdx).

## Structure

- `bruno.json` — collection manifest.
- `collection.bru` — collection-level Bearer auth (`Authorization: Bearer {{api_key}}`).
- `environments/ansvisor.bru` — starter environment with `base_url`, `api_key`, and `brand_id`.
- `*.bru` — one request file per `GET /api/v1/*` endpoint.

## Import & use

1. Open Bruno and choose **Open Collection**.
2. Select this directory (`integrations/bruno/ansvisor-public-metrics`).
3. Pick the **ansvisor** environment in the top-right dropdown.
4. Set `api_key` to your Ansvisor API key (prefix `ans_`, created under **Settings → MCP & API Keys** in the dashboard).
   - For self-hosted instances, update `base_url` to your web app's origin.
5. Run **Whoami** to verify authentication.
6. Run **List brands**, copy a brand's `id`, and paste it into `brand_id`.
7. Send any metrics request. Optional filters prefixed with `~` in `params:query` are disabled by default and can be toggled on directly in Bruno.

> Avoid committing real `api_key` or `brand_id` values back to git if you edit `environments/ansvisor.bru` inside a repository clone.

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
