---
title: Add-ons: slots, brands and content packs
route: /dashboard/settings/billing
keywords: [add-ons, tracking slots, slots, volume discount, extra tracking, extra brands, content pack, add pack, AI top-up, more prompts, simulation packs, more simulations, AI credits, buy credits, storage pack, extra storage, AI limit used up, get more, storage full]
synonyms: [buy simulations, simulation limit reached, 100 simulations, customer simulation pack, several content packs, more site audits, extra audits, buy more content, more content briefs, more opportunities, content limit reached, buy slots, track on more platforms, add Claude, add Perplexity, add more prompts, track more prompts, add a brand, more brands, get more AI usage, top up credits, more storage, buy more AI, credit pack]
plan: starter
updated: 2027-01-01
last_checked: 2027-01-01
owner: Cihan
app_version: 0.5.0
approved: true
sources: [web/src/components/settings/simulation-packs-card.tsx, web/src/components/ai-usage/content-pack.tsx, web/src/components/ai-usage/add-pack.tsx, web/src/lib/billing/content-estimate.ts, web/src/components/settings/plan-add-ons-card.tsx, web/src/components/settings/plan-slots-section.tsx, web/src/lib/billing/slot-discount.ts, web/src/lib/actions/plan-add-ons.ts, web/src/components/settings/add-ons-card.tsx, web/src/components/ai-usage/get-more.tsx, web/src/lib/actions/add-ons.ts]
---

**Settings › Plans & billing** sells more for your plan, under **Add-ons**, the view after **Plans**. Links to add-ons from elsewhere in the app open it. On Growth, it adds slots, extra brands and content packs, picked together and paid once. Enterprise buys extra brands and content packs at the same prices, and gets more slots with its contract; extra brands add to the brands your contract includes. A contract with unlimited brands isn't offered extra brands. **Add-ons** shows AI credit you have left and the packs you bought. Everything is paid with Stripe, added only after the payment goes through, and shown on your invoice.

## Slots

A slot tracks one prompt in one location on one platform, every day. The plan summary shows the most answers a month your plan and slots give and the price of 1,000; the cart, the same for your pick. Your plan includes slots on its own platforms (Growth: 250 on each standard platform). Click **+** or **−** to add or remove 100 slots.

Prices per 100 slots a month: $20 on the standard platforms, $60 on ChatGPT Ads and Meta AI, $80 on Perplexity, Claude, Grok and Microsoft Copilot. On a yearly plan, prices are yearly, with 2 months free. Add-ons follow your plan's billing period. Slots you already pay for keep their price until you change how many you have.

If you go below what a platform uses, the newest prompt locations past your slots wait for a slot.

## More slots than you can buy here

On Growth, you can add up to 2,000 extra slots on each platform. For more, click **Contact us** under the table and we make you an offer.

On Enterprise, slots come with your contract: the card shows **Contact us** instead of prices. You can still lower slots you bought before.

## Meta AI slots

Meta AI is tracked as a signed-out visitor sees it, in every country but China and Russia. It gives no answer to some product prompts, such as "best running shoes": those show no Meta AI answer that day, and it isn't asked again.

## Simulation packs

When Customer Simulation is open on your account, **Add-ons** also sells simulation packs: 100, 250 or 500 simulations. Use them when your plan's number for the month runs out.

- **One payment.** A pack is valid for 12 months and doesn't renew.
- **What goes first.** Your plan's monthly number, then your packs, the one ending soonest first.
- **Shared.** People and AI agents use the same number, and so do all your brands.
- **Mix sizes.** Up to 10 of each size in one payment, with your other add-ons.

The card shows what is left from your plan this month and what is left in your packs. They count once the payment is confirmed. A refunded pack stops counting.

## Who can buy simulation packs

Admins of an active Growth or agency plan. Starter sees **Move to Growth** instead. On Enterprise, your contract sets the number: contact us for more. A free trial can't buy packs until its plan starts.

If you came from Customer Simulation, the pack that covers what you were missing is already picked. **Back to the simulation** returns you to the same step.

## Volume discount

The more slots you add, the less each costs: 2% off the part of your monthly slots price above $1,000, 3% above $3,000 and 5% above $6,000. A bar with marks at $1k, $3k and $6k fills as you add slots, and a line says your discount and what to add for the next step; its **(i)** lists the steps. It applies to slots only; a plan discount code stays on your plan.

## Add more to your plan (Growth)

- **Extra tracking:** no longer sold; slots replace it. A workspace that has a tier keeps it, and can remove it.
- **Extra brands:** each with its own topics, competitors and white-label reports, at a monthly price per brand.
- **Content pack:** one payment for more content this billing month, as below.

On a yearly plan, slots and brands show yearly prices, with 2 months free.

## Content packs

A content pack is for making more content this billing month. It was called an AI usage top-up. **Small**, **Medium** and **Large** add 5x, 10x and 20x AI usage, with content opportunities, briefs and 100, 200 or 400 Site Audits. A plan with unlimited audits isn't shown those.

Each size says roughly what it is enough for: new pages, optimized pages **or** pages with FAQs, not all of them. They share one pack, and longer pages and Chat use more of it. Every 3 pages with FAQs also use one of the pack's content opportunities. The **(i)** under the sizes says this.

## What a content pack does with your data

You can export your data any time. A pack pays for turning it into pages, in four steps:

1. **Signals**: Ansvisor finds the questions where a competitor is ahead and you aren't named.
2. **Brief**: the page builds on the pages AI cites and the searches it runs to answer.
3. **Rules**: it's written with your brand facts and quality rules, and the editor shows the rules still open.
4. **Results**: Ansvisor follows the page's citations and suggests an update when they stop.

Cited pages come from every AI platform you track. Searches come from the platforms that share them, today mostly ChatGPT. No tool can promise that AI cites a page.

## How many packs you can buy

Use **−** and **+** on each size, up to 10 of each, and mix sizes: it's all one payment, and each pack adds its full amount. Packs count in the billing month you buy them in, on yearly plans too, and don't renew. The date under the sizes says when that month ends. You can buy more any time.

The Site Audits count at once in **Audits this month** on Site Audit. They are all yours: auto-audit keeps only its share of your plan's own audits.

## Add a content pack from the Content page

1. On **Content**, click **Add pack** on **Your content allowance this month**. It's there before and after a limit is reached, and where an opportunity's brief says the monthly limit is reached.
2. Choose how many of **Small**, **Medium** and **Large** with **−** and **+**. One **Medium** is already picked.
3. Click **Pay**, then **Pay** again to charge the card on file.

They count as soon as the payment is confirmed. Or buy them in **Settings › Plans & billing**, under **Add-ons**, with your other add-ons: **+** puts a pack in the cart, **−** takes it out.

Growth and Enterprise have **Add pack**; Starter gets more by moving to Growth, and a free trial by starting its plan. Only admins pay: others see the packs and can **Ask your Admin**.

## Review and pay

Pick what you want. The cart, **Your add-ons**, stays in view and shows what you pay today, also on the button, and marks your plan as already paid. Click **Review and pay**. The window shows your new slots and limits, the volume discount, what is **Due today** (the rest of this period for slots and brands, packs in full) and your total from the next renewal. **Pay** charges the card on file once. The cart then says what was added, removed and charged, or why it failed, changing nothing. Payment not confirmed? Check **Invoices** before retrying. Fewer slots or brands leave a credit on later invoices. You can't go below what you use: pause prompts or remove brands first.

Only admins of an active Growth or Enterprise plan buy. In a free trial, start your plan first; if it is set to end, keep it first.

## AI credit packs (no longer sold)

AI credit packs have been replaced by content packs. Packs you already bought stay valid until they expire, 12 months from the payment. Their credits are used only once the month's included AI usage is spent, the oldest pack first, so the monthly reset never wipes them. Usage on your own AI keys never touches them. The line **AI credit: … left · expires …** shows what is left and when the oldest pack ends.

## Storage packs

Your storage holds Chat's files and the images you upload or generate in the Content Editor. A storage pack adds a fixed amount of storage every month. It joins your plan's subscription: the rest of the current period is charged at once to the card on file, and it renews with your plan until it is removed. Storage packs need a plan billed monthly. They're sold in the **Get more** window, not in Billing.

## Get more from where a limit shows

You don't have to go to Billing: wherever a limit shows, **Get more AI credits** or **Get more storage** opens the same window. Without the new Chat, **Get more AI usage** on Growth goes to **Add more to your plan** in Billing. It is in the AI usage meter's popover, on the red banner once the month's AI usage is used up, on the Files page's storage meter and its **Storage is full** line, on an output Chat couldn't save to Files, and on an image upload refused because storage is full. When Chat stops at the AI limit, the window opens once by itself.

## What the Get more window shows

The window shows your plan and what the next plan would add, and where the limit stands (for example "AI usage this month: 100% · Growth · resets Nov 1" or "Storage 24.6 of 25 GB"). It has two tabs. On **AI credits**, Growth and Enterprise admins pick content packs, which also add AI usage for Chat, click **Pay**, then **Pay** again to charge the card on file at once; Starter is offered Growth. On **Storage**, pick a pack and click **Continue to payment**, as below.

On Enterprise, the window also has **Use your own key**: on the other plans, Chat runs on the plan's AI limit and credit packs.

## Buy a pack

1. Click **Get more storage**, for example on the Files page's storage meter.
2. On **Storage**, pick a pack. **Most picked** marks the one most workspaces choose.
3. Click **Continue to payment**, then confirm with **Add to plan**.

Once the payment is confirmed, the pack is listed under **Purchases**.

## Who can buy

Only admins buy packs. Everyone else sees the packs and **Ask your Admin**, which sends the request to your workspace's admins. A workspace in its free trial can't buy packs: choose a plan first.

## Purchases and invoices

Admins see **Purchases**: the date, the pack, the price, its status (**Processing**, **Active**, **Used up**, **Expired**, **Ended** or **Refunded**), what is left, and a download for its invoice. Refunds are made by the Ansvisor team; a refund takes back what the pack hasn't used yet.

## What the monthly AI allowance covers

The plan cards under **Plans** in **Settings › Plans & billing** give a rough guide: Starter's monthly AI allowance writes up to 25 new pages or optimizes up to 50 pages, and Growth's up to 125 or 250. The allowance is shared with Chat, agents and the other AI features, so using those leaves fewer pages. Longer pages and a costlier AI model use more of it.
