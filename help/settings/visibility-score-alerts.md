---
title: Visibility score alerts
route: /dashboard/settings/notifications
keywords: [visibility score alert, score threshold, alert line, threshold alert, score below, score fell, agency alerts, brand alert]
synonyms: [tell me when the score drops, low score e-mail, score alarm, visibility warning, minimum score]
plan: all
updated: 2026-12-25
last_checked: 2026-12-10
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/messages/en.json, web/src/components/settings/visibility-alerts-card.tsx, web/src/lib/visibility-alerts.ts, server/src/lib/notifications/visibility-threshold.js, server/messages/en.json]
---
A Visibility score alert tells a brand's team when the brand's Visibility score falls below a line you choose, so you don't have to open every brand each morning. Admins and Managers set the line in **Settings › Notifications**, under **Visibility score alerts**.

## Set a line

Each brand you can open has its own row. Type a whole number from 1 to 100 in **Alert below** and press **Save**. **Remove** takes the alert away; an empty box means no alert.

Once a day, Ansvisor works out the brand's Visibility score over the last seven days, the same score Brand Visibility and Portfolio show. The row then says when it was last checked and the score it found. No new answers are collected for it, and it costs nothing.

## When the e-mail comes

When the score falls below the line, everyone who can open the brand gets one e-mail with the score, the line and a button to **Brand Visibility**. It comes once: nothing more while the score stays below. Once the score is back at the line or above, the alert is armed again, and the next fall sends a new e-mail.

Saving a new line arms it again too: if the score is already below it, the e-mail goes at the next daily check. Weeks with no answers change nothing.

## Turn it off for yourself

The e-mail is **Visibility score alert** under **Brand Visibility** in **Your e-mails**. It's off for everyone until they turn it on, for all their brands or one brand (since 25 December 2026; choices saved before are kept). Your choice never changes the line for the rest of the team.
