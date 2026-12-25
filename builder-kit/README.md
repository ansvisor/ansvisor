# AI search kit

Ready instructions that make a site built with an AI builder, a coding agent or a site builder ready for AI search from the start. Start at the [docs](https://docs.ansvisor.com/guides/ai-search-kit/overview).

It is text to paste or follow. It connects to no account, calls no AI model and sends nothing to Ansvisor.

## Versions

<!-- versions -->
| Version | Kind | Docs page | Tried on |
|---|---|---|---|
| Lovable | Prompt | [lovable](../docs/guides/ai-search-kit/lovable.mdx) | Not tried on a live site yet |
| v0 | Prompt | [v0](../docs/guides/ai-search-kit/v0.mdx) | Not tried on a live site yet |
| Bolt | Prompt | [bolt](../docs/guides/ai-search-kit/bolt.mdx) | Not in Bolt. Its prompt was pasted to Claude Code on a local React + Vite sample app and checked with the open audit package |
| Replit | Prompt | [replit](../docs/guides/ai-search-kit/replit.mdx) | Not tried on a live site yet |
| Base44 | Prompt | [base44](../docs/guides/ai-search-kit/base44.mdx) | Not tried on a live site yet |
| Cursor (now Grok Build) | Rules file, skill | [coding-agents](../docs/guides/ai-search-kit/coding-agents.mdx) | Not tried on a live site yet |
| Claude Code | Rules file, skill | [coding-agents](../docs/guides/ai-search-kit/coding-agents.mdx) | A local sample site of 7 pages built from an empty folder, checked with the open audit package. Not published. The agent was told to read the rules file; loading it by itself was not tried |
| Codex | Rules file, skill | [coding-agents](../docs/guides/ai-search-kit/coding-agents.mdx) | Not tried on a live site yet |
| GitHub Copilot | Rules file, skill | [coding-agents](../docs/guides/ai-search-kit/coding-agents.mdx) | Not tried on a live site yet |
| Windsurf (now Devin Desktop) | Rules file, skill | [coding-agents](../docs/guides/ai-search-kit/coding-agents.mdx) | Not tried on a live site yet |
| Webflow | Checklist | [webflow](../docs/guides/ai-search-kit/webflow.mdx) | Not tried on a live site yet |
| Framer | Checklist | [framer](../docs/guides/ai-search-kit/framer.mdx) | Not tried on a live site yet |
| Wix | Checklist | [wix](../docs/guides/ai-search-kit/wix.mdx) | Not tried on a live site yet |
| Squarespace | Checklist | [squarespace](../docs/guides/ai-search-kit/squarespace.mdx) | Not tried on a live site yet |
| WordPress | Checklist | [wordpress](../docs/guides/ai-search-kit/wordpress.mdx) | Not tried on a live site yet |
| Shopify | Checklist | [shopify](../docs/guides/ai-search-kit/shopify.mdx) | Not tried on a live site yet |
<!-- /versions -->

"Not tried on a live site yet" means the version was written from the builder's own documentation and checked by the test below, but nobody has built and published a site with it in that product.

## Change it

Every version comes from two files:

- [`rules.mjs`](rules.mjs): what a site needs, each rule with the Site Audit checks it answers, and the checks left out with the reason.
- [`builders.mjs`](builders.mjs): each builder, where the instructions go, what bots get from it and what it can't do, each with a link to the builder's documentation. Write only what that documentation says, and update `READ_ON` when you read it again.

Then write the files, which need Node.js 20 and nothing else:

```bash
node builder-kit/generate.mjs
```

It writes the docs pages in `docs/guides/ai-search-kit/`, the plain files in `files/`, the skill in `skills/ai-search-ready-site/` and the table above. A new docs page also goes in `docs/mint.json`.

`server/src/lib/audit/builder-kit.test.js` fails when a written file is out of date, when a rule names a check the audit doesn't have, or when the audit gains a check the kit neither covers nor leaves out with a reason.

When you try a version on a live site, put what you did in its `tried` field.
