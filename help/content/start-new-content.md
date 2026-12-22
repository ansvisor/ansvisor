---
title: Start a page in New content
route: /dashboard/content/library
keywords: [new content, create page, optimize page, content agent, import page, page type, site type, page couldn't be read, bot protection]
synonyms: [write a new article, start a draft, new page, improve an existing page]
plan: all
updated: 2026-12-08
last_checked: 2026-12-08
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/content-editor.mdx]
---
**New content** starts a page, either a new one or one you already have, written by you, the Content Agent or a teammate. It opens from the Plan and the Library, from a Plan row's button, from **Send to Editor** on an opportunity, and from **Create content** in a prompt's menu on Tracked Prompts. The **Editor** tab of **Content** opens it too when you have no draft to go back to, or when that draft was deleted or archived.

## Create a new page

Pick **Create from scratch** to write a new page from:

- a **Content Opportunity**;
- a **Prompt**. Prompts where AI already names or cites you in the last 30 days come last, marked **Already in AI answers**, as they rarely need a new page;
- a **Topic** that has tracked prompts.

**Send to Editor** on an opportunity opens New content with the opportunity already picked: a new page, or the page of yours it names to optimize. Earned opportunities don't go to the editor.

## Optimize a page you have

Pick **Optimize content** to work on an existing page:

- **Page URL**: a page on your brand's site. **Import** brings in its main text, headings, lists, tables, links and schema; menus and footers stay out.
- **Paste text** from Word, Google Docs or a web page. Headings, lists, links and tables are kept.
- **Upload file**: Word, Markdown, HTML or text, up to 10 MB.

The character count shown under the content is the one the editor shows once it opens. Schema isn't counted as text.

## When a page is hard to read

If your site's bot protection turns the first read away or answers too slowly, Ansvisor reads the page once more the way a browser does. Only a page it still can't read says so; **Paste text** works for any page.

A very long page, such as a category listing many products, comes in up to the editor's limit: its title, headings and opening text first. A note says only its start was read. The rest isn't in the draft, so keep it when you publish.

## What an imported page keeps

**Import** keeps the page's structure, even when its site builds it from boxes rather than real tables and lists:

- a comparison grid of rows and columns comes in as a table;
- a list of short items, such as **Key takeaways**, comes in as a bulleted list;
- a card's title stays on its own line, above its text.

The draft's author is the person the page names, in its byline or its schema. If your team already has an author of that name in **Authors**, the draft uses them. If not, the author is added there for you to complete. A page that names no one keeps your brand's byline.

## Pictures on an imported page

Pictures come in only when they are part of the content, such as a chart in the article with a description. Logos, icons, badges, tracking pixels, rows of customer logos and their "trusted by" line, and pictures outside the article without a description stay out.

## Pick the page type

Click **Continue**. Ansvisor picks a **Page type** from the title, the content, the page or the opportunity, and says which. Pick another if it's wrong; you can also change it later in the editor.

The page types on offer follow the brand's **Site type** in the brand settings: B2B SaaS, E-commerce, B2C or Mobile app. A mobile app, for example, gets **Feature page**, **Pricing** and **Help & FAQ** among its types, and no product or destination pages.

For a new page, **Overview** lists your pages AI already cites for the same prompts, with how many of those prompts each one answers, its AI citations and its Google position. Pick **Optimize … instead** on one of those pages to work on it, or **Create a new page**.

## How the page type is read

An opportunity's type carries over: when your site type doesn't write it, the closest one it does is picked, such as **Best-of list** for a buying guide on a B2B SaaS site. A title that lists tools or picks ("The complete AI SEO tools list") reads as a **Best-of list** too.

On an online shop, the brief's **Shopping path** shows only once the brand has a product catalog in **Settings › Integrations**, or a path is already picked.

## Choose who does it

- **Me**, the default: **Open editor** opens the draft for you to write.
- **Agent**: **Start the agent**, and the Content Agent writes a new page, or suggests changes to an existing one, in the background. If the existing page can't be read, it writes a new version of it instead, and says why. The editor shows it at work. You can leave: the draft waits in the Library under **In review**. It uses this month's AI usage.
- **Team**: **Send to Action Center** saves the draft in the Library and sends it to the Action Center as an action. Pick a teammate in **Assign to**, or leave it unassigned.

## If the agent can't start

If this month's AI usage is spent, there's no active subscription, or the agent is already writing another of your team's drafts, the agent doesn't start. The draft stays in the Library for you to write yourself.
