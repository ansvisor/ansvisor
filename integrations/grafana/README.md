# Ansvisor Grafana dashboard

An importable Grafana dashboard for AI visibility and share of voice, read from the [Public Metrics API](../../docs/api-reference/metrics.mdx). It needs no plugin code: the [Infinity data source](https://grafana.com/grafana/plugins/yesoreyeram-infinity-datasource/) (`yesoreyeram-infinity-datasource`, v2 or later) reads the API's JSON.

This is a business dashboard. For server health (Prometheus `/metrics`) see [`docs/self-host/grafana-dashboard.json`](../../docs/self-host/grafana-dashboard.json) instead.

## Panels

| Panel                                    | Endpoint                                   | Fields                                                                      |
| ---------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------- |
| AI Visibility Score, Mentions, Citations | `/api/v1/visibility-summary`               | `totals.aiVisibilityScore`, `totals.totalMentions`, `totals.totalCitations` |
| Share of voice                           | `/api/v1/competitor-comparison`            | `share_of_voice.overall_sov_pct`                                            |
| AI Visibility Score over time            | `/api/v1/visibility-trend?granularity=day` | `buckets[].date`, `buckets[].ai_visibility_score`                           |
| Mentions and citations over time         | `/api/v1/visibility-trend?granularity=day` | `buckets[].total_mentions`, `buckets[].total_citations`                     |
| Share of voice vs competitors            | `/api/v1/competitor-comparison`            | `brand.total_mentions` and `competitors[].total_mentions`, by name          |
| Mentions by platform                     | `/api/v1/competitor-comparison`            | `share_of_voice.by_platform[]`: brand and competitor mentions, `sov_pct`    |
| Top cited domains                        | `/api/v1/citations?limit=25`               | `top_domains[]`: domain, category, citations, answers citing, usage %       |
| AI traffic by platform                   | `/api/v1/ai-traffic`                       | `platform_breakdown[]`: platform, visits                                    |

Every panel sends `brand_id` and the dashboard's time range as `date_from` / `date_to` (`YYYY-MM-DD`). The dashboard runs in UTC, like the API.

## Setup

1. **Install Infinity.** In Grafana: **Administration → Plugins → Infinity → Install**. With Docker:

   ```bash
   docker run -d -p 3001:3000 -e GF_INSTALL_PLUGINS=yesoreyeram-infinity-datasource grafana/grafana
   ```

2. **Create an API key** in Ansvisor under **Settings → MCP & API Keys** and copy the `ans_…` key (it is shown once).
3. **Add the data source.** **Connections → Data sources → Add → Infinity**, then:
   - **Authentication**: _Bearer Token_, and paste the key. Grafana stores it encrypted and sends `Authorization: Bearer <key>` itself. (A custom header `Authorization` = `Bearer ans_…` works the same way; it is also a secure field.)
   - **Allowed hosts**: your Ansvisor URL, for example `https://app.ansvisor.com`. Infinity sends the key only to these hosts.
   - **Save & test**.
4. **Import the dashboard.** **Dashboards → New → Import**, upload `ansvisor-dashboard.json` and pick the Infinity data source.
5. Pick a **Brand** at the top. The list comes from `/api/v1/brands`; you can also type a brand id.

The key lives only in the data source. The dashboard JSON holds no key, header or brand data, so it is safe to share.

## Variables

- `base_url`: your Ansvisor web app, without a trailing slash. Default `https://app.ansvisor.com`. Self-hosted: your web app's URL. If Grafana runs in Docker on the same machine as a local Ansvisor, use `http://host.docker.internal:3000`, and add that host to **Allowed hosts**.
- `brand_id`: the brand every panel reads.

## Notes

- One refresh makes 10 API calls. Each key may make 120 requests a minute, and the data changes once a day, so keep auto-refresh off or at 1 hour.
- `AI Visibility Score over time` uses daily buckets: the API fills `ai_visibility_score` only for `day` granularity.
- `AI traffic by platform` stays empty until the tracking snippet is installed on the brand's site.

## Test

```bash
node --test integrations/grafana
```

Checks that every panel calls a path in [`openapi.yaml`](../../docs/api-reference/openapi.yaml) with parameters that path declares, sends the brand and time range, and that the JSON holds no key or auth header.
