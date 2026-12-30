# Contributing to Ansvisor

Thank you for your interest in contributing to Ansvisor! This guide will help you get started.

## Ways to Contribute

- **Bug reports** — found something broken? Open an issue.
- **Feature requests** — have an idea? Start a discussion or open an issue.
- **Code contributions** — fix a bug or implement a feature via pull request.
- **Store connectors** — bring a store's or marketplace's products into the catalog; see [CONNECTORS.md](CONNECTORS.md).
- **Integrations** — a CMS target for Send to CMS, an AI bot log source, a data read or an export; see [Adding an integration](docs/contributing/adding-an-integration.md).
- **Prompt library** — add your industry's prompts for others to start from; see [prompts/library/README.md](prompts/library/README.md).
- **Documentation** — improve guides, fix typos, add examples.

## Open in GitHub Codespaces

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/ansvisor/ansvisor?quickstart=1)

The fastest way to start: the repo has a Dev Container (`.devcontainer/`). A Codespace (or VS Code with the Dev Containers extension) gets Node 24, Yarn, npm and Docker, then runs `bash scripts/quickstart.sh --detach`: a local Supabase with the demo data, the web app on port 3000 and the API on port 8080. Sign in with **`demo@ansvisor.local` / `demo123`**. No API keys needed.

Choose a 4-core / 16 GB machine. Signing in calls the local Supabase on port 54321 from your browser, so use VS Code (desktop) connected to the Codespace, or run `gh codespace ports forward 3000:3000 54321:54321 8080:8080` on your computer and open http://localhost:3000. After a stopped Codespace restarts, run `bash scripts/quickstart.sh --detach` again. Details: [.devcontainer/README.md](.devcontainer/README.md).

For a setup on your own computer, follow the steps below.

## Prerequisites

- [Node.js](https://nodejs.org/) >= 24
- A [Supabase](https://supabase.com/) project (URL + anon key)
- At least one AI provider API key (OpenAI, Google Gemini, Anthropic, Perplexity, or Grok)
- [Docker](https://www.docker.com/) + Docker Compose (optional, for containerized setup)

## Project Structure

```
ansvisor/
├── web/                 # Next.js 16 frontend (TypeScript)
├── server/              # Express backend (Node.js ESM)
├── supabase/            # Database migrations and config
├── help/                # Product Help articles Chat answers from (help/README.md)
├── scripts/             # Version management tooling
├── deploy/helm/         # Helm chart for Kubernetes
├── docker-compose.yml   # Containerized deployment
├── CHANGELOG.md
└── LICENSE
```

Both `web/` and `server/` are independent packages with their own `package.json` and `Dockerfile`. They share a unified version number managed from the root.

## Development Setup

### 1. Fork the repository

Click the **Fork** button on [github.com/ansvisor/ansvisor](https://github.com/ansvisor/ansvisor) to create your own copy.

### 2. Clone your fork

Replace `YOUR_USERNAME` with your GitHub username:

```bash
git clone https://github.com/YOUR_USERNAME/ansvisor.git
cd ansvisor
```

### 3. Add upstream remote (recommended)

This allows you to sync with the main repo:

```bash
git remote add upstream https://github.com/ansvisor/ansvisor.git
```

### 4. Configure environment variables

```bash
cp web/.env.example web/.env.local
cp server/.env.example server/.env
```

Fill in at minimum:

- **Supabase** URL and anon key (both `web/.env.local` and `server/.env`)
- **At least one AI API key** in `server/.env` (e.g. `OPENAI_API_KEY`)

### 5. Set up the database

Run the migration SQL to create all tables, indexes, RLS policies, and triggers in your Supabase project:

**Option A — Supabase SQL Editor (easiest):**

1. Open your Supabase project dashboard
2. Go to **SQL Editor**
3. For each file in `supabase/migrations/` (in alphabetical order — `00001_…` first, then `00002_…`, etc.), paste its contents and click **Run**

**Option B — Supabase CLI:**

```bash
npx supabase link --project-ref <YOUR_PROJECT_REF>
npx supabase db push
```

### Demo data (optional)

For a pre-populated local dashboard, the repo ships `supabase/seed.sql` — an idempotent fixture (one demo organization, brand, topics, prompts, ~120 prompt results across all tracked engines, prompt search volumes, competitors, content opportunities with source data, and AI traffic logs). The Supabase CLI loads it on:

```bash
npx supabase db reset
```

Sign in with **`demo@ansvisor.local` / `demo123`** to land on a populated dashboard.

> **Heads-up:** the **Prompts** and **Content** pages fetch through the backend API (`server/`), not Supabase directly. Start *both* dev servers (step 7) — otherwise those two pages show a "Failed to load" toast even though the data is seeded. The seed runs only against a local Supabase via the CLI; hosted/production projects are never touched by it.

### 6. Install dependencies

The web app uses **yarn**, the server uses **npm**:

```bash
cd web && yarn install
cd ../server && npm install
```

### 7. Start dev servers

In separate terminals:

```bash
# Terminal 1 — frontend (http://localhost:3000)
cd web && yarn dev

# Terminal 2 — backend (http://localhost:80)
cd server && npm run dev
```

### Docker alternative

If you prefer Docker, configure your `.env` files first, then:

```bash
docker compose up --build
```

## Branch Naming

We follow [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow) with a single `main` branch. Create short-lived branches from `main` using these prefixes:

| Prefix | Purpose | Example |
|--------|---------|---------|
| `feature/` | New feature | `feature/competitor-export` |
| `fix/` | Bug fix | `fix/tracking-timeout` |
| `chore/` | Maintenance | `chore/update-deps` |
| `docs/` | Documentation | `docs/setup-guide` |

## Making Changes

1. Create a branch from `main`:

   ```bash
   git checkout -b feature/my-feature
   ```

2. Make your changes and commit (see commit conventions below).

3. Verify versions are in sync:

   ```bash
   npm run version:check
   ```

4. If you added or edited a file under `supabase/migrations/`, regenerate the
   consolidated schema and commit the result — CI fails if it is out of date:

   ```bash
   bash supabase/build-schema.sh
   ```

   Your PR will be labelled `needs-migration` automatically. That label is a
   reminder for the maintainer merging it: the file is only half of a
   migration, and the other half is applying it to the hosted database. You do
   not need to do anything about the label yourself.

   If the migration adds a table with a `brand_id`, say what the
   [demo brand](docs/guides/demo-brand.mdx) shows for it: build its rows in a
   module under `server/src/lib/demo/`, or list it in `SKIPPED` in
   `server/src/lib/demo/coverage.js` with the reason. `coverage.test.js` fails
   until you do. A change to what the demo's data looks like (a module's rows,
   or a column a page reads from them) also bumps `DEMO_VERSION` in
   `server/src/lib/demo/index.js`, so every demo brand is rebuilt on its next
   visit.

5. If your change alters what a user sees or does, add or update its Help
   article under `help/` in the same pull request ("Help article updated"):
   one article per page, feature, setting and main task, in the format of
   [help/README.md](help/README.md). `yarn test` (run from `web/`) checks
   the format. A new article starts as `approved: false`.

6. Push and open a pull request against `main`.

7. In your PR description, include:
   - **What** changed and **why**
   - **How to test** the change
   - Screenshots if there are UI changes

8. Wait for review, address feedback, and your PR will be merged.

Dependabot opens one grouped pull request a month for GitHub Actions updates (see `.github/dependabot.yml`); review it like any other PR and check CI before merging.

For the packages in `server/` and `web/` it opens pull requests for security fixes only, never for routine version bumps: one per package for minor and patch versions, one for major versions. The alerts behind them are visible to maintainers only, in the repository's Security tab. A known hole in a package we already use doesn't fail your pull request.

### Checking links

CI checks the links in this file, the README, `docs/` and `help/`:

```bash
node scripts/links/check.mjs              # files, docs routes and #anchors, offline
node scripts/links/check.mjs --external   # opens the outside links too
```

An outside link fails only on a 404, a 410 or a domain that doesn't exist. A
page that needs a sign-in goes in `.linkcheckignore`.

### Checking for schema drift

A migration that was committed but never applied leaves the database missing
something the code calls, which surfaces as a runtime error rather than a
failing build. To check a database against what this repo expects:

```bash
bash supabase/check-drift.sh          # prints SQL; paste it into the SQL Editor
```

It reads the repo and writes a read-only query — no credentials, no
connection, nothing written. An empty result means no drift; any row is
something the code expects and that database does not have. Worth running
after applying a migration, and after pulling a batch of merged changes.

### End-to-end smoke test

`web/e2e/` holds a small [Playwright](https://playwright.dev/) test: it signs
in as the demo user in a real Chromium, checks the dashboard shows the demo
brand and opens Prompts. It runs against an app that is already up with the
demo data, so start the quickstart first:

```bash
bash scripts/quickstart.sh --detach
cd web
yarn playwright install chromium   # once; the browser goes to Playwright's own cache
yarn test:e2e                      # E2E_BASE_URL=… points it at another address
```

`yarn test` (Vitest) skips `web/e2e/`. The Quickstart workflow runs the smoke
test after a fresh install and keeps the trace when it fails. Use roles and
labels in selectors (`getByRole`, `getByLabel`), not CSS classes.

## Commit Messages

We use [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>: <description>
```

**Types:**

| Type | When to use |
|------|-------------|
| `feat` | New feature |
| `fix` | Bug fix |
| `chore` | Maintenance, dependency updates |
| `docs` | Documentation only |
| `refactor` | Code change that neither fixes a bug nor adds a feature |
| `test` | Adding or updating tests |

**Examples:**

```
feat: add competitor export endpoint
fix: resolve tracking timeout on large datasets
chore: update AI SDK to v6.1
docs: add self-hosting guide
```

Scope is optional but helpful for monorepo clarity:

```
feat(server): add rate limiting to tracking API
fix(web): correct chart rendering on mobile
```

## Code Style

### Web (`web/`)

- TypeScript with strict mode enabled
- ESLint with `eslint-config-next` (core-web-vitals + typescript)
- Run `yarn lint` before submitting
- `web/eslint-suppressions.json` lists older `react-hooks` errors, counted per file, so new ones still fail. Don't add to it; after fixing some, run `yarn lint --prune-suppressions`
- **Prettier owns formatting.** Run `yarn format` before submitting (or enable format-on-save with the repo's Prettier config). CI runs `yarn format:check`, so unformatted code will fail the check — don't hand-format or reformat unrelated lines.

### Server (`server/`)

- Node.js with ES modules (`"type": "module"`)
- Zod for runtime validation
- Follow existing patterns in `src/`

### Roles

A workspace has four roles: admin, manager, analyst and agency partner. Daily work, such as the Action Center, writing in the Content Editor and running a Site Audit, is every member's. Settings, connections, deletes, and anything that spends the plan's AI allowance or paid data are for admins and managers.

- A new server write route (`POST`, `PUT`, `PATCH` or `DELETE`, mounted in `server/src/routes/index.js`) checks the caller's role with `assertRole` or `allowRole` from `src/lib/access.js`. If it is open to every member, add it to `OPEN` in `src/routes/write-roles.test.js` with the reason. `npm test` fails until it does one or the other.
- Hide in the web what the server refuses: `useUserRole()` gives `canManage`.
- Say who can do it in the feature's Help article.

### General

- Follow the conventions already present in the codebase
- Keep changes focused — one concern per PR

## Versioning

All three `package.json` files (root, `web/`, `server/`), the image tags in `docker-compose.yml` and the Helm chart (`deploy/helm/ansvisor/Chart.yaml`) share the same version. Use the provided scripts to manage versions:

```bash
# Check that all versions match
npm run version:check

# Bump version (updates all of them)
npm run version:bump -- patch   # 0.1.0 → 0.1.1
npm run version:bump -- minor   # 0.1.0 → 0.2.0
npm run version:bump -- major   # 0.1.0 → 1.0.0
```

Do not edit these version numbers manually.

## Reporting Issues

**Security vulnerabilities:** don't open a public issue; report them privately as described in [SECURITY.md](SECURITY.md).

When opening an issue, please include:

- **Bug reports:** Steps to reproduce, expected vs. actual behavior, Node.js version, browser (if applicable)
- **Feature requests:** Use case description and why it would be useful

## License

By contributing to Ansvisor, you agree that your contributions will be licensed under the [MIT License](LICENSE).
