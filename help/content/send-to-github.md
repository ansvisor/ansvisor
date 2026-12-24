---
title: Send pages to GitHub as pull requests
route: /dashboard/settings/integrations
keywords: [github, pull request, markdown, astro, hugo, next.js, docusaurus, jekyll, send to cms, fine-grained token]
synonyms: [publish to my repo, static site, git-based cms, send to repository]
plan: all
updated: 2026-12-24
last_checked: 2026-12-24
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/guides/send-to-cms.mdx]
---
If your site is built from a GitHub repository, with Astro, Hugo, Next.js, Docusaurus or Jekyll, Send to CMS can put each page there as a Markdown file in a pull request. You review and merge it on GitHub. Ansvisor never merges, and never writes to your main branch.

## Connect your repository

On GitHub, open **Settings › Developer settings › Fine-grained tokens** and generate a token. Under **Repository access**, pick **Only select repositories** and this repository alone. Give **Contents** and **Pull requests** **Read and write**, nothing else.

In **Settings › Integrations**, open the **GitHub** card, enter the repository as owner/name, paste the token and click **Connect**. A token that reaches other repositories, or a classic token, is refused. Only admins and managers can connect.

## Pick where pages go

Pick the branch pull requests go into and the framework your site uses: it fills in the folder, file name and front matter keys. Check the **Live address**, then click **Save**. The preview shows the file a page makes.

## Send and publish

In the Send dialog, pick **GitHub**. A pull request opens, and the toast links to it. Sending again while it's open adds a commit to it. Once you merge it, the page shows as **Published** in the Library. If someone else changed the file, nothing is written over: the send fails and says why.

## Change the token or disconnect

The card shows when the token expires and warns a week before. **Change token** takes a new one. **Disconnect** removes it from Ansvisor; delete it on GitHub too.
