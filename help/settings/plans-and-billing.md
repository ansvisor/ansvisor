---
title: Your plan, billing and invoices
route: /dashboard/settings/billing
keywords: [billing, plans, change plan, manage billing, invoices, download invoice, payment method, current plan, ai usage this period, ai usage used up, nightly work paused, enterprise plan, contract plan, agency plan, agency 10, agency 25, buy agency plan]
synonyms: [my subscription, upgrade plan, update card, billing address, tax id, receipts, how much do I pay, agency pricing]
plan: starter
updated: 2026-12-15
last_checked: 2026-12-15
owner: Cihan
app_version: 0.4.0
approved: false
sources: [server/src/lib/sweep-ai-budget.js, web/src/components/settings/billing-section.tsx, web/src/components/settings/plan-switcher.tsx, web/src/components/settings/agency-plan-cards.tsx, web/src/components/settings/ai-usage-card.tsx, web/src/components/settings/invoice-list.tsx]
---
**Settings › Plans & billing** starts with a summary of your plan, then three views: **Plans**, **Add-ons** and **Invoices**. It opens on **Plans**. Ansvisor Cloud only.

## The summary

The card at the top shows your plan, its status, its price and when it renews (or when it ends, if it is set to). Under it, the answers a month your tracking gives and the price of 1,000. Next to it, this period's AI usage: how much is used, a bar and when it resets. Hover the **(i)** for what shares it, and click **What used it** for each feature's share and, with Chat on, each agent's.

**Change Plan** opens **Plans**. **Manage Billing** opens Stripe's billing page, where you update your card, billing address and tax ID.

## When the AI usage is used up

Once this period's AI usage is used up, the work Ansvisor does on its own each night waits too: new content opportunities and the weekly prompt suggestions, the demand analysis of newly added prompts, the Action Center's task writing, the weekly re-read of your brand's facts, and the reading of newly cited sites. Daily tracking and your answers carry on as usual. The waiting work picks up on the first night after the usage resets or a content pack is bought.

On Enterprise and the agency plans, a team can also have its own share of the AI usage. When a team uses its share, only its people's AI features pause; see the Teams article.

## The views

**Plans** lists the plans: switch **Monthly** or **Annual**, hover a line with a dashed underline for its details, and use a plan's button to change to it. **Cancel Subscription** is the small link at the bottom. **Add-ons** sells slots, extra brands and content packs; links to add-ons from elsewhere in the app open it. **Invoices** lists your invoices, how many on its tab, each with a download. The page remembers the view you picked when you reload it.

## Who can change the plan

Everyone can see the page. Only admins can buy, change or cancel the plan and buy add-ons.

## A plan under contract

An Enterprise plan, or another custom plan, is set by your contract, so it can't be changed or canceled from the app. **Plans** still shows Starter and Growth with their prices, for reference, but without a button to change to them. Above the plans, a line says your plan is managed by contract, with **Contact Us**. At the bottom, **Contact us to change or cancel your plan** takes the place of **Cancel Subscription**. Write to us there to change your plan, its limits or its term, or to end it.

## An agency plan

**Agency 10** and **Agency 25** are plans for agencies that manage many brands. They have Growth's features with room for more brands and prompts. Chat runs on the plan's monthly AI limit; own AI keys come with Enterprise only. The summary, the account menu, Chat's plan card, the prompt usage cards and the add-ons cart all name your agency plan.

## Buying an agency plan

When the Ansvisor team turns agency plans on for your workspace, **Plans** shows **Agency 10** and **Agency 25** next to Growth, monthly or annual. An admin buys one with its button: confirm, then pay on Stripe's checkout or with the card on file. A free trial ends that day and the plan is paid at once; from a paid plan, you pay the difference for the rest of the period. Promo codes and the free trial don't apply to agency plans. The plan and its limits open as soon as Stripe confirms the payment. Until then nothing changes, and a payment that fails changes nothing.

## Changing or ending an agency plan

An agency plan bought on **Plans** works like Growth: its card says **Your plan**, the other plans' buttons move you to them, and **Cancel Subscription** ends it at the end of the period. Moving to a smaller plan deletes nothing: prompts past its limit wait for a free spot.

An agency plan set up by contract with the Ansvisor team is managed by contract: the line above the plans says so, with **Contact Us**. Write to us to move between Agency 10 and Agency 25, or to end it. When it ends, your workspace goes back to the Starter or Growth plan your subscription is billed at.
