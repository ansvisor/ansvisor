---
title: How mention and sentiment figures are counted
route: /dashboard/mentions
keywords: [total mentions, mention rate, net sentiment, low sample, position, prompts with mentions, other names]
synonyms: [what does net sentiment mean, times named, mention count, sentiment score, brand alias, brand not counted]
plan: all
updated: 2026-12-30
last_checked: 2026-12-01
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/mentions.mdx]
---
Each tracked answer that names your brand is tagged **Positive**, **Neutral** or **Negative** toward your brand. An answer that doesn't name you has no sentiment. Competitors have no sentiment yet, so every tone on Visibility's **Mentions** tab is the tone toward your brand.

## Total mentions and mentions

**Total mentions** counts every time an answer names your brand, by its name, one of its other names or one of its domains: an answer that names you three times counts three. The platform table's Mentions column and the exported file count the same way. A mention in the **Mentions** table is different: it is an answer that names you at least once, so an answer naming you twice is still one mention. **Competitor framing** counts AI answers the same way.

## Your brand's other names

An answer names your brand when it uses your brand name, that name without a note in brackets ("Lacoste (Eren)" also counts "Lacoste"), one of your domains or one of your **Other names**. Add other names in your brand's **Settings › General**, separated by commas: the names AI may use for your brand, such as the name without a legal suffix ("Acme" for "Acme Inc."). A name counts only as a whole word, so "Acme" never counts inside "Acmeville". When you save a new brand name or new other names, your answers of the last 90 days are counted again with them, and Visibility shows the new figures within a few minutes.

## Rates, sentiment and position

**Mention rate** is the responses naming you divided by the tracked responses in the period. **Prompts with mentions** counts the prompts with at least one answer naming you, out of the prompts tracked. **Net sentiment** is the positive share minus the negative share of the responses naming you, from −100 to +100. Neutral answers count in the total. It is a score such as +21, not a percentage. Point at the **(?)** on a card to see its sum with your own figures: 12 ÷ 164. **Position** is your brand's place among the brands an answer names, 1 meaning named first. **Your place in the answer** is a different figure: how far down the text your name first appears.

## Low sample

A figure that rests on fewer than 20 responses is marked **Low sample**. For the mention rate that means fewer than 20 tracked responses; for net sentiment, fewer than 20 responses naming you. A low-sample figure is shown without a change from the previous period, isn't tinted in the platform table, and is left out of **Biggest gap**. With so few answers, a single negative response moves the number a lot, so widen the date range or clear a filter before you draw conclusions from it.
