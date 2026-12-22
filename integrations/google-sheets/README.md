# Ansvisor for Google Sheets

Custom functions that pull live AI visibility numbers into any cell of a Google Sheet, from the read-only [Public Metrics API](https://github.com/ansvisor/ansvisor/blob/main/docs/api-reference/metrics.mdx):

```
=ANSVISOR_VISIBILITY("Acme", "30d")
```

It's an Apps Script project bound to your spreadsheet. It calls Ansvisor with **your own API key**, which is kept in the script's user properties and never written into a cell.

## Install

1. Open a Google Sheet → **Extensions → Apps Script**.
2. Create two script files, `Code.gs` and `Helpers.gs`, and paste [`Code.js`](Code.js) and [`Helpers.js`](Helpers.js) into them.
3. In **Project Settings**, tick _Show "appsscript.json" manifest file in editor_, then replace `appsscript.json` with [this one](appsscript.json).
4. Save, reload the spreadsheet. An **Ansvisor** menu appears.

With [clasp](https://github.com/google/clasp) instead: `npx clasp create --type sheets --rootDir .` in this folder, then `npx clasp push` (`.claspignore` leaves the tests out).

## Set your API key

1. In Ansvisor, open **Settings → MCP & API Keys**, create a key and copy it (it starts with `ans_` and is shown once).
2. In the sheet: **Ansvisor → Set API key**, paste it, **OK**. Google asks you once to authorize the script.
3. **Ansvisor → Test connection** says which organization the key reads.

**Ansvisor → Remove API key** deletes it from the script. Revoking the key in Ansvisor stops the functions at once.

Custom functions read the key of the spreadsheet's **owner** (an Apps Script rule), so the owner sets it. Anyone who can edit the sheet sees the numbers, never the key.

## Functions

`brand` is the brand's name (as in Ansvisor) or its id. `period` is one of:

- `"7d"`, `"30d"`, `"90d"` … the last N days (UTC), today included. Empty means `"30d"`.
- `"2026-11-01:2026-11-30"`: those days, both included.
- `"all"`: every answer kept.

| Function                                                 | Returns                                                                        | Endpoint                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------- |
| `ANSVISOR_BRANDS()`                                      | Table: brand, brand id, region, demo                                           | `/api/v1/brands`                |
| `ANSVISOR_VISIBILITY(brand, period)`                     | AI Visibility Score, 0–100 (the dashboard's Visibility); empty with no answers | `/api/v1/visibility-summary`    |
| `ANSVISOR_MENTIONS(brand, period)`                       | Mentions of the brand in AI answers                                            | `/api/v1/visibility-summary`    |
| `ANSVISOR_CITATIONS(brand, period)`                      | Citations of the brand's own site                                              | `/api/v1/visibility-summary`    |
| `ANSVISOR_SHARE_OF_VOICE(brand, period, [platform])`     | Share of voice vs. competitors, 0–100; one platform with e.g. `"chatgpt"`      | `/api/v1/competitor-comparison` |
| `ANSVISOR_PROMPTS(brand, period, [sort_by], [limit])`    | Table: prompt, topic, avg visibility, mentions, citations, answers             | `/api/v1/prompt-performance`    |
| `ANSVISOR_TOP_DOMAINS(brand, period, [source], [limit])` | Table: domain, source type, citations, answers citing, usage %                 | `/api/v1/citations`             |

Optional arguments:

- `sort_by`: `visibility` (default), `mentions`, `citations`, `appearances`. `limit`: 1–100, default 10.
- `source`: `all` (default), `owned`, `competitor`, `external`. `limit`: 1–200, default 10.

### Examples

```
=ANSVISOR_BRANDS()
=ANSVISOR_VISIBILITY("Acme", "7d")
=ANSVISOR_VISIBILITY("Acme", "2026-11-01:2026-11-30")
=ANSVISOR_MENTIONS("Acme", "30d")
=ANSVISOR_CITATIONS("Acme", "all")
=ANSVISOR_SHARE_OF_VOICE("Acme", "30d")
=ANSVISOR_SHARE_OF_VOICE("Acme", "30d", "perplexity")
=ANSVISOR_PROMPTS("Acme", "30d", "mentions", 20)
=ANSVISOR_TOP_DOMAINS("Acme", "30d", "external", 15)
```

In locales that use `;` as the argument separator, write `=ANSVISOR_VISIBILITY("Acme"; "30d")`.

A week-over-week change is two cells: `=ANSVISOR_VISIBILITY("Acme"; "2026-12-14:2026-12-20") - ANSVISOR_VISIBILITY("Acme"; "2026-12-07:2026-12-13")`.

## Caching and limits

- Every response is cached for **one hour**, keyed by the request and your key: a function with the same arguments calls Ansvisor at most once an hour, however often the sheet recalculates.
- Google Sheets also keeps a function's last result until its arguments change or the sheet is reopened.
- The API allows 120 requests a minute per key; a large sheet opened for the first time may briefly see "Too many requests". Wait a minute and reopen it.

## Errors

The cell shows `#ERROR!` with a message on hover:

- **No Ansvisor API key**: set it in **Ansvisor → Set API key**.
- **Ansvisor rejected the API key**: the key is wrong or was revoked; set a new one.
- **Brand … not found**: the name or id isn't a brand this key can read. `=ANSVISOR_BRANDS()` lists them.
- **Unknown period**: use `"7d"`, `"30d"`, `"all"` or `"2026-11-01:2026-11-30"`.

## Self-hosting

Change `BASE_URL` in `Code.js` **and** the `urlFetchWhitelist` entry in `appsscript.json` to your web app's origin.

## Development

The pure helpers (period parsing, URL building, response → cell mapping, error messages) are in `Helpers.js`, with no Apps Script services, so they run under Node:

```bash
cd integrations/google-sheets && npm test
```
