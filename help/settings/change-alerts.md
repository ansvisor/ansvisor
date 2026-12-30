---
title: Change alerts
route: /dashboard/settings/notifications
keywords: [change alerts, see why, compare a competitor, took your place, changed prompt list, same prompts compared, changes in the weekly summary, sharp change, sudden drop, visibility drop, competitor jump, share of voice drop, negative sentiment rise, alert thresholds]
synonyms: [tell me when visibility drops, competitor alert, ranking drop e-mail, anomaly alert, sudden change warning]
plan: starter
updated: 2026-12-29
last_checked: 2026-12-29
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/messages/en.json, web/src/lib/mcp/why-alert.ts, web/src/lib/chat/why/change.ts, web/src/components/chat/run/why-change.tsx, web/src/components/settings/change-alerts-card.tsx, web/src/app/[locale]/(dashboard)/dashboard/(brand-visibility)/insights/_change-alerts.tsx, web/src/lib/change-alerts.ts, server/src/lib/notifications/change-alerts.js, server/src/lib/notifications/change-alerts-send.js, server/src/lib/notifications/change-alerts-email.js, server/src/lib/notifications/change-alerts-summary.js, server/messages/en.json]
---

Change alerts tell a brand's team when its numbers, or a competitor's, move sharply on an AI platform. They are on for every brand with suggested thresholds. Admins and Managers change them in **Settings › Notifications**, under **Change alerts**.

## How a change is found

Once a day, after the brand's last run, Ansvisor compares each AI platform on its own. It looks at the last 3 days and the last 7 days, each against the 28 days before, so one odd day never alerts. It compares like for like: only prompts asked in both periods, on the same platform and in the same location, count, each with the same weight in both. Adding, pausing or moving prompts to weekly is therefore not shown as a change. A new prompt joins once it was asked on 3 days of the 28. A platform with fewer than 10 such prompts, or a window with fewer answers than you set, is not compared. Your visibility score on **Overview** still counts every prompt. The same move is not told again for 7 days.

## Set the thresholds

Each brand has a switch and five metrics: **Visibility score**, **Share of voice**, **Negative sentiment**, **Average position** and **Citation share**. Untick a metric to turn it off, or type how far it must move. **Watch competitors too** adds your tracked competitors' visibility, share of voice and citation share. Press **Save**; **Reset to defaults** puts the suggested values back.

## Who hears it

The e-mail is **Change alerts** under **Brand Visibility** in **Your e-mails**. It's off for everyone, Admins included, until they turn it on (since 25 December 2026; choices saved before are kept). It comes at most once a day per brand, counts the changes up and down, and lists each with its numbers. To send changes to a workflow tool, tick **Change alert detected** in **Content › Webhook Settings**.

## Where changes show

**Visibility › Overview** lists the week's changes in its **Highlights** card, under the summary line. The heading counts them, with a competitor that passed you, for example **3 up · 19 down**: up is good news for you, such as a competitor losing ground. The best rise comes first and the biggest fall under it. With no rise, the first line names the platform that held steadiest, for example **Held at 18/100 on ChatGPT**. A change that is bad news for you gets **See why**; the others keep **See answers** or **Compare**. **×** hides a line for a week; **Hide all for a week** hides every line. **Show 1 more up · 18 more down** lists the rest; **Show fewer** folds it back. The e-mail and the weekly and monthly summaries also put the best rise and the biggest fall first. Ansvisor suggests no task from these changes: check the answers first.

## See why and Compare

**See why** puts a question about that one change in Chat. Chips above the box carry its days and its AI platform instead of the page's; the page's filters stay as they are. Click **×** on a chip to leave it out. Once sent, the next question uses the page's dates and filters again.

The answer's card shows the same values as the line, for your brand or the competitor. It lists the prompts where the number moved most, where a competitor took your place (or was cited instead), and pages cited now that weren't before. Click **Answer** to read one. When the prompt list changed and the same prompts barely moved, it says so first. An older change may have counted every prompt; the card then shows both counts.

**Compare** opens **Competitors** at that competitor's comparison, on the change's own days. It covers every platform.
