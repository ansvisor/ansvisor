---
title: Write to the Content Editor rules
route: /dashboard/content/editor
keywords: [content rules, run agent, fix open rules, rewrite the whole page, agent suggestions, accept suggestions, rules tab, brand rules, banned phrases]
synonyms: [writing rules, style guide rules, apply rules with agent, rewrite page, let the agent fix the page]
plan: all
updated: 2026-12-02
last_checked: 2026-12-02
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/content-editor.mdx]
---
Every page in the Content Editor is written to a set of rules for its page type. The **Rules** chip in the header shows how many the page meets now; click it to open the rules. **Fix open rules** asks the Content Agent to suggest changes for the rules the page doesn't meet yet; **Rewrite page** rewrites the whole page to them.

## The Rules tab

In the side panel, **Instructions** opens on **Rules**. The rules come in five groups: page type rules, length and structure, fan-outs and keywords, links and sources, and style. Most rules can be turned on or off, and many have a value you can change. **Length** takes the least and the most characters, for example 4,500 to 5,500: set as one number, it's met within 20% of it either way. The character counter in the toolbar shows that range. Each rule's status is read from the page as you write. Rules marked **AI check** are judged by the Content Agent and aren't counted yet.

## Rule sets and page types

The rule set follows the page type. Choosing a page type in the header brings that type's set, with the rule values you changed, and a set you pick for another type stays until the page type changes. On a page with no type, picking a set sets it. Rules the page can't meet, such as another type's or one that needs your product feed, sit under **Not checked on this page**, never counted or sent to the Content Agent.

## Fan-out rules

**Use top fan-outs as H2s** and **Use fan-outs in FAQ questions** list the first fan-outs the page doesn't use yet. A heading or question uses a fan-out when it has most of its words, in any form: "Measuring AI Overviews" uses "how to measure ai overviews".

## Save or reset your rules

Changes to the rules apply to this draft only. **Save as my rules**, for admins and managers, keeps them for your workspace's next drafts of this page type, and **Reset** goes back to the default set. Under **Custom rule**, write a rule in your own words and click **Add**, or use **Paste many** to add several from a style guide; they're listed under **Your text rules**.

## Brand rules

Admins and managers keep a brand's rules in **Settings › Content › Brand rules**, one per line, up to 30, such as topics to stay away from. The Content Agent follows them on every page of the brand, before your text rules, and a brand rule wins when they disagree. They change what's written, not the **Rules** count.

## Your brand's banned phrases

When a brand has banned phrases in the **Content rules** of its settings, the **Style** group adds **Avoid your brand's banned phrases**, on unless you turn it off for a draft. It lists the ones on the page, as whole words in any case: **Fix** asks the Content Agent to say them in other words, its suggestions never add one, its rewrites are checked for them, and **Before you publish** asks you to fix them first.

## Your brand's standards

The **Content rules** card in a brand's settings also holds the brand's standards: **Brand voice** (tone and style), **Always** and **Never** (short instructions, one per line) and **Signature terms** (the brand's own terms and product names, which the agent prefers to generic words). The brief, the written page and the Content Agent's suggestions all follow them.

**Always** and **Brand voice** guide the agent only; nothing checks them afterward. A plain word or name under **Never** (up to three words) is checked like a banned phrase. A longer instruction, such as "Never name other brands", guides the agent only. Admins and Managers change them; others read them.

## Fix open rules

**Fix open rules** sits at the top of **Rules**. It asks the Content Agent to suggest small, reviewable changes for the rules the page doesn't meet yet. Its suggestions appear in the page, each with **Accept** and **Reject**, under a bar with **Accept all** and **Reject all**. A suggestion that would break a rule the page meets now says which, in amber under its label; the bar shows an amber sign with how many, named on hover. When accepting them all meets fewer rules than your page now, **Reject all** is the main button.

A decided suggestion can be taken back with **Undo** or **Restore**, and **Undo all** brings every one back to review. One run makes at most eight changes: run it again for the rules still open. Together they never take the page past its Length. Running the agent uses your workspace's monthly AI usage.

## What a suggestion keeps

A suggestion keeps the links of the words it changes: a shorter sentence keeps its link, or the agent doesn't suggest it. Its label only names a rule the change itself meets, so one called a dated point adds a date.

## How a suggestion reads in the page

A suggestion that replaces words shows them once: struck through in red in your page, under its card. The card shows only the new words in green, marked **Proposed · replaces the crossed-out words below**. **Accept** puts the new words in their place; **Reject** keeps yours. Where the words can't be replaced, such as a passage AI quotes, the card names them itself.

## Competitors and statistics

On your own pages, the agent never names or recommends one of the competitors you track, never links their sites or "best tools" lists, and answers a "best tools" search with your brand and the kinds of tools instead. A comparison, alternatives or best-of page still names them. A new statistic, such as a percent, comes only with a link to its data owner, an official body or a well-known publication, or one of your allowed domains, and never to a blocked one. Without one, the agent leaves it out.

## Rules that are yours

An open rule shows its status in amber; red is kept for what blocks. Once you've decided a run's suggestions, a rule it tried and couldn't fix gets an amber label and a note that it's yours to decide, and Fix leaves it out from then on. With nothing left it can fix, the button gives way to "Content Agent did what it could" and the rules that are yours, each with **Change the page**, **Change the rule** and, for a rule it tried, **Ask again**.

## Rewrite the whole page

The **▾** menu beside **Fix open rules** also offers **Rewrite the whole page**: one new version written to every rule, with the cited passages kept. It uses more AI usage than fixing open rules. It's marked **Recommended** when the page is far off its Length or many rules are open, but not again after a rewrite that met fewer rules than its page. Picked, the button reads **Rewrite page**.

A rewrite comes back as one change: **Compare** it with your page, then **Accept** or **Reject**. Its card says how many rules it meets against your page now. When that's fewer, **Reject** is the main button. Your page before it stays in History. It isn't offered once the page is ready or published.

## A rewrite and your Length

Your Length has the last word: a rewrite shortens inside sections rather than go past it, keeping every section the rules ask for, such as fan-out headings, the FAQ and the summary, and one still long is cut once more. When the passages it keeps stop it, a note offers **Rewrite, cited passages too**, then **Raise Length to …**. The **Length** rule says so too.

A rewrite you accept that leaves open rules your page met says how many on its card, beside **Undo**.

## Before you run it again

- Accept or reject the open suggestions before you run the agent again or edit the page as HTML.
- The agent doesn't change heading levels: turn extra H1s into H2s in the toolbar yourself.
- The agent only changes drafts, not published pages.
- When the agent's answer is slow to come back, its card says **Still finishing…** for up to three minutes. It says the agent couldn't finish only when its run failed; otherwise open the page again later to see what it wrote.

## How your choices teach the agent

What you accept and reject teaches the agent. For a rule whose suggestions this brand has mostly rejected over the last 90 days (at least five decided, on two pages or more, seven in ten rejected), it keeps its changes as small as the rule allows, and its card says which rules while it works. Only its small changes count: a rejected **Rewrite the whole page** doesn't. Quality's **Hand off** isn't affected.

## On a page that is already live

When the draft optimizes a live page, the agent is also told how that page does now, as the **Live page** tab shows it over 30 days: how often AI answers cite it and the prompts it lost. It keeps the answers and facts AI engines cite, answers a lost prompt's question where a rule's change can, and its card says what it kept in mind.
