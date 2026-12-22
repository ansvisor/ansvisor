# ansvisor CLI

A small command-line tool for the read-only [Ansvisor](https://ansvisor.com) Public Metrics API. Check a brand's AI visibility from the terminal, a cron job or CI.

It needs Node.js 20.15 or newer and has no dependencies.

## Install

The package is not on npm yet. Run it from this directory:

```sh
node bin/ansvisor.js --help
# or put `ansvisor` on your PATH
npm link
```

## Log in

Create an API key (it starts with `ans_`) under **Settings → MCP & API Keys**, then:

```sh
ansvisor login                                   # Ansvisor Cloud, https://app.ansvisor.com
ansvisor login --base-url http://localhost:3000  # a self-hosted install
```

`login` asks for the key with a hidden prompt, or reads it from stdin (`ansvisor login < key.txt`). It checks the key with `/api/v1/whoami` (skip that with `--skip-verify`) and saves the key and base URL in `config.json` in your config folder: `$XDG_CONFIG_HOME/ansvisor` or `~/.config/ansvisor`, and `%APPDATA%\ansvisor` on Windows. The file is readable by you only (`0600`). The CLI never prints the key.

`ansvisor logout` deletes the file.

In CI, skip `login` and set `ANSVISOR_API_KEY` (and `ANSVISOR_BASE_URL` for a self-hosted install) as secrets instead.

## Commands

| Command | API endpoint | Shows |
| --- | --- | --- |
| `ansvisor whoami` | `/api/v1/whoami` | Who the key acts as |
| `ansvisor brands` | `/api/v1/brands` | Brand ids and names |
| `ansvisor visibility --brand <id>` | `/api/v1/visibility-summary` | AI Visibility Score, answers, mentions, citations, top competitors |
| `ansvisor competitors --brand <id>` | `/api/v1/competitor-comparison` | The brand against each competitor, share of voice |
| `ansvisor citations --brand <id>` | `/api/v1/citations` | The domains AI answers cite |
| `ansvisor answers --brand <id>` | `/api/v1/answers` | Every stored AI answer in full |

Options:

- `--from YYYY-MM-DD` and `--to YYYY-MM-DD` set the window (UTC, `--to` included). `answers` also takes an ISO timestamp.
- `visibility`, `competitors` and `citations` take `--model <slugs>` and `--region <code>`; `competitors` and `citations` take `--topic <id>`; `competitors` takes `--type <type>`; `citations` takes `--source all|owned|competitor|external` and `--limit 1-200`.
- `answers` takes `--platform <slug>`, `--prompt <id>`, `--limit 1-500` (page size), `--cursor <c>` and `--pages <n>`.
- `--json` prints the API's JSON instead of a table, on every command.
- `--base-url <url>` overrides the saved base URL for one command.
- `ANSVISOR_BRAND_ID` sets the default `--brand`.

`ansvisor <command> --help` shows a command's options.

### Export every answer

```sh
ansvisor answers --brand <id> --from 2026-12-01 --format jsonl > answers.jsonl
```

`--format jsonl` writes one answer per line and follows `next_cursor` until the last page. Add `--pages <n>` to stop early; the CLI then prints the cursor to continue from on stderr. When the API answers `429`, the CLI waits for `Retry-After` and tries again.

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success |
| `1` | The API answered with an error, or the server could not be reached |
| `2` | A wrong command or option, or no API key |

Errors go to stderr, so `--json` output on stdout stays valid JSON.

```sh
# Fail a CI job when the score drops under 30
score=$(ansvisor visibility --brand "$BRAND" --json | jq '.totals.aiVisibilityScore // 0')
test "$(echo "$score >= 30" | bc)" -eq 1
```

## Development

```sh
npm test
```

The tests mock `fetch` and make no network calls. See the [Metrics API reference](../../docs/api-reference/metrics.mdx) for every field.
