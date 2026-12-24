# AI readiness check (GitHub Action)

Check your pages' AI readiness on every pull request, with the same open rules as Ansvisor's [Site Audit](https://docs.ansvisor.com/guides/site-audit). A page can lose what makes AI answers cite it, such as an FAQ block, valid JSON-LD or a direct answer, without anyone noticing. This action catches that before merge.

It scores each page out of 100 and writes a table to the job summary:

| Page             | Score | Failing checks                                    |
| ---------------- | ----- | ------------------------------------------------- |
| out/index.html   | 81.2  | Outbound authority links, Page length             |
| out/pricing.html | 46.0  | FAQ schema, Author byline, Date markup and 4 more |

It fails the job when a page is under `min-score`, or (with `fail-on-drop`) when a page's score drops against the base branch.

- **Runs entirely in your CI.** No secrets, no Ansvisor account, no calls to Ansvisor and no AI models. Built files are read from disk; URLs are fetched from the runner.
- **Needs only `contents: read`.** It posts nothing to the pull request: the job summary is the output.
- **Deterministic.** It runs the open rules in [`packages/audit`](../../packages/audit) (`ansvisor-audit`). The checks that need an AI model, Wikidata or a live crawler are left out of the score; [Ansvisor](https://www.ansvisor.com/) runs those.

## Quick start

Audit your built HTML, with no network. Add `.github/workflows/ai-readiness.yml`:

```yaml
name: AI readiness

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  ai-readiness:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci && npm run build
      - uses: ansvisor/ansvisor/integrations/github-action-audit@main
        with:
          files: out/**/*.html
          min-score: 60
```

Pin `@main` to a release tag or commit SHA so the rules only change when you update it.

### Next.js

Use a static export (`output: 'export'` in `next.config.js`); `next build` then writes HTML to `out/`.

```yaml
- run: npm ci && npx next build
- uses: ansvisor/ansvisor/integrations/github-action-audit@main
  with:
    files: out/**/*.html
    min-score: 60
```

Without a static export, audit a preview deployment by URL instead (below).

### Astro

```yaml
- run: npm ci && npx astro build
- uses: ansvisor/ansvisor/integrations/github-action-audit@main
  with:
    files: dist/**/*.html
    min-score: 60
```

### Docusaurus

```yaml
- run: npm ci && npx docusaurus build
- uses: ansvisor/ansvisor/integrations/github-action-audit@main
  with:
    files: |
      build/index.html
      build/docs/**/*.html
    min-score: 60
```

### A preview deployment (URLs)

List the pages, one per line. A step that gets your preview's address (from your host's action or a deployment status) can feed it in:

```yaml
- uses: ansvisor/ansvisor/integrations/github-action-audit@main
  with:
    urls: |
      ${{ steps.preview.outputs.url }}/
      ${{ steps.preview.outputs.url }}/pricing
      ${{ steps.preview.outputs.url }}/docs/getting-started
    min-score: 60
```

URL mode also reads the site's `/robots.txt` and `/llms.txt`. Only list URLs you trust: the runner fetches them.

## Inputs

| Input          | Default | What it does                                                                                                    |
| -------------- | ------- | --------------------------------------------------------------------------------------------------------------- |
| `files`        |         | Built HTML files, one glob per line, relative to the workspace (`**` matches folders).                          |
| `urls`         |         | Pages to fetch, one `http(s)` URL per line.                                                                     |
| `min-score`    | not set | Fail when a page scores under this (0–100). A page that can't be scored also fails.                             |
| `fail-on-drop` | not set | Fail a pull request when a page's score drops by more than this many points against the base branch's last run. |

Set `files`, `urls` or both. A page that can't be read or fetched always fails the job.

## Outputs

| Output         | What it is                                                                     |
| -------------- | ------------------------------------------------------------------------------ |
| `lowest-score` | The lowest page score of the run, out of 100.                                  |
| `problems`     | How many gate problems were found; `0` when the job passes.                    |
| `results`      | Path to the run's results as JSON (each page's key, score and failing checks). |

## Fail on a drop

```yaml
- uses: ansvisor/ansvisor/integrations/github-action-audit@main
  with:
    files: out/**/*.html
    fail-on-drop: 5
```

The workflow must also run on pushes to your base branch (`push: branches: [main]` in the quick start). Each such run saves its results in the Actions cache; a pull request restores the base branch's latest results and fails when a page drops more than 5 points. The summary gets a **Change** column. Pages are matched by file path, or by a URL's path and query, so a preview deployment's pages match the production ones. Until the base branch has a saved result, nothing is compared and the summary says so.

The cache key is tied to the `files` and `urls` inputs: change them and the base branch needs a new run first.

## What the score covers

Headings and structure, JSON-LD and FAQ schema, lists and tables, direct answers, statistics, quotations and citations, the author byline and dates, Open Graph and Twitter tags, the canonical tag, the viewport and meta description, robots rules for AI crawlers, privacy and terms links and contact details. In file mode, links are checked against a placeholder address (`https://example.invalid/`) and the llms.txt check is left out.

Date checks such as freshness depend on the day the job runs, so an unchanged page's score can move a little over time. Leave some room in `min-score` and `fail-on-drop`.

## How it works

The action is a composite action in this repository. It installs the HTML parser the rules use ([Cheerio](https://cheerio.js.org/), at the version the Ansvisor server is tested with) from npm, runs `packages/audit/cli.js --json` for each page and writes the summary. It needs Node 20.18.1 or newer and bash 4 or newer, as GitHub's hosted runners have; add `actions/setup-node` to be sure.

## Develop

```bash
node --test integrations/github-action-audit/action.test.mjs
```

[`.github/workflows/github-action-audit.yml`](../../.github/workflows/github-action-audit.yml) also runs the action itself against the pages in [`fixtures/site`](fixtures/site), from files and from a local URL.
