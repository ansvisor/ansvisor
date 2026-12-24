---
title: Check pages for AI readiness in VS Code
route: /dashboard/audit
keywords:
  [VS Code, Visual Studio Code, editor, Markdown, HTML, AI readiness, extension]
synonyms:
  [
    check a page while I write,
    audit Markdown files,
    readiness in my editor,
    VS Code plugin,
  ]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.5.0
approved: false
sources: [integrations/vscode/README.md]
---

The Ansvisor extension for Visual Studio Code checks the HTML or Markdown page you are writing against Site Audit's checks read straight from the page. It runs each time you save the file, or when you run **Ansvisor: Check AI readiness**. No account is needed, it uses no AI, and nothing leaves your computer.

## What it shows

The status bar shows the page's score out of 100. The Problems panel lists every check the page doesn't pass, each with a one-line fix. Each entry sits on the line it is about where the check names one, such as the title, the main heading, an image with no description, or a section heading. Otherwise it sits on the first line.

For Markdown files, the title and description at the top of the file count as the page's title, main heading and meta description.

## What it leaves out

Checks that need the live site or AI are left out. Checks about the whole site, such as robots.txt, count in the score but aren't listed, because a single file can't fix them. Run a full audit in Ansvisor for those.

## Install it

The extension isn't in the VS Code Marketplace yet. A developer can build it from the Ansvisor repository and install the file in VS Code.
