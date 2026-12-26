# @ansvisor/audit

Check a saved HTML page before deploying it, or check a live page from your own machine. Node.js 20.18.1 or newer is required by Cheerio.

## CLI

After publication, use npx or install with `npm install @ansvisor/audit` and run `npx ansvisor-audit`.

```sh
npx @ansvisor/audit ./public/index.html --json
npx @ansvisor/audit https://example.com/ --min-score 70
```

A file stays offline. Relative links and protocol checks use `https://example.invalid/` for files. Supply the real URL through the API for accurate host-specific results. URL mode fetches the page and tries the final origin’s `/robots.txt` and `/llms.txt`. In URL mode, missing or unavailable site files are treated as absent. In file mode, the llms.txt check is excluded from the score. When calling `auditHtml`, omit `llmsTxt` if unknown or pass `null` for a known missing file. Use trusted URLs, especially in CI. No browser or page scripts run.

The default output is a table. Exit code 0 means success, 1 means the unrounded total out of 100 is below the requested minimum or unavailable, and 2 means invalid arguments or a read error. A failed score gate still prints the report. Errors go to stderr.

## JavaScript

```js
import { auditHtml } from '@ansvisor/audit';

const report = await auditHtml({
  url: 'https://example.com/guide',
  html: '<main><h1>Brewing coffee</h1></main>',
  robotsTxt: 'User-agent: *\nAllow: /',
  llmsTxt: '# Coffee guides',
});
console.log(report.totalScore);
```

The API never fetches a URL. Only `url` and `html` are required. Pass `rawHtml`, the page as served before JavaScript runs, to compare it with `html` as the rendered page; without it, the no-JavaScript check is `na`. The returned object is also the entire stdout of `--json`:

- `url` and `rubricVersion` identify the page and scoring rules.
- `totalScore` is a fraction from 0 to 1, or null when nothing is scored. Each entry in `categoryScores` has `score`, `evaluated` and `total`.
- `signals` follows rubric order. Each result has a stable `key`, display `label`, `status` (pass, warn, fail or na), fractional or null `score` and check-specific `evidence`. Use keys for automation. Date-sensitive checks depend on the day of evaluation.

The server’s local structure, content, authority, trust and E-E-A-T rules run on the supplied markup. Canonical tag presence and robots directives are evaluated without visiting link targets or impersonating bots. Live crawler comparisons, model assessments and Wikidata lookups are unavailable and marked `na`. The scorer excludes unavailable checks. Use [Ansvisor](https://www.ansvisor.com/) for model-judged checks and ongoing AI visibility tracking.

## From a checkout

Run `npm ci` in `server/`, then run `npm test` and `npm pack --dry-run` here. The prepack script bundles the shared rules and attribution notices. Run `npm run build` then `node dist/cli.js ./example.html` to try a local file before publishing.
