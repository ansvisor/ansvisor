---
title: Your first results after brand setup
route: /dashboard/insights
keywords: [first results, after onboarding, first run, first tracking, visibility zero, brand name prompts, tracking snippet]
synonyms: [no data yet, empty dashboard, why is my score zero, what happens next, how long until results]
plan: all
updated: 2026-12-08
last_checked: 2026-11-28
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/add-your-first-brand.mdx]
---
When you finish setting up a brand, the first round of questions to the AI engines starts on its own and Ansvisor opens on **Prompts › Tracked Prompts**, as it does each time you come back. On the cloud you start the free trial or buy a plan first, so the run starts as soon as setup ends. If your workspace set up its brand before choosing a plan, it starts after checkout instead. If you explore the sample brand, it opens there too, with sample data; once you pick a plan, you set up your own brand and its first run starts.

## How long the first run takes

The first run can take anywhere from a few minutes to one or two hours at busy times. **Visibility** shows that the first tracking is in progress, and fills in with your results as they come back.

You can leave the page: the run keeps going in the background. When your workspace's first results are ready, everyone in it gets one e-mail, **Your first results are ready**, where e-mail is set up, as on the cloud. It's sent once, not for every brand you add. If you get it, the brand's first Daily Pulse isn't sent to you as well: yours starts with the next one.

## Where results appear first

While you wait:

- **Visibility** fills in with your first results.
- **Citations** fills in with the addresses of the pages AI answers cite.
- **Prompt Suggestions**, on the **Prompts** page, offers prompt ideas to add to tracking.

## Add another brand

To add another brand, admins and managers pick **Add Brand** in the brand switcher. It walks through the same first five steps as your first brand: brand basics, region and language, topics, prompts and competitors. In the prompts step, tick the prompts you want to track: only ticked ones are saved. Its first run starts when you finish, and Ansvisor opens on the new brand's **Prompts › Tracked Prompts**, where the run's progress shows, even when your other brands already have answers. Your plan sets how many brands you can have.

## Add the tracking snippet

The optional tracking snippet fills **AI Referral Traffic**: real visits that arrive on your site from AI answer engines. On the cloud, setup ends with **Connect your site**, which offers it. Skipped it? It's the first step of **Finish setting up** on **Today**. You can also add it yourself:

1. Pick **AI Referral Traffic** in the sidebar. Until the snippet sends its first visit, the code is shown at the top of the page. After that, **Code** beside **Tracking snippet** in the **Data sources** strip shows it again.
2. Copy the snippet.
3. Paste it into the head section of your site's pages, just before the head closes. On WordPress, use a header injection plugin; on a static site, edit your template.

Once the snippet sends a visit, **Tracking snippet** in the **Data sources** strip shows it as active, with the time of the last visit.

## While the first tracking runs

The **Visibility** page says **First tracking in progress** at the top until its first results are in, or, for a run started in your browser, **Your first answers are arriving** with how many are in; its tabs and **Competitors** say the same where they have nothing to show yet. Above the **Tracked Prompts** table, a note says "Your first answers are arriving", with how many are in and about how long is left, and rows still without results say **Arriving now**. Everything fills in when tracking finishes. Meanwhile, check the prompts we track and do the set-up steps of **Finish setting up** on the Action Center's **Today** tab. When tracking finishes, the app says **Your first results are ready**.

## Visibility says No tracking data yet

On the cloud, Ansvisor asks your prompts once a day, so the first answers arrive within a day of adding prompts. There is nothing to run by hand. **Add prompts** opens **Prompts › Tracked Prompts**. If your plan's prompt locations are all in use, the page says how many prompts wait because the plan is full, and **See waiting prompts** opens them, so you can pause one you need less or raise your plan's limit.

A self-hosted install has **Run Prompts Now** instead, for admins and managers to start a run.

## My visibility score is 0

Probably nothing is broken. New, niche or B2B brands often start at 0 on most prompts. AI engines need either plenty of training data that mentions your brand, or live citations from trusted sources. The score stays at 0 only while both are missing, and that is exactly what working on your AI visibility changes.

## Prompts that include my brand name

Remove them. A question that asks about your brand by name almost always scores high, because the AI obviously talks about you when asked. Such prompts don't measure how AI engines discover you on their own, and they distort your averages. Keep your tracked prompts free of your brand name.

## Competitors I've never heard of

Unknown brands in AI answers are useful: they're the alternatives people see when you aren't cited. Add the most-mentioned ones to your competitors to track them properly.

## An AI platform is missing

Your plan sets which AI platforms your prompts are asked on. A self-hosted install runs every platform. On the cloud, some platforms come only with the higher plans.

## Add more topics and prompts later

You can add more at any time. On the **Topics** tab of the **Prompts** page, admins and managers add topics with **Add Topic** or from the **Topic Suggestions** card. **Prompt Suggestions** offers new prompts to track. New prompts run with the next daily run.
