---
title: Track conversions from AI visits
route: /dashboard/traffic
keywords: [conversions, ai visit conversions, typeform, calendly, hubspot forms, ga4 purchase events, woocommerce orders, embedded forms, signups from ai, consent, shopify pixel, ask chat, revenue from ai, which pages bring customers, revenue ledger, ai orders, ga4 key events, thank-you survey, test conversions, conversion tag status, thank-you pages, conversions without code, no-code conversions, empty revenue ledger, set up the revenue ledger, hide the revenue ledger setup, other ways, ai revenue on changed pages, revenue before and after a change]
synonyms: [count typeform submissions, count calendly bookings, orders without shopify, datalayer purchase, generate lead event, track leads from chatgpt, orders from ai, demo requests from ai, first touch, list of orders from ai, which change brought revenue, key events from ai in the ledger, how did you hear about us, post-purchase survey, is my conversion tracking working, test my tag, count a thank-you page, order confirmation page, track conversions without code, why is my revenue ledger empty, how do I fill the revenue ledger, bring back the ways to track revenue, did my change bring revenue, orders after a change]
plan: all
updated: 2026-12-28
last_checked: 2026-12-22
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/ai-traffic-analytics.mdx]
---
Google Analytics' key events say how many AI sessions converted. To see which pages AI visitors went through on the way to a signup, a demo form or an order, turn on conversions for the brand. The snippet then follows visitors who came from an AI assistant for 30 days, and credits each conversion to the assistant that first sent them.

## Turn conversions on

On the brand's **Tracking** tab in **Settings › Brands**, under **Conversions from AI visits**, tick **Track conversions from AI visits** and choose **Consent**:

- **Wait for the visitor's consent** (recommended): no journey is followed until your site says the visitor agreed. AI visits themselves are counted as before.
- **Don't wait: our own banner covers it**: only if your cookie banner already asks for analytics storage, or where no consent is needed.

Conversions are off by default, and only admins and managers can change them.

## Replace the tag

Under **Use this tag**, copy the tag with the copy button on its code, and use it in place of the one you have, on every page. The tag carries your choices, so after you change **Consent**, copy it again.

To turn conversions off, untick **Track conversions from AI visits** and put the tag without them back.

## Tell Ansvisor when a visitor agrees

With **Wait for the visitor's consent**, your cookie banner has to tell the snippet when the visitor agrees, and when they say no or take consent back. Google Consent Mode needs nothing more. A banner set up inside Google Tag Manager needs a tag there for agreeing and one for refusing.

The visitor has to agree on the page the AI assistant sent them to: agreeing on a later page doesn't bring the journey back.

## What counts as a conversion

- A form with an email field counts as a signup on its own, once per page load. Contact and newsletter forms count too, unless you give them their own goal. Login forms don't count, and nothing typed in a form is sent.
- A page people reach after a form or an order counts once it is under **Thank-you pages**, with no code.
- Purchases and leads your site already sends to Google Analytics, and Typeform, HubSpot and Calendly embeds, count on their own too.
- Anything else, such as a purchase with its amount on a site without them, needs a conversion call from your site's own code.
- On Shopify, orders come from a Customer events pixel. Copy it under **Shopify store** on the brand's **Tracking** tab in **Settings › Brands** and add it in Shopify admin as a custom pixel.

## Thank-you pages

With conversions on, **Thank-you pages** under **Conversions from AI visits** counts the page that opens after a form or an order, with no code. Type a part of its address, such as /thank-you, pick its goal and an optional fixed value with its currency, then choose **Add page**.

An AI visitor who opens a page whose address contains it counts as a conversion of that goal, once a day for each page. When your site itself counts a form or order of theirs within about 30 minutes, that counts instead, whatever the page's goal: one lead, once.

A page you add or change also counts the last 30 days, except a part after ?, which counts from then on. Orders get no amount unless you set a fixed value; the ledger shows them as **Thank-you page**. A brand has up to 20; admins and managers change them.

## Store events and embedded forms

With conversions on, the tag also counts what your site already reports, with no code:

- A **purchase** event your site sends to Google Analytics or Tag Manager counts as an order with its amount and currency, on WooCommerce and other stores, when it carries its transaction ID. It counts once, even when the confirmation page is reloaded.
- A **generate_lead** event counts as a form.
- A Typeform or HubSpot form sent counts as a signup, and a Calendly meeting booked as a demo.

Your own conversion call, a form the tag caught or the Shopify pixel wins, so the same order or form never counts twice. Only the order's scrambled ID, amount and currency are kept: never the items, a name or what was typed. **Store events and embedded forms**, under **Conversions from AI visits**, says how to give an embed another goal or leave it out.

## Check that it works

With conversions on, three lines at the top of **Conversions from AI visits** say whether they work:

- **Tag on your site**: when Ansvisor last heard from the tag with conversions. **Not seen yet** means your pages may still have the old tag: replace it, then run a test.
- **Last conversion**: the latest one from an AI visit, with its goal, page and AI assistant, and how many came in the last 30 days.
- **Test**: **Test** opens your site in a new tab as if an AI assistant had sent you. Send a form or an embedded form, or open your thank-you page there, then come back: the test conversion shows for 24 hours.

A test is never counted as a visit or a conversion. Consent works as usual, so agree on your cookie banner first. Shopify pixel orders can't be tested this way.

## Where you see the results

The Content Editor shows what came of it: the **Live page** tab for each page, and the **From AI visits** line on the Content **Plan** for the whole site.

On **AI Traffic**'s **Overview** tab, the first card and **Revenue from AI** under it show them too. Orders with a value, from your site or the Shopify pixel, appear as **AI revenue**, live, each currency on its own, when Google Analytics has no purchase revenue; next to Google Analytics revenue they're a line of their own, never added in. Without orders, sign-ups and forms appear as **Demand from AI**, by type.

Every order, form and deal is listed on the **Revenue ledger** tab. From it, **Today** says what AI brought yesterday, and the Monday summary e-mail what it brought last week.

## The Revenue ledger

The **Revenue ledger** tab of **AI Traffic** opens with what AI visitors brought in the range, on every plan:

- A sentence that sums it up, with **Ask why in Chat**.
- **AI orders**, each currency on its own, and **Leads** by type, with their top page; a store sees **Forms** instead. **Sales deals** need HubSpot connected.
- A strip from your AI visibility score to AI visits, leads, orders and order revenue.
- The ledger: every record under its day, newest first, with the day's order total. **Change** shows the last change shipped on that page before it, with its action and proof: **Proven**, **Measuring** or **No meaningful change**. It isn't necessarily the cause.

Filter it by kind, lead type or AI source. Its Excel and CSV buttons export every record, and so does the page's **Export**.

**Where AI visitors convert** and the AI-sourced pipeline stay below it.

## Leads without a CRM

You don't need HubSpot or another tool to count leads. A lead is a form sent, a meeting booked or a thank-you page reached by an AI visitor, each counted once. It isn't a deal: whether it was won, and for how much, only a CRM knows.

While the card is empty, it shows the next step:

1. **Show code**: put the tracking snippet on your site.
2. **Turn on**: turn conversions on, then put the new tag on your site.
3. **Add a page**: list the page that opens after a form, such as /thank-you.

**Other ways** lists the rest: Google Analytics, forms, Shopify and HubSpot. Google Analytics' key events show as **Key events**, not leads, as Ansvisor gets their number but not what they were.

## How the ledger counts

- Currencies are never added together, and orders are never added to deals.
- An order is counted once. Google Analytics' purchases from AI sessions appear, one row per day, AI platform and landing page, only when the tracking snippet and the Shopify pixel counted no order with a value in the range. Orders without an amount are then left out.
- A form is counted once too: Google Analytics' key events appear only when the snippet and the pixel counted no conversion at all in the range.
- **Not measured** isn't a zero: conversions are off.
- Open deals' amounts are gray: they aren't revenue yet.
- A column no record fills is left out, and a line under the table says what would fill it.
- The list holds the newest 500 records; the counts cover them all. Choose a shorter range to see older ones.

## AI revenue on changed pages

Under the ledger, **AI revenue on changed pages** lists each change shipped in the last 90 days whose page had AI orders, forms or deals. A row shows the change with its action and page, its proof (**Proven** with its confidence, **Measuring** with the day of its verdict, or **No meaningful change**), and what AI visits to that page brought in the **Previous 30 days** and the **Next 30 days**. Until 30 days have passed, it says the days so far.

Orders, forms, won deals and open deals each have their own line, and every currency its own amount: nothing is added together. The card doesn't follow the page's range. The proof is about visibility; the revenue is only shown beside it, since seasons, campaigns and prices move it too. Without such a change, there's no card.

## When the ledger is empty

With nothing in the range, the **Revenue ledger** tab lists the ways to fill it, the two with no code first:

- **Google Analytics key events**: connect Google Analytics, with sign-ups or purchases marked as key events.
- **Thank-you page**: add the page that opens after a form or an order. It needs conversions on.
- **Forms and the conversion call**: turn conversions on and put the new tag on your site.
- **Shopify orders**: add the Shopify pixel in Shopify admin as a custom pixel.

**HubSpot deals** (Growth plan or above), and a way your plan or server doesn't offer, wait under **Other ways**: click it to open them. Each way shows its state (**Set up**, **Waiting** or **Not set up**) and a button to where it's set up. Admins and managers get the buttons. One way is enough: more than one never counts the same customer twice.

## Once a way is set up

The card then opens as one line, such as **Revenue ledger set up: Google Analytics key events · Other ways (4)**. Click it to see the ways set up, with the others under **Other ways**.

To hide the card, click **×**. It stays hidden for you on that brand, on every device. To bring it back, open the **…** menu beside **Export** on the **Revenue ledger** tab and choose **Show ways to track revenue**.

## Google Analytics key events in the ledger

With Google Analytics connected, the ledger also lists its key events from AI sessions, with nothing to set up: one row per day, AI platform and landing page, such as **GA4 · 2 key events**, without an amount. **Page not named** means Google Analytics recorded no landing page. The count leaves purchases out: Google Analytics counts a purchase as a key event, and purchases have rows of their own.

They're listed only when the tracking snippet and the Shopify pixel counted no conversion at all in the range, so the same form is never counted twice. The **Forms** card then counts them and says they're Google Analytics key events, and the **Forms** filter shows them.

## Thank-you survey

Visitors an AI assistant sent without a click don't look like AI. To see them, tick **Thank-you survey** under **Conversions from AI visits**, then copy the tag under **Use this tag** again: the survey needs its data-s="1". After an order or a form, a small card asks "How did you hear about us?" in the page's language, at most once in 90 days per browser. Visitors can skip or close it; it doesn't name Ansvisor.

**Revenue ledger** ends with **By the survey**: each answer's share, how many named an AI assistant, and how many of those came without a click.

Only the answer, the conversion's goal, value and page, and whether the visitor came from AI are kept: never a name, an email, an IP address or what a form said. Shopify pixel orders get no card. Admins and managers turn the survey on; it's off by default.

## Ask Chat

Chat answers which pages and AI assistants bring sign-ups, forms, orders, bookings and revenue, and how many of each. It reads the conversions above, by assistant, landing page and type, with each currency's revenue on its own. With Google Analytics connected, it adds **Top converting pages from AI**; with HubSpot, the AI-sourced pipeline.

Chat first checks what is set up. Where something isn't, it says **Not measured** and gives the step and the page where an admin or manager sets it up: the tracking snippet, conversions, the conversion call or Shopify pixel for orders, Google Analytics or HubSpot. With nothing measuring customers, it names the no-code ways first: Google Analytics or a thank-you page.

Asked which prompts bring customers, Chat lists the prompts whose answers cite pages that converted. It labels this an association, not a measurement: AI assistants don't pass on the question.

## What it can't see

- Visitors who refuse cookies, or who agree only after leaving the page the AI assistant sent them to.
- AI visits that arrive without a referrer: they count as Direct.
- Google's AI Overviews and AI Mode.
- Journeys from one subdomain to another.
- Forms inside an embedded widget other than Typeform, HubSpot or Calendly, forms sent from a script, and posts without a form. These need a conversion call from your site's code.
- Conversions after the browser has cleared the visitor's id, as Safari can after about a week without a visit to your site.
