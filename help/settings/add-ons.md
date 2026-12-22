---
title: Add-ons: slots, brands, AI top-ups and packs
route: /dashboard/settings/billing
keywords: [add-ons, tracking slots, slots, volume discount, extra tracking, extra brands, AI top-up, more prompts, AI credits, buy credits, storage pack, extra storage, AI limit used up, get more, storage full]
synonyms: [buy slots, track on more platforms, add Claude, add Perplexity, add more prompts, track more prompts, add a brand, more brands, get more AI usage, top up credits, more storage, buy more AI, credit pack]
plan: starter
updated: 2026-12-11
last_checked: 2026-12-11
owner: Cihan
app_version: 0.4.0
approved: true
sources: [web/src/components/settings/plan-add-ons-card.tsx, web/src/components/settings/plan-slots-section.tsx, web/src/lib/billing/slot-discount.ts, web/src/lib/actions/plan-add-ons.ts, web/src/components/settings/add-ons-card.tsx, web/src/components/ai-usage/get-more.tsx, web/src/lib/actions/add-ons.ts]
---

**Settings › Plans & billing** sells more for your plan, under **Add-ons**, the view after **Plans**. Links to add-ons from elsewhere in the app open it. On Growth, it adds slots, extra brands and AI usage top-ups, picked together and paid once. Enterprise buys the same slots, extra brands and AI usage top-ups, at the same prices; extra brands add to the brands your contract includes. A contract with unlimited brands isn't offered extra brands. **Add-ons** shows AI credit you have left and the packs you bought. Everything is paid with Stripe, added only after the payment goes through, and shown on your invoice.

## Slots

A slot tracks one prompt in one location on one platform, every day. Hover the **(i)** next to **Extra slots** to see this again. The plan summary shows the most answers a month your plan and slots give and the price of 1,000; the cart, the same for your pick. Your plan includes slots on its own platforms (Growth: 250 on each standard platform). The table lists them under **Included in your plan**, the rest under **Add a platform**. Click **+** or **−** to add or remove 100 slots.

Prices per 100 slots a month: $15 on the standard platforms, $45 on ChatGPT Ads and Meta AI, $60 on Perplexity, Claude, Grok and Microsoft Copilot. On a yearly plan, prices are yearly, with 2 months free. Add-ons follow your plan's billing period.

You can't go below the slots a platform uses: remove it from some prompts first.

## Meta AI slots

Meta AI is tracked as a signed-out visitor sees it, in every country but China and Russia. It gives no answer to some product prompts, such as "best running shoes": those show no Meta AI answer that day, and it isn't asked again.

## Volume discount

The more slots you add, the less each costs: 5% off the part of your monthly slots price above $500, 10% above $1,000, 15% above $2,000 and 20% above $4,000. A bar with marks at $500, $1k, $2k and $4k fills as you add slots, and a line says your discount and what to add for the next step; its **(i)** lists the steps. It applies to slots only; a plan discount code stays on your plan.

## Add more to your plan (Growth)

- **Extra tracking:** no longer sold; slots replace it. A workspace that has a tier keeps it, and can remove it.
- **Extra brands:** each with its own topics, competitors and white-label reports, at a monthly price per brand.
- **AI usage top-up:** one payment that adds AI usage, briefs and opportunities until your plan renews. It doesn't renew, and you can buy another any time.

On a yearly plan, slots and brands show yearly prices, with 2 months free.

## Review and pay

Pick what you want. The cart, **Your add-ons**, stays in view and shows what you pay today, also on the button, and marks your plan as already paid. Click **Review and pay**. The window shows your new slots and limits, the volume discount, what is **Due today** (the rest of this period for slots and brands, and a top-up in full) and your total from the next renewal. **Pay** charges the card on file once. The cart then says what was added, removed and charged, or why it failed, changing nothing. Payment not confirmed? Check **Invoices** before retrying. Fewer slots or brands leave a credit on later invoices. You can't go below what you use: pause prompts or remove brands first.

Only admins of an active Growth or Enterprise plan buy. In a free trial, start your plan first; if it is set to end, keep it first.

## AI credit packs (no longer sold)

AI credit packs have been replaced by AI usage top-ups. Packs you already bought stay valid until they expire, 12 months from the payment. Their credits are used only once the month's included AI usage is spent, the oldest pack first, so the monthly reset never wipes them. Usage on your own AI keys never touches them. The line **AI credit: … left · expires …** shows what is left and when the oldest pack ends.

## Storage packs

Your storage holds Chat's files and the images you upload or generate in the Content Editor. A storage pack adds a fixed amount of storage every month. It joins your plan's subscription: the rest of the current period is charged at once to the card on file, and it renews with your plan until it is removed. Storage packs need a plan billed monthly. They're sold in the **Get more** window, not in Billing.

## Get more from where a limit shows

You don't have to go to Billing: wherever a limit shows, **Get more AI credits** or **Get more storage** opens the same window. Without the new Chat, **Get more AI usage** on Growth goes to **Add more to your plan** in Billing. It is in the AI usage meter's popover, on the red banner once the month's AI usage is used up, on the Files page's storage meter and its **Storage is full** line, on an output Chat couldn't save to Files, and on an image upload refused because storage is full. When Chat stops at the AI limit, the window opens once by itself.

## What the Get more window shows

The window shows your plan and what the next plan would add, and where the limit stands (for example "AI usage this month: 100% · Growth · resets Nov 1" or "Storage 24.6 of 25 GB"). It has two tabs. On **AI credits**, Growth admins pick a top-up (+5x, +10x or +20x), click **Buy**, then **Pay** to charge the card on file at once; Starter is offered Growth. On **Storage**, pick a pack and click **Continue to payment**, as below.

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
