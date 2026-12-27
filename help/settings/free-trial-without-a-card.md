---
title: The free trial without a card
route: /dashboard/settings/billing
keywords: [plan prices, see all plan details, yearly saving, free trial, trial starts by itself, no card, without a card, start your plan, platforms in the trial, google ai mode in the trial, save a card, trial ends, trial limits, unlock, add a card, extend the trial, two-week trial, trial extended, plan starts in 3 days]
synonyms: [no credit card, no credit card needed to start, trial without payment, add card later, unlock more prompts, end trial early, longer trial, more trial days, trial extension]
plan: starter
updated: 2026-12-27
last_checked: 2026-12-27
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/faq.mdx, web/src/components/auth/sign-up-form.tsx, web/src/components/billing/tracking-stopped.tsx, web/src/components/billing/start-plan-dialog.tsx, web/src/components/billing/trial-plans-dialog.tsx, web/src/lib/billing/no-card-extend.ts]
---
When the free trial starts without a card, it starts by itself right after you sign up: no plan to pick first. You set up your brand, and its tracking starts. The trial tracks fewer prompts than the plan, on ChatGPT and Gemini, for one brand, and also Google AI Overviews, as Growth's trial. If the day's no-card trials are all taken, you choose how to start instead, and the trial takes a card. Agents and the API aren't part of it.

While the trial starts without a card, the **Sign up** page says so under **Create account**: *No credit card needed to start*.

## The band at the top

While the trial runs, a band at the top of each page shows how many days are left. In its last days it turns amber. Admins also see the offer to add a card for 7 more days, with **Unlock** and **Start your plan**; other members are asked to turn to an admin.

## Add a card for 7 more days

Once per workspace, while the trial runs, an admin can extend it. Click **Unlock**, pick Starter or Growth and monthly or yearly, keep the **Add a card** option selected and click **Add card**. Nothing is paid today. The trial runs 7 more days, 14 in all, and tracks more prompts on every platform of the plan you picked. Agents and the API stay off. The band turns green with the days left and the day the plan starts. When the trial ends, that plan starts on the card at its full price. An e-mail confirms it, and **Unlock** is gone: the extension can't be used twice.

## When every prompt of the trial is picked

Pressing **+** on one more suggestion opens the plans, for an admin. **Starter** and **Growth** list what each includes; **Start** opens the start-your-plan window on that plan, which says what is paid today. For larger companies and agencies, **Contact us** reaches sales.

Not ready yet? **Add card** extends the trial once, and **Keep my 25** closes the window: the prompts you track go on until the trial ends.

## Before the charge

Three days before the plan starts, the band turns amber and admins get an e-mail with the amount and the card's last four digits. Nothing needs doing to keep tracking. To stop it, cancel in **Settings › Billing** before that day and nothing is charged.

## Start your plan

**Start your plan** opens the same window with **Start … now** selected. Each plan's card shows its price and its prompts, AI platforms and brands; **Yearly** says what a year saves. **See all plan details** opens **Settings › Billing** on its **Plans** tab. You add a card, today's payment is taken (a monthly plan's first month is 50% off while the offer is on), and the plan's full limits open at once. **Keep the free trial** closes the window. The platforms the trial doesn't track, such as Google AI Mode, say *Opens when your plan starts* in a prompt's **See positions**.

## When the trial ends

Without a card, the trial ends and tracking stops: a red band says so, with **See plans**, and the data pages show one card, *Your 7-day free trial ended*. The 7 more days are offered only while the trial runs. After it, adding a card starts the plan at once, its first month 50% off while the offer is on. Everything you set up stays, and choosing a plan brings the answers back from that night.
