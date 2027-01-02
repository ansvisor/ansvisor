---
title: Your first week
route: /dashboard/prompts/suggestions
keywords: [questions are being asked now, first ranking, first week, first week bar, next step, 7 day plan, add my list, own prompt list, guided start, onboarding guide, show me, skip the guide, first steps, try chat, arrange the menu, hide menu pages, first results are ready, take the tour, product tour, quick tour, tour again, restart the tour, i'll look around]
synonyms: [show me around, walkthrough, tutorial, onboarding tour]
plan: starter
updated: 2027-01-02
last_checked: 2027-01-02
owner: Cihan
app_version: 0.5.0
approved: true
sources: [web/src/lib/onboarding/first-week.ts, web/src/components/onboarding-guide/first-week.tsx, web/src/lib/onboarding/guide.ts, web/src/components/onboarding-guide/onboarding-guide.tsx, web/src/components/onboarding-guide/guide-windows.tsx]
---

A new brand's first seven days are twelve small steps in a bar at the top of every page: **Tracked**, **Suggestions**, **Keywords**, **Overview**, **Explore**, **Content**, **Audit**, **Connect**, **Chat**, **Your menu**, **Plan** and **Team**. The next step is marked, and **Continue** takes you to it. A step that is done shows only its tick, and the ones that don't fit are under **More**. Right after setup, **Tracked** opens with the first step's cards.

## How a step works

On each step's page, one real button is lit at a time, with a short card beside it. Press the button and the next one lights up. **Next** and **Back** on the card move between them; **Next** may open a window for you, but tracks, writes or audits nothing by itself. **Close** puts the cards away and keeps the bar; press the step in the bar to see them again. **Next step** goes on, also when a step isn't finished.

## Tracked, Suggestions and Keywords

**Tracked** shows the prompts from setup while AI is asked them. When the first answer is in, the card opens it with you.

**Suggestions** has more questions: setup's 25 count already, and the bar under the list goes on to 50, or as many as your plan tracks. Press **+** on those that fit you, or **Pick the rest for me**. AI is asked each one right away.

**Keywords** is optional: type or paste one keyword per line, press **Group keywords**, then have prompts written. No list? Press *I have no list, go to the next step*. Once your 50 are picked, both steps are ticked by themselves.

## Content and Audit

**Content** starts at **New opportunities**, then asks you to open an opportunity. In its panel you see **Build brief**, the menu that sends it to your own system by webhook, and **Write this**.

**Audit** starts at the address field: enter a page and press **Run Audit**. Next come the result's score and what to fix, then how to tick many pages and audit them together. With no result yet, or when the page can't be read, you see one marked **Example**.

## Explore, Connect, Plan and Team

**Explore** opens **Find New Prompts**, where you pick the questions ChatGPT itself searched or suggested, then press **+** on one.

**Connect** shows the cards for Search Console, Google Analytics and the product catalog, and the page with the AI traffic code. Leave out what you don't use and go on with **Next step**.

**Plan** shows what you have used and the plans side by side. **Team** opens the invitation, where you pick a role and the brands a person sees.

## If you already have a prompt list

Over your first suggestions, **Add my list** opens **Add prompt** on **Bulk import**. Paste one prompt per line or upload an Excel or CSV file. They count toward your first 50.

## Chat and Your menu

**Chat** opens **Ask Ansvisor** beside the page. Press a ready question or write your own, send it, and read the answer. Sending a question uses a little of your plan's AI; **Skip** goes on without asking. Then the icon at the top of the left menu opens Chat mode, a full page with all your chats and agents, and the one beside it brings your pages back.

**Your menu** opens the editing of the left menu. Press the eye beside a page to hide it, or drag the grip to move it, then press **Done**. Only your own menu changes. Happy with it? Press **It's fine as it is**.

Both are yours alone: a teammate's doesn't tick them, and once done in a browser they stay ticked there for your other brands.

## How steps are ticked

A step is ticked once your brand's data shows it, wherever and by whomever on your team it was done. **Content** needs a page improved, a new page written and one FAQ. **Connect** needs Search Console, Google Analytics, the AI traffic code and, for a store, the product catalog. **Tracked** and **Overview** are ticked once you have been through their cards.

## When every step is done

The bar shows **Finish**. Admins also get **Settings for your team** beside it: a short, optional list in the **Guide**, from inviting teammates to menu access and Slack. It stays there after the bar is gone.

## Who sees it

Admins and Managers see the bar. It stays away while you add another brand. **Plan** and **Team** are for Admins. Seven days after the brand was added, the bar goes away by itself.

## Hide it or bring it back

The bar's **×** hides it in this browser. To bring it back, open **Guide** in the menu and press **Take the tour**.

## The tour of an older brand

After the first week, and for people who can't add prompts, **Take the tour** shows short cards instead: where prompts are tracked, your place in AI answers, the full answers, what each **Visibility** tab shows, and where the work is done. **Next** and **Back** move between them, **Skip** puts them away.
