---
title: Try Ansvisor in Claude, ChatGPT or Cursor without an account
route: /dashboard/settings/api-keys
keywords: [demo mcp, public mcp, sample brand in claude, try in chatgpt, try in cursor, no account, no key, sample data]
synonyms: [demo mcp server, test ansvisor before signing up, try the connector, mcp without a key]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/mcp-server.mdx, web/src/lib/public-demo/mcp/tools.ts]
---
On the cloud, anyone can ask an AI app about Ansvisor's sample brand, Brewline Coffee, before signing up. You add one address, the demo MCP server's, with no account and no key. It's in the MCP server guide in the documentation, under **Try it without an account**. The brand and its figures are made up, and every answer says so. It only reads: nothing can be changed, run or tracked.

## Add it to Claude

1. Open Claude's connectors page and choose **Add**, then **Add custom connector**.
2. Enter the demo's address and continue.
3. Name it "Ansvisor demo", choose **No sign-in** and click **Add**.

On Claude's Team and Enterprise plans, an owner adds it in the organization settings first.

## Add it to ChatGPT

1. In ChatGPT on the web, open **Plugins**, choose the plus button, then **Add custom MCP server**.
2. Name it "Ansvisor demo" and enter the demo's address as the **Server URL**.
3. Choose **No authentication**, accept ChatGPT's warning and create it.

ChatGPT decides which of its plans and roles may add a server.

## Add it to Cursor

Add a server with the demo's address to Cursor's MCP settings file, with no key. The same guide has the text to copy.

## What you can ask

- "How visible is Brewline Coffee in AI answers this week?"
- "Which competitor is ahead, and by how much?"
- "Which prompts does it do worst on?"
- "Which sites does AI cite most?"
- "What should it do next?"

The sample has the last 1, 7 and 30 days up to today, and can't be filtered by model or region. If the app says there were too many requests, wait a minute and ask again.

## Connect your own brand

The demo never shows your own data. Sign up, set up your brand, then connect your AI app from **MCP** at the foot of the left menu. The tools have the same names, so you can ask the same questions. Remove the demo from your AI app then, so it doesn't mix the two up.
