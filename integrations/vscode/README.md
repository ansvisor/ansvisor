# Ansvisor AI Readiness for VS Code

Check the HTML or Markdown page you are writing for AI search readiness, right
in the editor. The extension runs Site Audit's offline checks (the
[`@ansvisor/audit`](../../packages/audit) package) on the open file. It lists
what to fix in the **Problems** panel and shows the score in the status bar.

Everything runs on your computer. The extension makes no network request,
calls no model and sends no telemetry.

## What it does

- **When it runs:** each time you save a `.html`, `.htm`, `.md`, `.markdown`
  or `.mdx` file, and when you run **Ansvisor: Check AI readiness** from the
  Command Palette or click the score in the status bar.
- **Markdown:** the file is rendered to HTML with
  [marked](https://marked.js.org/) (GitHub-flavoured Markdown) before the
  checks run. Front matter `title` becomes the page title and, when the body
  has no `# H1` of its own, its H1. Front matter `description` becomes the meta
  description. In `.mdx` files, `import` and `export` lines are left out.
- **Problems panel:** one entry for each check that doesn't pass, with the
  check's name and its one-line fix. Failed checks are warnings. Partly met
  checks are information. Each entry sits on the line of the element it is
  about when the finding names one: the `<title>`, the H1, an image without
  `alt`, the JSON-LD block, or a heading named in the finding. Otherwise it
  sits on line 1. The code is the check's stable key, such as `h1-quality`.
- **Status bar:** `AI readiness: 72/100` for the open file. It is the same
  score `npx @ansvisor/audit <file>` gives.

Checks that need the live site or a model are left out, as in the offline
package: live crawler comparisons, model-judged checks and the Wikidata
lookup. Three checks are about the whole site rather than the file:
`ai-bot-access` (robots.txt), `llms-txt-presence` and `https`. They are not
listed in the Problems panel, but they count in the score as they do in the
CLI.

## Settings

| Setting                | Default | What it does                                                                                                                                                        |
| ---------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ansvisor.checkOnSave` | `true`  | Check HTML and Markdown files each time you save them. Turn it off to check only with the command.                                                                  |
| `ansvisor.siteUrl`     | empty   | Your site's address, such as `https://example.com/`. Files are checked as pages under it, so links to it count as internal. Empty means `https://example.invalid/`. |

## Install

The extension is not on the Marketplace. Build a `.vsix` from a checkout of
this repository. You need Node.js 20.18.1 or newer.

```sh
cd server && npm ci && cd ..
cd integrations/vscode && npm ci
npm run package
```

`npm run package` bundles everything into `dist/extension.js` and runs
[`@vscode/vsce`](https://github.com/microsoft/vscode-vsce) through `npx`. This
writes `ansvisor-ai-readiness-0.1.0.vsix`. Install it with **Extensions: Install
from VSIX…** in the Command Palette, or from the command line:

```sh
code --install-extension ansvisor-ai-readiness-0.1.0.vsix
```

VS Code 1.90 or newer is needed.

## Develop

- `src/markdown.mjs`: Markdown and front matter to an HTML page.
- `src/diagnostics.mjs`: audit findings to Problems entries and their lines.
  It has no VS Code dependency.
- `src/check.mjs`: checks one file through `packages/audit`.
- `src/extension.mjs`: the VS Code glue (command, on-save, status bar).
- `build.mjs`: bundles the above with the server's locked esbuild, as
  `packages/audit` does. It writes `dist/extension.js`, `dist/LICENSE` and
  `dist/NOTICES.txt`.

```sh
npm test        # node --test: the Markdown step and the finding → diagnostic mapping
npm run build   # dist/extension.js
```

To try your changes, open this folder in VS Code and run **Debug: Start
Debugging**, or start VS Code with
`code --extensionDevelopmentPath=$PWD fixtures`. Then open `fixtures/landing.html`
or `fixtures/guide.md` and save it.

The rules come from the server's source (`server/src/lib/audit/`), so there
is no copy to keep in sync. When a rule changes, rebuild the extension.
