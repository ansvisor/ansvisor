---
title: Add your first brand
route: /dashboard/brands/new
keywords: [copy setup, copy a brand, same settings as another brand, brand template, two step setup, short setup, see your prompt ideas, first questions, pick questions, start picking, compare page, skip import, bring prompts, another tool, switch tools, import during setup, back to topics, funnel stage, tofu, mofu, bofu, learn compare choose, prompt bar, prompt count, prompts left, setup bar, start here, answers a day, continue button, back button, setup steps, step names, where am i in setup, what the trial includes, trial limits during setup, plan badge, add brand, first paid month, trial discount, product feed during setup, select all prompts, onboarding, setup wizard, first brand, brand setup, target market, free trial, plan already active, how do you want to start, sample brand, tracking snippet after setup, trial starts by itself, demo without signing up, public demo]
synonyms: [get started, create a brand, set up my account, onboard, add another brand, set up a brand after buying, start the free trial, explore the demo, does setup ask for the tracking code, connect your site, brand limit, plan's brands are full]
plan: all
updated: 2026-12-30
last_checked: 2026-12-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/add-your-first-brand.mdx, server/src/routes/topics.js, web/src/hooks/use-explore-demo.ts, web/src/components/billing/demo-banner.tsx, web/src/lib/public-demo/snapshot.ts]
---
When you start with Ansvisor, a setup wizard walks you through your first brand. It takes a few minutes, and you need your brand's website. On the cloud, the free trial usually starts by itself; otherwise you first choose how to start: the free trial, a plan, or the sample brand. The setup itself has two or four steps: **Brand** and **Competitors**, or **Brand**, **Topics**, **Prompts** and **Competitors**. The top of the card names the step you're on and the next one, with a thin line that fills as you go. A bar stays at the bottom of the card on every step: **Back** on the left, the step's main button, such as **Continue**, on the right. A longer step scrolls above it. From the second step on, your progress is saved as you go, so if you leave, you pick up where you stopped.

## Setup in two steps

Some workspaces, and every self-hosted install, set up in two steps:

1. **Brand**: name, website, target country and target language.
2. **Competitors**: tick the rivals to compare with, or add your own.

Topics are chosen from your site meanwhile; change them any time in **Prompts › Topics**. If none can be found, the longer setup asks for them.

**See your prompt ideas** opens **Prompt Suggestions**, where up to 100 questions your buyers ask AI are written, in about a minute. A short window shows your first week; **Start day 1** opens its first step. Add a question with **+**. Tracking starts within a minute of your first picks, and the answers arrive within minutes. On your first day, prompts you add later are asked the same way; after that, new prompts wait for the nightly run.

Bringing prompts from another tool? Use **Import** on **Tracked Prompts**.

## On the cloud: the trial starts by itself

When the free trial starts without a card, you don't choose anything first. After you sign up, **Starting your free trial…** shows for a few seconds, then the setup steps open. The trial is Growth's: it also tracks Google AI Overviews. You pick a plan later, with **Start your plan** in the band at the top, or when the trial ends.

If the trial needs a card that day, or your workspace already had one, the choice below opens instead.

## On the cloud: choose how to start

The first screen, **How do you want to start?**, opens on the free trial. You can pick **Monthly** or **Yearly** instead. **Monthly** shows the first-month offer, such as **50% off 1st month**; a line on each trial card switches to it.

- **Start 7-day free trial** opens checkout. Nothing is charged until it ends; cancel any time. Only a first subscription gets a trial.
- **Buy now**, or a plan without a trial, starts the plan the same day.

After checkout, the setup steps open; your brand's first run starts when you finish, or with your first picked prompts in the two-step setup.

A self-hosted install has no such screen.

## The first-month offer, with the trial too

While the first-month offer is on, your first paid month is 50% off either way, then the plan's usual price each month:

- With **Buy now** on **Monthly**, you pay the offer price today: $24.50 for Starter, $124.50 for Growth.
- With the free trial, nothing is due today. The trial's card shows the offer, such as **Free until Dec 8, then $24.50 for your first month (SAVE50), then $49/month**, and the offer is charged when the trial ends.

Stripe's checkout page for the trial shows the plan's usual price; the offer is added to your subscription right after.

## Look around before you sign up

On the cloud, anyone can open the demo at **app.ansvisor.com/demo**: no account, no card. It shows a made-up brand, Brewline Coffee, on five pages: **Visibility**, **Prompts**, **Competitors**, **Citations** and **Action Center**. You can switch between **24h**, **7d** and **30d**, and between light and dark.

Pages with a lock, and buttons such as **Add prompt** or **Export**, open a small window instead: **Start free** takes you to sign-up, **Keep looking** goes back to the demo. Nothing you do there is saved.

After you sign up, the sample brand below opens more pages.

## Explore the sample brand

Not ready to add a card? Under the plans, select **Explore a sample brand first →**. It's sample data: every page opens, but nothing runs or changes. If it doesn't open after it's prepared, **Open the demo** loads it again.

On the sample brand, a dark band across the top, with a gold dot like ansvisor.com's, says it's sample data and shows your offer, such as **7 days free · then 50% off your first month**. Its button, **Start free trial**, **Get 50% off** or **See plans**, opens the plans; picking one sets up your own brand. With a plan active, it takes you back to your own brand instead.

## The preview behind the steps

Behind the setup card, a blurred preview of your dashboard fills in as you go: your brand, topics and competitors. It has the same menu and page layout as the app. In its menu, **Prompts** is marked the same way as the page you're on in the real menu. That's where the wizard takes you when you finish.

## Step 1: Brand basics

**Set up your brand** asks for five things. The first one still empty says **Start here**:

- **Brand name**: exactly how the brand is named in the wild, not an abbreviation. Mention detection ignores upper and lower case.
- **Website**: your main domain, such as example.com; the https part is already filled in. It's used to recognize citations of your site and to suggest competitors.
- **Target Country** and **Target Language**: where your customers are and the language they ask AI in, not the language of your screens. The **(i)** beside each says so; see below.
- **Describe your brand** (optional, but recommended): one to three sentences on your industry and your audience. It helps Ansvisor suggest better topics, prompts and competitors.

There's no separate industry field: put your industry in the description.

## Your market: country and language

Under the website, pick the country and language your audience uses. Both lists can be searched. For the United States you can also pick a state, which localizes AI answers to it; leave it empty for nationwide results.

It follows your website's ending: a .com.tr site picks Türkiye and Turkish; for .com it reads your home page's language, and keeps the United States and English when it can't tell. Picking a country brings its main language; one you pick yourself stays.

Your choice decides:

- the language your topics and prompts are written and asked in: pick the one your customers use with AI;
- the location your prompts are asked from;
- the competitors suggested on the last step.

Changed after going **Back**, the brand is updated too, and topics are suggested again. You can track prompts in more locations later.

## The bar under each step

The middle of the bar sums up the step you're on:

- On **Brand**, why **Continue** waits, such as **Add your brand name and website to continue**, then **Ready: next, pick your topics**.
- On **Topics**, how many you picked, such as **5 of 10 topics selected**.
- On **Prompts**, your ticked prompts against your plan's room, such as **15 of 50 prompts ticked**, and how many AI platforms ask them. The **(i)** beside it names the platforms and the answers a day they make, such as **15 prompts × 3 platforms: 45 answers a day**.
- On **Competitors**, how many you picked; the **(i)** says when tracking starts.

What topics and prompts are sits behind the **(i)** beside the Topics title.

## Step 2: Topics

On **Find the topics your customers ask AI about**, Ansvisor uses your brand details and an AI model to suggest six topics: themes your customers care about. Grey rows hold their place while it looks. All six come checked.

Uncheck any that don't apply. Add your own with **+**, up to 10 topics; one still in the field goes along when you continue. **Continue with 6 topics** moves on.

Topics are short categories of one to three words, such as **Running shoes**. For an online store, at least a third are product categories it sells. With **Add Brand**, two of each topic's five prompts are buying questions whose answers compare brands.

With six topics, each starts with three of the 18 prompts ticked in the next step, enough to read how it does. Add more only for themes that matter to you: too many is noisy.

## Coming from another tool

On **Topics**, click **Upload** beside **Coming from another tool?** to bring your prompts and competitors from the tool you use today. Upload the CSV or Excel file you exported there, up to 500 rows, and check what each column holds.

The file's topics come ticked, and other suggestions wait unticked. Its prompts are on the next step, marked **Your file**, and its competitors on the last one. Prompts without a topic go under **Imported**. Nothing is saved until you continue from those steps. Past scores aren't brought: each tool counts differently.

## Coming from one of our compare pages

If you signed up from an Ansvisor compare page, setup already knows your tool. **Brand** comes first, then **Bring your prompts from** your tool opens by itself, with the tool picked. Upload your file and click **Add**, or click **Skip** to go on to **Topics**. You can still bring the file there later, with **Upload**.

When Ansvisor doesn't know your tool's file, it matches the columns by their names, and you check them. If you were invited to a workspace, or your setup is done, you don't see this step.

## Step 3: Prompts

On **What do your customers ask AI?**, Ansvisor writes five starter prompts for each topic you chose: real questions a potential customer would ask an AI engine. They come as a checklist, up to 18 ticked, within your plan's room:

- untick the ones that don't fit; only ticked prompts are saved;
- remove a whole topic from its **…** menu with **Remove topic**;
- add your own under each topic; they come ticked.

Tick more than your plan has room for, and the rest are saved as waiting: not tracked until you pause a prompt or raise your limit. Once tracking starts, the prompts are asked daily, on every AI platform your plan allows.

Keep prompts free of your brand name. A question about your brand by name almost always scores high, because the AI talks about you when asked, so it doesn't measure how AI engines find you on their own.

## Going back to Topics

Go **Back** from Prompts to Topics, and the prompts you have stay, with your ticks and the ones you added. **Continue** then writes new prompts only for a topic you added, and drops those of a topic you unchecked.

## Prompts for every step before people buy

Each topic's prompts are written for the three steps people take before they buy, as the **Funnel stage** filter on **Visibility** names them:

- **Learn · TOFU**: people learning about a need.
- **Compare · MOFU**: people comparing options.
- **Choose · BOFU**: people ready to pick one.

Each prompt shows its stage beside it. Above the list, a sentence introduces the three, shown together on the line under it, with what they mean behind the **(i)**. Of a topic's five prompts, one asks to learn, two compare and two choose. The first three are one of each, so the prompts ticked at first cover every stage. A prompt you type in yourself has no stage.

## Your prompt count

The bar under the prompt list counts your ticked prompts against your plan's room, such as **12 of 50 prompts ticked**. The count turns amber once you tick more than there is room for, and a note above the list says how many will be saved as waiting. With **Add Brand**, a line above the list counts them instead, such as **12 of 20 prompts ticked**. The button at the bottom right says how many prompts you go on with, such as **Continue with 12 prompts**.

## Tick or untick every prompt at once

When you add a brand with **Add Brand**, **Select all** and **Clear** above the prompt list tick or untick every prompt. Each topic has its own **Select all** and **Clear** beside its count, so you don't have to open it first.

**Select all** ticks only as many prompts as your plan has room for, a topic at a time, and says how many that is. Tick more by hand, and the rest are saved as waiting.

## Step 4: Competitors

On **Who do you want to beat in AI answers?**, Ansvisor suggests competitors for your brand: the best-known brands of your category and your local rivals. It starts looking when you leave **Brand**, beside your topics, so they're usually ready here, with a green line saying how many it found. Otherwise grey rows hold the list's place. Uncheck or remove any that aren't comparable. Add your own with a name, as AI answers write it, and a domain.

Select at least one competitor to continue. **Start tracking with N competitors** finishes the brand and starts its first run. The **(i)** in the bar says your plan, or free trial, is active: the first answers arrive within minutes.

If your site looks like an online store, Ansvisor turns on Product Visibility for the brand and says so on this step. You can turn it off in the brand settings.

## Online stores: your product feed

When you add a brand with **Add Brand** and its site looks like an online store, an optional step, **Your product feed**, follows the competitors; the competitors step's button says **Continue** instead.

Paste your product feed's URL, such as a Google product feed (XML) or your store's CSV export, and select **Add feed & start tracking**. The feed is added to the brand's product catalog and read right away, then every day, so your prices, stock and products can show in AI shopping answers from the first run. **Skip & start tracking** finishes without one; you can add it later in **Settings › Integrations › Product catalog**.

## The AI Traffic snippet comes later

Setup never asks you to add code to your site. Once you've seen your first results and want to measure the visits AI assistants send you, add your brand's AI Traffic snippet: one line for your site's head. Without it, AI Traffic shows no AI visits, conversions or revenue; everything else works.

You'll find it among the **Setup** steps of your **Playbook** in the Action Center, on **AI Traffic & Revenue** in the sidebar, and in **Settings › Brands**, on your brand's **Tracking** tab. Someone else edits your site? **Email this to my developer** on **AI Traffic & Revenue** opens your email app with the snippet and the steps.

## Set up your brand with a plan active

Whenever your workspace has an active plan or free trial but no brand of its own, admins and managers go straight to the setup wizard when they open Ansvisor: after checkout on the first screen, after buying from the sample brand, or once the only brand was deleted. On the last step, **Start tracking with N competitors** finishes the brand, fits its prompts to your plan and starts its first run at once, then opens **Prompts › Tracked Prompts** with the run's progress. If you leave part-way, you pick up where you stopped. If the trial is canceled, the plan ends or a payment fails before you finish, Ansvisor opens read-only instead, so you can choose a plan in Billing.


## Your plan during setup

The card's top right shows the plan you set up on: **7-day free trial**, or its name, such as **Growth plan**. On a free trial without a card, click **7-day free trial**, or the (i) in it, to see its limits, such as 50 prompts and 1 brand. Admins who want to change or cancel the plan first use **Manage your plan**, under the plan or among those limits: it opens Billing, and setup waits for half an hour. **Sign out** is in the page's top-right corner.
## A brand set up before choosing a plan

If your workspace set up its brand before choosing a plan, the plan step comes after the competitors. **Continue with N competitors** saves the brand and opens **Choose how to start**, with the same choices; tracking starts when you start the free trial or buy a plan. There, **Explore a sample brand first →** under the plans keeps your brand saved until you pick a plan.

## Add another brand later

To add another brand, admins and managers pick **Add Brand** in the brand switcher. It walks through the same four steps, named in the same tabs; for an online store, **Product feed** is a fifth. Your plan sets how many brands you can have.

When your plan's brands are all in use, **Add Brand** says so before the setup opens: **Your plan's brands are full**, with how many brands your plan includes. On Growth, **Add a brand to your plan** opens the add-ons in Billing; on other plans, **Upgrade plan** opens Billing. Deleting a brand also makes room. The **Brands** page shows the same choice in place of **Add Brand**.

Admins and managers can open the demo brand any time from the brand menu: **Show the demo brand**, also in a workspace that never had one. It doesn't count as one of your brands.

## Copy the setup of another brand

With **Add Brand**, **Copy the setup of** at the top starts the new brand from one of your other brands. Pick one, then tick what to take: topics, competitors, platforms and countries, content rules, alerts and table columns. **Prompts** is off at first.

The next steps open filled in. The old brand's name and website are replaced with the new one's, and **Was:** shows what changed. The page says how many prompts fit your plan, and ticks those. A copied prompt takes one place for each country, or one in a pitch project, which tracks its own country only. Nothing is tracked before you finish.

A competitor that is the new brand itself is left out. Connections, keys, brand facts, results, content and members are never copied, and the brand you copy from doesn't change. Prompts stay in the language they were written in.
