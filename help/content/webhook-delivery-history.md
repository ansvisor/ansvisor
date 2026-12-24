---
title: See webhook deliveries and resend one
route: /dashboard/content
keywords: [webhook history, delivery history, resend webhook, failed webhook, webhook status]
synonyms: [webhook log, retry webhook, send webhook again, webhook failed]
plan: all
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [docs/api-reference/webhooks.mdx]
---
**Delivery history** shows what Ansvisor sent to a brand's webhook and how it was answered, so you can tell when a delivery failed and send it again.

## Open the delivery history

Open **Content** for the brand and choose **Webhook Settings**, the settings icon at the right of Content's tabs. Switch to the **Delivery history** tab. It lists the latest 20 deliveries of Daily Pulse updates, **Tracking data ready**, Action Center tasks and content opportunities, newest first, with the event, the answer's status code, when it was sent and how long it took. Deliveries are kept for 30 days. Pages sent to your CMS are listed in the **Library**, and **Test Webhook** is not recorded.

## Read one delivery

Select a delivery to see what was sent and what came back: the address it went to, the headers (the secret key is hidden), the data sent, and the start of the answer, or why no answer arrived, such as a timeout. A delivery too large to keep shows no data and can't be resent.

## Resend a delivery

Choose **Resend** on a failed delivery, or in one delivery's details. Ansvisor sends the same data again, with the same headers and current secret key, to the webhook address you saved, and adds the new delivery to the list. Only admins and managers can resend, and only while the webhook is on. Every delivery carries a delivery ID that stays the same when it is resent, so your workflow can skip one it already handled.
