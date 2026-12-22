---
title: The free trial without a card
route: /dashboard/settings/billing
keywords: [plan prices, see all plan details, yearly saving, free trial, trial starts by itself, no card, without a card, start your plan, platforms in the trial, google ai mode in the trial, save a card, trial ends, trial limits]
synonyms: [no credit card, no credit card needed to start, trial without payment, add card later, unlock more prompts, end trial early]
plan: starter
updated: 2026-12-12
last_checked: 2026-12-12
owner: Cihan
app_version: 0.3.0
approved: false
sources: [docs/faq.mdx, web/src/components/auth/sign-up-form.tsx, web/src/components/billing/tracking-stopped.tsx]
---
When the free trial starts without a card, it starts by itself right after you sign up: no plan to pick first. You set up your brand, and its tracking starts. The trial tracks fewer prompts than the plan, on ChatGPT and Gemini, for one brand, and also Google AI Overviews, as Growth's trial. If the day's no-card trials are all taken, you choose how to start instead, and the trial takes a card. Agents and the API aren't part of it.

While the trial starts without a card, the **Sign up** page says so under **Create account**: *No credit card needed to start*.

## The band at the top

While the trial runs, a band at the top of each page shows how many days are left. In its last days it turns amber. Admins see **Start your plan** there; other members are asked to turn to an admin.

## Start your plan

Click **Start your plan**, pick Starter or Growth, monthly or yearly, and click **Start … today**. Each plan's card shows its price and its prompts, AI platforms and brands; **Yearly** says what a year saves. **See all plan details** opens **Settings › Billing** on its **Plans** tab. You add a card, today's payment is taken (a monthly plan's first month is 50% off while the offer is on), and the plan's full limits open at once. Reaching the trial's prompt limit offers the same button. So do the platforms the trial doesn't track, such as Google AI Mode, in a prompt's **See positions**: they say *Opens when your plan starts*.

## Just save a card

**Just save a card** keeps the trial as it is. The button names the plan you picked, Starter or Growth. When the trial ends, that plan starts on the card, monthly or yearly as you picked, and its first payment is taken then (a monthly plan's first month is 50% off while the offer is on). Until then the trial keeps its limits, and **Settings › Billing** shows that plan with its price and the day the trial ends. Without a card, the trial ends and tracking stops: a red band says so, and the data pages show one card, *Your 7-day free trial ended*, with **See plans**. Everything you set up stays, and choosing a plan brings the answers back from that night.
