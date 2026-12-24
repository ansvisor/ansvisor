---
title: Check AI readiness on every pull request
route: /dashboard/audit
keywords: [GitHub Action, CI, pull request, AI readiness, build check]
synonyms: [GitHub workflow, continuous integration, audit in CI, fail the build, check before merge]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/ai-readiness-github-action.mdx]
---

Ansvisor has a free GitHub Action that runs Site Audit's checks read straight from the page on every pull request. It scores each page out of 100, lists the failing checks in the run's summary, and can stop a change that makes a page worse before it is merged. It runs in your own GitHub workflow: it uses no AI, needs no Ansvisor account or key, and sends nothing to Ansvisor.

## Set it up

Add the action to a GitHub workflow after the step that builds your site, and give it your built pages or the addresses of a preview deployment. The AI readiness GitHub Action guide in the Ansvisor documentation has ready workflows for Next.js, Astro and Docusaurus sites.

## Fail a pull request

Set a minimum score, and a pull request fails when a page scores under it. Set a largest allowed drop, and a pull request fails when a page's score falls by more than that many points against the main branch.

## How it differs from Site Audit

The 13 checks judged by AI, the Wikidata lookup and the test as each AI bot run only in Site Audit, so the action's score leaves them out and can differ from the score in Ansvisor.
