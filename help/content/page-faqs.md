---
title: Add FAQs to your pages
route: /dashboard/content/faqs
keywords: [faq, faqs, faq page, frequently asked questions, bulk faq, product faq, category faq, faq draft, faq results, regenerate faq]
synonyms: [questions and answers, add questions to pages, faq generator, faq limit]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/messages/en.json]
---
**FAQs**, a tab of **Content** in the sidebar, answers your buyers' questions on the product, category and service pages you already have. Pick pages, approve the questions, check the answers, then send them to your site as drafts. Your live pages change only when you publish on your own site. Admins and managers can do all of this; analysts can look.

## Pick pages

**Pages** lists the product, category and service pages Ansvisor knows from your site audit, your product catalog and your content. Each shows its type and how many questions it already has. Filter by type, or search. For a page that isn't listed, click **Add address** and paste its address; it must be on your brand's site.

Tick up to 50 pages and click **Suggest questions**. Ansvisor prepares 10 questions and 5 spares for each page in the background, so you can leave. Suggestions don't use your content allowance.

Up to 50 pages of a workspace can wait for approval at a time. Approve or discard some to make room.

## Where the questions come from

Each question shows its source:

- **Google**: a search already measured for your prompts, with its monthly searches.
- **ChatGPT searched**: a search ChatGPT made while answering your prompts.
- **ChatGPT's next question**: a follow-up ChatGPT offered.
- **From your page**: written from the page's own text, with no search data behind it.
- **Yours**: a question you wrote or changed.

When the page doesn't answer a question, a note says you will be asked for the information.

## Approve the questions

Pick a page on the left; the bar at the top always names the page you are on. Change a question with the pencil, or remove it with the cross: the next spare takes its place. **Add** beside a spare adds it yourself when there is room. A page publishes 10 questions at most. **Discard** puts the page's questions aside; suggesting questions for it again within 30 days brings them back.

Click **Approve** for this page, or **Approve all** for every page waiting. Answers are written only after you approve. The line beside **Approve all** says how much of your monthly content allowance it uses, what is left, and when it resets if that isn't enough.

## Check the answers

Answers use only your page's text, your product catalog and your brand facts, and each names its source. Change any answer with the pencil.

When none of them holds the answer, the question asks you for it. Write the fact and Ansvisor writes the answer from it. Leave it empty and that question isn't sent.

**Download** saves one page's FAQ and **Download all** saves every page's. The file holds the visible questions and answers, and the matching structured data.

## Send to your site as a draft

**Send** sends one page's FAQ and **Send all** sends every page's. Nothing goes live until you publish.

- **Shopify** product pages: the answers wait as drafts in the product FAQ, and you approve each one in Settings › Integrations.
- **Webflow** and **Framer**: the text waits in the page's item and goes live the next time anyone publishes that site.
- **Contentful**: the entry waits as a draft, without the structured data.

For other sites, download the file and add it to the page yourself. When a page can't take a draft safely, for example because its text holds embeds, nothing is written and the page says why.

## When a FAQ is live

After you publish, Ansvisor looks at your live page once a day and marks the FAQ **Live** when it finds the questions there. To look right away, click **Check** on the **Sent** step.

## See the results

On **Pages**, click **Results** beside a live page. It compares the 30 days after the FAQ went live with the 30 days before: AI citations, prompts citing the page, AI visits and Google clicks. Until 30 days have passed, it says when the results come. A figure that wasn't measured says so.

The figures are for the whole page. The FAQ may not be the only reason for a change.

## Regenerate a FAQ

If the result isn't what you expected, open **Results**, click **Keep** on the questions you like and then **Regenerate**. You get new questions, and the kept ones stay. The FAQ on your page stays until you publish the new one. A regenerated page counts again once its answers are written.

## What it uses of your plan

FAQs share the monthly content allowance with new opportunities: every 3 pages whose answers are written use one. Pages add up over the month, so pages 1 to 3 use one and pages 4 to 6 use a second. Suggested questions, your edits, downloads and sends use none, and neither does a page no answer could be written for. The usage card on **Opportunities** shows how much went to FAQs and when it resets.

Suggesting and writing also use your workspace's AI usage. If it runs out partway, what is done stays, and the other pages wait for you.
