# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **AI Traffic & Revenue opens on 30 days, and Google Search never shows less than 28.** Google reports about two days late, so 24h and 7d were nearly empty there: the tab, its exports and the untracked count in Key figures read the last 28 reported days and say so. **Untracked Google searches** leaves out searches that are only the brand's own name
- **Your own keywords, checked before anything is written.** The keyword import is now **Your own keywords…** in Find New Prompts, and **Use my keywords** on an empty Suggestions list. It groups the list without AI, shows each group with its topic (at most 10 new ones a list) and the funnel stage its searches point to, and writes prompts only for the groups kept. **By topic…** is in the same menu now. Find New Prompts picks its stage in one row and fits a laptop's screen
- **A smaller server image that runs as a non-root user.** The server image is built on `node:24-slim` with production dependencies only and runs as `node`; `.dockerignore` files keep `.env` files, `node_modules` and tests out of both images (#3453)
- **The AI bots tab says what is left to do.** With nothing connected it asks where the site runs and opens the setup that fits, WordPress included, or gives a text to send to whoever runs the site. Until the first AI bot it shows what is done and what to check for the newest connection, with **Get new settings** for a lost secret and **Upload log**.

### Added

- **Keyword groups matched to the store's catalog.** For a brand with a catalog, **Your own keywords…** matches each group to a category, or to a product the keywords clearly name, with no AI. The match shows beside the topic and can be changed or cleared, prompts about a budget use its real prices, and a tracked prompt remembers it. Group and topic names spell AI assistants their way (ChatGPT, not Chatgpt)
- **Compare two sites' agent readiness, free.** `/tools/compare-agent-readiness` shows two sites' readiness levels side by side, what the first has to fix to pass the other, and every check, with a link that works for 30 days and a preview image. No account needed (#3848)
- **A demo MCP server, with no account.** Claude, ChatGPT, Cursor and other MCP clients can ask about the sample brand at `https://app.ansvisor.com/api/public/demo-mcp`: 11 read-only tools with the signed-in server's names and inputs, answered from the public demo's fixed snapshot. Ansvisor Cloud only (#3840)
- **TinyFish (TinySearch) as an optional web-research provider.** With `TINYFISH_API_KEY` set, adding `tinyfish` to `WEB_RESEARCH_PROVIDERS` lets TinySearch carry the suggestion research. Opt-in, so Tavily stays the default
- **SearchApi as an optional web-research provider.** With `SEARCHAPI_API_KEY` set, adding `searchapi` to `WEB_RESEARCH_PROVIDERS` lets Google results from SearchApi carry the suggestion research. Opt-in, so Tavily stays the default
- **Automatio as an optional web-research provider.** With `AUTOMATIO_API_KEY` set, adding `automatio` to `WEB_RESEARCH_PROVIDERS` lets Automatio's web search carry the suggestion research. Opt-in, so Tavily stays the default
- **Docker Compose healthchecks.** `docker compose ps` shows whether the web app and the API server answer, and the web app starts only once the API is healthy (#3445)
- **A Helm chart for Kubernetes.** `deploy/helm/ansvisor` runs the web app, the API server and the daily tracking job on your own cluster, with a Supabase project as the database. See [Deploy on Kubernetes](https://docs.ansvisor.com/self-host/kubernetes) (#3484)
- **A guide to backups and restore.** [Backups and restore](https://docs.ansvisor.com/self-host/backups) has a script that backs up the database, uploaded files and env files every night, encrypted, and the steps to restore them into a new Supabase project (#3489)

### Fixed

- **The web Docker image builds again.** `docker compose up --build` and Render's web service failed with `"/app/.next/standalone": not found`, because the Next.js build never wrote the standalone server the image runs. The Dockerfile now asks for it; other builds are unchanged

## [0.5.0] - 2026-12-23

### Highlights

- **A new Visibility Overview.** Overview now speaks in wins and losses: a Lost and won card, the rival who passed you with Recover, an AI share of voice card with donut, trend and leaderboard, a you vs. rivals card per platform, Named first and Citation share cards, Share of funnel, and a "What we earned you" card. Every KPI card sits on one sliding rail, white with a stripe coloured by the change (#3434, #3415, #3472, #3471, #3036, #3094, #3390, #3460, #3516)
- **Playbooks.** A Playbook tab first in the Action Center: choose a goal, preview its steps, get a target from the brand's data, assign or skip steps, add suggested prompts or competitors in place, and start in the Editor or set up an agent from a step. Chat and MCP can read and change the playbook (#2950, #2954, #2955, #2956, #2958, #2972, #3389, #3413)
- **Action Center you can act on.** A Board, a Summary with results by kind, and a Suggested column with Accept, Assign and Dismiss. Every task now names its exact pages, prompts, rivals, searches and figures. Mark when a change went live and see what it did as a Proof card on the action, the list and Today (#3098, #3399, #3397, #3170, #3174, #3185, #3186)
- **AI revenue ledger.** A Revenue ledger tab on AI Traffic counts AI-driven purchases and leads from GA4 key events, thank-you pages without code, the site's own purchase and lead events and embedded forms, and a one-question thank-you survey. See AI revenue before and after each changed page (#3247, #3248, #3249, #3250, #3252, #3257, #3259)
- **Prompts by funnel stage, with Demand.** Prompts carry a TOFU, MOFU or BOFU stage with a filter and column, suggestions can be written for a stage, and a Demand level from real Google searches replaces estimated AI search volumes everywhere. Prompts can run up to four times a day (#3104, #3201, #3205, #3226, #3275, #3292, #3351)
- **First results as they land.** A new brand's Tracked Prompts fill in per platform while its first run answers, with each engine's latest answer quoted and a first-measurement view on Overview (#3370, #3371, #3373, #3372, #3313)
- **Content with client approval.** Opportunities get a funnel stage, a board by status and a "hide topics my site has" filter; the Plan shows as a board by draft status; clients approve a draft through a share link (#3244, #3412, #3117, #3119, #2953, #3181, #3182)
- **Citations: source classes and an outreach list.** The classifier knows the main sources of 13 markets; Source classes show Yours, Earned, Social, Competitor and Gap shares and a 30-day trend; an Outreach list names the gap sites with their pages and prompts (#3093, #3102, #3505, #3155, #3242)
- **Data out.** `GET /api/v1/answers` for raw AI answers, a `tracking_run.completed` webhook, Export to Google Sheets, background exports of all answers or a workspace's whole data, and for Enterprise a daily file per brand in the customer's own S3 or GCS bucket (#3332, #3358, #3334, #3365, #3367, #3410, #3411, #3551)
- **A warmer, calmer look.** Warm neutrals and a gold focus ring in both themes, a darker work area in dark mode, one dialog pattern, motion that respects reduced motion, and a menu that lists each area's pages under it (#2981, #3020, #3007, #3015, #3340)

### Added

- **Visibility:** Lost this week, then a Lost and won card in its place (#3096, #3129, #3434); a Tracked AI answers card (#3301); "Ansvisor this month for you" (#3387); completed actions marked on the trend (#3095); pinned metric cards and hideable value cards (#3022, #3406); funnel stage filter and per-stage change (#3105, #3107); the leaderboard shows how many prompts each brand appears in (#3021); KPI cards link to their open actions (#3092)
- **Mentions:** what AI says about you, quoted by tone with Fix on criticism (#3503); an "answers that skip you" bar (#3459)
- **Citations:** source classes as a 30-day trend (#3505); an Outreach list that starts from the brand's own cited pages and leaves stores and company sites out (#3155, #3158, #3242); see when a page's citations dropped after its text changed (#3550)
- **Prompts:** funnel stages (#3104, #3201, #3202, #3205, #3226); Demand levels with a keyword card (#3275, #3292, #3298); up to four runs a day (#3347, #3348, #3350, #3351); a board by work status (#3115); bulk import of 10,000 prompts with topic and tags columns (#3335); topic discovery from Search Console, GA4 and AI searches (#3195, #3197, #3198); store prompts for price tiers, where to buy and model comparisons (#3325, #3326, #3362); "Words AI adds to your prompts" on Fan-outs (#3507); Lost and Won in the Performance filter (#3432); rows per page (#3360); suggestions from the follow-up questions ChatGPT offers after answers (#3541); each answer's named entities are kept, the first step toward flagging a same-name mix-up (#3542); a tidier Tracked Prompts toolbar on two lines, with views and search on top and filters below, that never wraps when the menu opens (#3569); the count out of every prompt, with the active filters as chips you can clear (#3570); the toolbar stays in sight while the list scrolls (#3573); the column headers' (?) show on hover or focus (#3574)
- **Action Center:** Board, Summary and Suggested views (#3098, #3399, #3397, #3398); select several actions to dismiss or delete (#3045); add an action by hand (#3047); copy an action as a Jira, Linear or Notion ticket (#3101); "Do it for me" runs the ready-made agent (#3180); went-live dates and Proof cards (#3185, #3186); History folded into Actions (#3402); Today gets a Board, 7-day changes and named rivals (#3385, #3386, #3416); broken cited pages found from the site reads Ansvisor keeps (#3545)
- **Playbooks:** goals, steps, targets and a Board (#2950–#2965, #3023, #3389, #3413); `get_playbook` for Chat and MCP (#2959); phase cards with a stripe coloured by their state (#3564)
- **Site Audit:** a work status per audited page and a board by status (#3118, #3120); target prompts on a page's report (#3161); the next goal under the category bars (#3017); product structured data completeness (#3519); a breadcrumb structured data signal (#3543); an hreflang signal for multi-language sites (#3549); the rubric counts 52 signals and the copy says 50+ (#3565)
- **Content:** funnel stage on opportunities and in the new-opportunities dialog (#3244, #3412); boards for Opportunities and the Plan (#3117, #3119); client approval through share links (#3181, #3182); Write this can write a new page instead of improving one (#3076); a brand's content language (#3068); new brands get preview-ranked opportunities until a week of answers (#3160)
- **AI Traffic and revenue:** the revenue ledger (#3247–#3259); Search Console's Generative AI report upload (#2943); what AI brought on Today and in the weekly summary (#3258); KPI cards on one sliding row with a stripe coloured by the change, as on Visibility Overview (#3567); a slimmer revenue ledger setup card you can hide, with HubSpot shown only when connected (#3568)
- **Reports and e-mails:** read-only share links for saved reports (#3150); a one-page board report with AI revenue (#3173, #3422); proven results in Reports and the Monday summary (#3187); a monthly summary per brand, also for people outside the workspace (#3420, #3421); Visibility score alerts (#3179); the Weekly Pulse names who passed you and whom to pass next (#3418)
- **Portfolio:** every brand of an account on one screen, grouped by client and owner, with AI revenue, bulk pause and reports, and a Work tab (#3103, #3151, #3172, #3178, #3404)
- **Integrations:** Akamai DataStream 2 and a WordPress plugin as AI bot log sources (#3341, #3342); IIS W3C and Caddy JSON access logs in bot log uploads (#3548); a Squarespace Commerce catalog connector (#3521); a zero-dependency Discord webhook relay (#3504); a Looker Studio partner gallery listing (#3206); Export to Google Sheets from Tracked Prompts, Citations and Content › Opportunities, finishing @ningsiyuan1024's work (#3551)
- **API and MCP:** `GET /api/v1/answers` with the run of the day (#3332, #3349); a "tracking data ready" webhook (#3358); MCP tools to add prompts, topics and competitors, pause prompts and run the playbook (#2972, #2974, #2977); one-click install and sign-in from VS Code (#2790); a Node.js weekly summary example (#3547)
- **Settings and team:** company sign-in (SAML SSO) for Enterprise, found from the e-mail on the log-in page (#3353, #3354, #3355); a workspace activity log (#3156); export the workspace's data (#3367); delete your own account (#3040); a brand's daily tracking time zone (#3316, #3317); any country and language with search (#3429)
- **Onboarding:** a new setup with named steps, "Your tracking plan" beside each step, six suggested topics and 18 prompts across Learn, Compare and Choose, and competitors found from the market step (#3207, #3214, #3220, #3279, #3225, #3281)
- **Self-hosting:** an opt-in Prometheus `/metrics` endpoint and Grafana dashboard (#3509); SpecStream as an optional web-research provider (#2903); tracking health alerts (#3333, #3337); a quickstart troubleshooting section (#3522)

### Changed

- **Demand replaces estimated AI search volumes** on every page, in Chat and in MCP; Prompts › Volumes is gone (#3274, #3276, #3280, #3284, #3286)
- **Navigation:** Analytics is now Analytics & Data and AI Referral Traffic is AI Traffic & Revenue (#3392); Visibility comes first (#3025); the browser tab shows what needs you (#3014); Ansvisor opens where it was last used (#3111); Reports sits at the menu's foot, above MCP, and Execution shows three areas (#3566)
- **Look and feel:** warm stone light mode and a darker dark-mode work area (#3026, #3020); everyone starts in light mode once (#3037); one number-card build and one dialog pattern (#2994, #3007)
- **Plans (cloud):** a free trial without a card (#2941, #2942, #3061); trial e-mails on days 2, 3, 5 and 8 (#3079–#3082, #3357); weekly reports go to paying workspaces only (#3419); one weekly summary instead of one e-mail per brand (#3083)
- **Tracking:** each prompt is asked once a day per platform and location (#2949); daily tracking runs at 03:00 in the brand's own time zone (#3316); answer text is kept for 13 months on the cloud, scores and citations forever (#3359)
- **Sentiment and clustering models:** off the retired `gpt-5-mini` (#3262, #3264); sentiment can be turned off per brand (#3266, #3267, #3269, #3270)
- **Web:** Next.js 16.4.6 for its security fixes (#3312)

### Fixed

- **Tracking:** a prompt is never asked twice when two runs overlap, and a day counts its latest answer (#3203, #3204); brands with more than 1,000 prompts track every prompt (#3324); answers survive a server restart (#3309); first runs go first (#3307); paused brands say they are paused (#3148)
- **Answers:** a name glued to a markdown link counts as a mention (#3423); tables in answers read as words (#3375); Gemini app models named as Gemini (#3364, #3366); ChatGPT product cards' merchant, link and reviews are read (#3072)
- **Content:** pages behind a bot wall are read through the proxy (#3070); Write this works when a page can't be read (#3071); Word and HTML exports keep styles and images (#2924, #2925)
- **Team:** invitation links and passwords for new and existing accounts (#3320, #3381, #3383, #3384)
- **Sitemaps:** entities decoded once and digit namespace prefixes read (#3508); every sitemap address kept (#2929)
- **Language:** tasks and suggestion reasons in the brand's language (#2952, #3090); Close in the person's language on every dialog (#3073); server e-mails in twelve more languages (#3099)
- **Scripts:** backfills read every brand, not the API's first 1,000 (#3074, #3077)
- **Billing:** the Stripe client is created on first use, not on import (#3321)
- **CI:** first-time contributors are welcomed again (#3544)

### Performance

- Large brands' Tracked Prompts are paged on the server and the first page arrives with its summary (#3363, #3368, #3369)
- Lost this week is stored per brand, so a read no longer grows with prompts (#3114); KPI series skip a pass over every competitor sighting (#3116); Overview reads use day bounds the index can use (#3106)
- Opportunities read their data side by side (#3135); Prompts shows the last reads at once on return (#3345); tracking sends tasks faster (#3308)

### Security

- Internal routes compare `CRON_SECRET` in constant time (#3055)
- Site pages, robots.txt and sitemaps are read through safe-fetch (#3146)
- Company sign-in (SAML SSO) and an admin switch to require it (#3353, #3355)
- A workspace activity log, append-only (#3156); a security and trust page (#3152)
- GitHub Actions kept up to date by Dependabot (#3517, #3518)

### Docs

- Guides for Google AI Overviews rank tracking, LLM rank tracking, Chat, Agents, Product Visibility and white label (#2932, #2933, #2934)
- How Ansvisor measures impact (#3184, #3190); the AnsvisorBot allowlist guide (#3142)
- A refreshed README with the platform tracking table (#3424, #3427, #3428)

### Contributors

Thanks to everyone who shipped code in this release, including @Specstreamai, @ofri-peretz, @imharshkumargupta, @rev2ret, @chrismaeda, @hasandenizuk, @fatonsopa, @k9ddo, @techkayacodes, @MuhammadArsalanSiddique, @MFTTT11, @tnalbant, @jay23606, @1RB, @zigma51 and @ningsiyuan1024.

## [0.4.0] - 2026-12-04

### Highlights

- **Chat.** Ask questions about your AI visibility data in plain language. Chat reads your prompts, citations, traffic and actions, checks every figure in its answer against the data, and shows each step live. It can add prompts, update drafts and send findings to the Action Center, always with Undo. Open it beside any page with Ctrl J, attach files, export answers to Word, PDF or Excel, and make images (#1829, #1833, #1841, #1822)
- **Agents and Agent Center.** Save an agent that runs on a schedule, on a signal or when a brand is added. Ready-to-use agents cover content plans, fan-out gaps, prompt portfolios, shopping feeds and technical fixes. Agents ask before anything goes live unless an Admin allows it, and you can approve their cards from Chat or Slack (#1864, #1899, #1917, #2439)
- **Action Center: Today, Signals and History.** Nightly signals turn into prioritized actions with concrete tasks: the exact page, the change to make and how it is checked. Today shows what to do now, and History measures what each finished action did at 7, 14 and 30 days against prompts it did not touch (#808, #815, #2146, #1701)
- **Content Editor with the Content Agent, and Send to CMS.** Write or import a page, plan it in a brief, check it against rules, quality and your approved brand facts, and let the Content Agent suggest fixes you accept one by one. Send finished pages to WordPress, Webflow, Framer, Wix, HubSpot or a webhook, and publish or take them down in one click (#1258, #1303, #1437, #2001)
- **Brand Visibility with Mentions & Sentiment.** One Visibility page with Overview, Mentions, Citations and Products tabs. Mentions shows where AI names your brand, how it frames you, and lets you correct a sentiment (#1114, #1124, #2185, #2193)
- **AI Traffic that shows revenue.** Count AI visits from the tracking snippet and Google Analytics, follow visitors to conversions, and see AI revenue and HubSpot deals by engine and page. AI bot logs from Cloudflare, Vercel, Fastly, Netlify, a file upload or a webhook show which pages AI crawlers read (#1167, #1528, #2266, #2804)
- **Product Visibility for online stores.** Connect a product catalog (feed URL, file, WooCommerce, BigCommerce or Merchant Center) and see each product's place on the AI shopping shelf, why AI picked another one, and how ready the store is for ChatGPT Shopping (#1489, #1636, #1638, #1643)
- **Sign in to the MCP server from AI apps.** Claude, ChatGPT and other clients can now connect with OAuth sign-in instead of a pasted key. The MCP server gained tools for actions, content drafts, mentions, catalog and Product Visibility, with per-key rate limits (#2262, #2272, #2291, #2784)
- **The app in 13 languages.** Pick your interface language when you sign up or in Settings. AI-written titles, reasons and recommendations, server errors and e-mails follow it too. Right-to-left layouts are supported (#2543, #2548, #2550, #2556)
- **Demo brand and a simpler layout.** Every workspace gets a sample brand to explore the whole product at no cost. The menu is grouped into Analytics and Execution, with status dots that show broken connections and work in progress (#1734, #1738, #2335, #2340)

### Added

- **Chat:** composer with modes, Stop and steer, `/` skills and `@` references (#1826, #1828); Files, Memory, Scheduled and Skills pages (#1856, #2017, #2018, #2005); scheduled jobs delivered to Chat, the Inbox or e-mail (#2015, #2028); "Why did it move" explanations from stored tracking rows (#1880, #1890); a skills store with GitHub and SKILL.md import and a 701-skill MIT Library (#2011, #2209); model and effort picker, with each model tested on Chat's test set before it is offered (#2031, #2038); image generation (#2103); a product tour in the side panel (#2199); answers grounded in approved Help articles (#1848)
- **Agents:** create an agent in four steps with triggers, caps and versions (#1869, #1874); agents that start other agents (#2489); the AEO Operator, one plan card each morning (#2493); ready agents for Agency Client Reporter, Shopping Feed Advisor, Crawler & Technical Fixer and Localization (#2653, #2654, #2655, #2657); an Admin switch for agents that publish on their own, with a page-quality and brand-facts gate (#1977, #1979, #2147)
- **Action Center:** a library of 62 signal and action definitions (#839); Priority Score on every action, weighted by measured demand and past results (#1071, #1652, #1696); signals that show what they rest on, prompt by prompt and page by page (#1060, #1063, #1064); task checks that close a task once its page passes (#1565); Getting started steps per brand (#1234); plays for store product and category pages, buying guides, canonical tags and internal links (#2225, #2230, #2227, #2222); Run agent on an action (#1895)
- **Content Editor:** Brief, Rules, Quality, Sources and History tabs (#1293, #1294, #1301); quality scores for readability, E-E-A-T and trust, with an Authors list (#1411, #1412, #1416); brand facts read from your own site and approved in Brand settings (#1462, #1464); locked passages that AI answers quote (#1302); product cards and FAQ from the catalog (#1607, #2896); a free Site Audit estimate in the editor (#1955); AI images marked as AI-generated (#2111); export to Word, HTML, Markdown, Excel or CSV (#1348, #1453)
- **Content planning:** opportunities built from prompt clusters, with create, optimize or expand chosen from your site's pages (#925, #930, #939); a Content Plan ranked by Priority Score (#1308, #1356); Write this, which builds the brief and the page in one run (#1954); brand content rules for banned phrases and trusted sources (#2369, #1950)
- **Send to CMS:** webhook content packages (#1437), Webflow (#1504), WordPress (#1569), Framer (#1576), Wix (#1721) and HubSpot blog (#2271); pages marked published once they go live, then measured there (#1511, #1570); IndexNow announcements for new pages (#2194)
- **Prompts:** Positions column and a per-platform positions panel (#1003); an Improve tab with platform-specific suggestions (#1011); bulk import and bulk actions (#1013, #1029); a Locations view and city-level tracking (#1656, #1658); measured real demand per prompt (#1650); custom tags (#2155); Topics as a tab inside Prompts (#1107); per-platform tracking slots (#2717, #2721)
- **Mentions & Sentiment:** overview, mentions table with a response drawer, and a Perception tab of the terms AI uses about you (#1116, #1117, #1124); Copy summary and CSV export (#1125)
- **Insights:** a one-line summary, a by-platform table, a topics-vs-competitors heat map and an Opportunities card with Track (#1038, #1039, #1044, #1046); explain each card's number and list the answers behind it (#2735, #2737); data health per platform (#2746)
- **AI Traffic:** KPI cards for AI share, engaged visits and key events (#1164); Pages with no AI traffic or cited but not clicked (#1170); conversions by landing page and platform (#1174); a weekly AI Traffic e-mail digest (#1196); AI conversions and revenue KPIs from Google Analytics (#2749)
- **Shopping and catalog:** a US / Europe market switch for ChatGPT Shopping (#1459); product pages with what AI says about a product (#1641, #1648); OpenAI product index status (#1485); catalog-based prompt suggestions (#1649, #2248)
- **Site Audit:** Pages list with history, an Opportunities tab ranked by priority, and weekly auto-audits (#1133, #1136, #1139); site trust checks (#1417); checks as each AI bot to catch CDN and firewall blocks, and for text that appears only after JavaScript (#2205, #2206); Google AI Overviews and AI Mode eligibility checks (#2846)
- **Competitors:** AI-suggested competitors (#1198); competitor types and merging duplicates (#2477, #2478); "road to #1" with your next goal (#2847)
- **Reports:** a white label kit for reports and exports (#1924, #1925); an AI-sourced pipeline section (#2270); "What Ansvisor did for you" (#2662); turn a saved report into a PowerPoint deck (#2659)
- **Ads (preview, off by default):** a new Ads area behind `ADS_ENABLED` that decides, per buying-intent prompt, whether to earn the answer or pay for it (#2292, #2297, #2398); ad drafts grounded in approved brand facts with a claims gate (#2416); Google Ads and ChatGPT Ads connections and a Google Ads Editor CSV export (#2676, #2674, #2424)
- **Slack:** connect a workspace per brand, post the Daily Pulse, drop alerts and daily suggestions, and approve Chat's cards (#2259, #2263, #2267, #2439)
- **Integrations:** HubSpot per brand (#2265); Google Merchant Center (#1583); WooCommerce and BigCommerce catalogs (#1789, #2711); ChatGPT Business Hub numbers beside Ansvisor's ChatGPT numbers (#2303, #2304); n8n community nodes (#2241)
- **Team and settings:** brand-level access per person (#1878, #2050); menu sections by role and work area (#1704, #1706); personal time zone, language and e-mail choices (#2034, #2834, #2626); connected apps list (#2273); new notification e-mails for critical actions, finished audits and runs (#2629, #2631, #2632)
- **Onboarding:** choose the free trial or the sample brand first, an optional "Connect your site" step, and a product feed step for stores (#2455, #2456, #2862)
- **Free AI visibility report card:** 25 questions across four engines, sent as a three-page PDF in eight languages (#2081, #2082, #2246)
- **Self-hosting and providers:** Anakin as an answer provider beside Cloro, chosen with `PLATFORM_PROVIDER` and `PLATFORM_PROVIDER_OVERRIDES` (#2693, #2700); Google Gemini Decisions API as an optional provider (#2366); Firecrawl as an optional Site Audit fetcher and web-research provider (#2615); Keenable and Context.dev as optional web-research providers (#2658, #2641); a SERP provider fallback chain (#2007); `SELF_HOSTED_CRON=false` for deployments with an external cron (#2351); an extension slot for hosted modules, empty in self-host (#2782)

### Changed

- **Navigation:** the simplified layout is on for everyone (#2335). Brand settings moved into Settings › Brands (#2870). Visibility, Mentions, Citations and Products share one page (#2185, #2193). The app opens on Brand Visibility once a brand has answers (#2709)
- **Platforms:** Microsoft Copilot is tracked through Bing AI Mode (#2250) and Meta AI was added (#2795). Starter tracks ChatGPT and Gemini (#2195). Tracking slots can be bought per platform (#2715). Google AI Overview and AI Mode can be asked from a US state (#1730)
- **Plans and billing (cloud):** one monthly AI budget shared by Chat, agents and the Content Editor, with a usage meter on every page (#1435, #1430); Growth add-ons for extra tracking, brands and AI top-ups (#2498, #2499); tracking slots per platform (#2715); the free trial is now 7 days (#2725); a workspace whose plan ended stays readable but read-only (#1589, #1599)
- **Estimates:** AI search volume uses the median of a prompt's keywords at a 45% AI adoption rate and is shown as a labelled estimate range (#1103, #1361)
- **Content opportunities:** one open opportunity per question, new ones merged into it (#1923); a monthly opportunity quota (#1019)
- **Content Agent:** reads with Claude Haiku 5.5 and writes with Claude Sonnet 5.5 (#1743)
- **Insights:** compares changes on the same prompts by default and opens on the last 24 hours (#1036, #1100)
- **Look and feel:** redesigned sign-in and sign-up pages (#995, #2281); a light and dark theme switch (#1200); the app's own date picker in every date field (#2637); platform logos drawn in one colour (#1634)
- **Server:** the API server runs on Node 24 (#1574, #1726)

### Fixed

- **Tracking:** late Cloro answers no longer close a run early (#856); ChatGPT entity tags read as names (#1097); more fan-out formats are read (#1056, #1625); competitor citations counted by hostname, not substring (#2367); no Gemini answers stored from the wrong country (#2708)
- **Large brands:** reads no longer stop at PostgREST's 1,000-row cap on prompts, positions, traffic and cited domains (#1096, #1099, #1165, #2688); large brands can be deleted (#991)
- **Content Agent:** never invents people, quotes, health claims or facts, and leaves a marked placeholder only when a fact is missing (#1421, #2066, #2354, #1620); changes are checked against the rules and sources before they are shown (#1519, #1520); fewer failed runs (#2390)
- **Site Audit:** an unchanged page keeps its score and is never audited twice at once (#1919, #1920); fairer alt-text, author and authority checks (#2515, #2516, #2517); nested JSON-LD is found (#1681, #2523)
- **Action Center:** signals no longer close after a one-night dip (#853); an action's count matches its list everywhere (#1388, #1389); stale actions are marked and replaced (#1938, #2703)
- **Chat:** answers in the question's language (#2062); reads every page of a list before saying anything is missing (#2448, #2449); attached files reach the model (#2223)
- **Insights and Reports:** the same visibility on the card, breakdown and leaderboard (#1035); a failed section is read again by itself (#2686); low samples marked instead of shown as a % change (#1049, #1169)
- **AI Traffic:** counts visits, not pageviews, one per session (#1159, #1161)
- **Billing:** an AI call's cost is held before it runs (#1387); add-ons carry through plan changes (#2500)
- **Accessibility and UI:** labels on icon-only buttons (#822); readable charts in dark mode (#2282); disabled buttons say why (#2757)
- **Production incidents:** a `'use server'` file that exported a non-function blanked dashboard data (#2347); a one-statement backfill was split into a quick migration and a chunked backfill (#2352)

### Performance

- Citations, Insights, Topics, Mentions and Competitors read from daily rollups instead of scanning raw answers (#867, #992, #1257, #1325)
- Visibility loads each tab in parallel and caches results per brand until the next run, warmed after each run (#2186, #2788, #2791)
- The Mentions Perception tab opens in under 3 seconds at 90 days (#2429)
- Site Audit, AI Traffic and Insights load in fewer, parallel requests (#1202, #1216, #957)
- The first tracking run starts right after payment and fills pages as answers arrive (#1773)

### Security

- **Brand-level access:** the database, API server, Chat, agents, MCP and e-mails check which brands a person may see, not only their organization (#1879, #1888, #1975, #1991)
- **Row-level security tightened:** profile roles, organization plans and billing stay server-managed, and service-role write policies are scoped to the service role (#1317, #1336, #1483, #1873)
- **Role checks** on costly and write routes in the API server and MCP, with a test that fails an unchecked write route (#1762, #1763, #2105, #2106)
- **Chat safety:** read data is treated as untrusted, web pages open behind SSRF guards, and messages that hold an API key are never sent (#1821, #1877, #2020)
- CSV exports neutralise formula characters (#934); sign-in redirects stay on this site (#1219); secrets are kept out of session replays and analytics URLs (#2009)
- AI bot log senders are checked before their body is read and unknown secrets are rate-limited (#1222); the tracking snippet stores an anonymous visitor key instead of an IP address (#1410)
- MCP requests are rate-limited per API key and app connection (#2872); OpenRouter calls go only to providers that keep no data (#2036, #2044)
- A security policy and `security.txt` (#2010)

### Docs

- The Ansvisor Help knowledge base, with articles Chat answers from (#1792, #1896)
- Self-host guides for Chat and Agent Center settings, Composio variables and the answer provider (#2117, #2215, #2696)
- A guide to adding an integration (#2189); updated README (#2491, #2671)

### Contributors

Thanks to everyone who shipped code in this release, including @imharshkumargupta, @knockknock10, @ningsiyuan1024, @mrmps, @jay23606, @hasandenizuk, @KGKallasmaa and @JuampiHernandez.

## [0.3.0] - 2026-08-24

### Added

- **Google Analytics 4 integration** — connect a GA4 account from Settings → Integrations through Composio managed auth, map each brand to one of its properties, and sync AI-sourced sessions, conversions and revenue daily (#695, #703, #718). AI Traffic then reports what AI referrals are actually worth, not just how many arrived, and instances without Composio credentials degrade to a safe no-op
- **Prompts can target several locations at once** — a prompt's tracking locations are now a per-prompt list of countries and US states (`US-CA`), edited from the prompt card with a searchable picker (#783). Plan quota meters the tracked **location** rather than the prompt row, since a prompt tracked in three places costs three times the scraper and model calls; every write path measures the change it makes, so re-saving at the cap succeeds and removing a location frees capacity immediately (#781). Google AI Overview and AI Mode have no sub-country mechanism, so their state locations collapse to one country-wide run instead of billing the identical query twice
- **Per-prompt visibility broken down by location** — a Location control on the Prompts page re-reads the health columns for one tracked location, so a prompt that is strong at home and invisible abroad no longer hides behind a blended average (#784)
- **Pages AI engines ignore** — analytics-backed detection of valuable pages that AI search sends no traffic to, surfaced in AI Traffic and turned into prompt suggestions built from the pages worth defending (#724, #725, #720)
- Prompts: suggestions get their own tab that shows what feeds them (#727), a new prompt is analyzed the moment it is added (#754), and a 7d / 30d / 90d range selector (#697)
- **One date range control** across Visibility, Citations and Prompts, so the three pages can no longer disagree about the window they describe (#722)
- Tracking: an **OpenRouter provider**, with sentiment analysis made provider-agnostic (#708)
- Reports moved into the sidebar (#750)
- Ops: CI flags pull requests that change a migration, so the apply step is not forgotten (#736)

### Changed

- **Citations, Topics and Insights aggregate in Postgres instead of downloading their windows.** The overview pages stopped shipping tens of thousands of rows to the browser to add them up (#726, #744); the per-URL detail page and Competitor Gaps read the citation index instead of paging every answer, which also removed a silent 50,000-row truncation that had been hiding the newest answers from both (#776, #778); and the dashboard serves from daily rollups rather than rescanning history (#773). Citations are written as rows alongside each answer to make this possible (#737, #739)
- Content Optimization generates three opportunities per run instead of five to fifteen, so a run produces work a team can actually act on (#735)
- Prompts: the All Prompts table sorts by visibility score descending by default (#714)
- Citations: source filtering became a segmented control beside the table it scopes, replacing the server-side source filters (#742, #748)
- Relative-time formatting is resolved through one shared helper instead of per-page copies (#767, #772)

### Fixed

- **Security: the citation RPCs enforce organization membership.** Six security-definer functions could be called with any brand UUID by any authenticated user, leaving the tenant boundary to the web tier alone; they now check membership themselves (#779, #780)
- **Settings: organization updates are restricted to admins**, with server-managed columns locked against client writes (#755)
- **A brand's first day no longer sends two Daily Pulse emails** — the catch-up sweep treated the deliberately unpulsed onboarding run as a missed pulse (#774), and a pulse can no longer be sent twice for the same tracking window (#717)
- **Tracking runs survive slow and stalled Cloro queues** — runs whose first result lands late are no longer discarded (#710), ghost tasks no longer hold a run open (#690) or make a watched run sit through the full thresholds (#761), the pending-task read is paged so large runs aren't cut short (#716), and Grok submissions stop while the provider returns 500 for all of them (#734)
- Citations: answers with many citations are no longer dropped by unchunked URL lookups (#738), the stored lookup pages past PostgREST's 1000-row cap (#740), URLs resolve through the request body instead of an over-long query string (#741), "has any citations" is answered without counting every row (#707), content stays visible during refetch (#775), an ambiguous column reference is resolved (#743), and a load failure no longer toasts after leaving the page (#696)
- Prompt volumes: a brand's keywords are analysed when its setup finishes rather than only after checkout (#765), volume analysis covers a whole brand instead of failing past 50 prompts (#747), DataForSEO is asked once per brand instead of once per prompt (#749), and progress is reported from the run and picked up again on reload (#751, #752)
- Reports: sections aggregate in Postgres and a report survives one failing section (#762); query fan-out ranks over the whole window and shows per-engine coverage (#764)
- Content Optimization: filters stay reachable on zero results and selections can be deleted (#733); metrics are calculated across all opportunities (#700); the empty-state Generate button respects the cloud restriction (#699)
- Topic detail trend charts and reports use the AI Visibility Score formula (#685, #693)
- Slugs transliterate non-ASCII letters instead of deleting them (#763)
- CSV: fields containing lone carriage returns are quoted (#758)
- **Brand avatars fall back instead of rendering nothing** — a manually-set logo URL, then the primary domain's Google favicon, then the site's own `/favicon.ico`, then initials. Google answers an unindexed domain with a 16×16 grey-globe placeholder rather than a failure the browser reports, so it is detected by size instead of waiting for an error that never fires (#759, #782). Brand Settings gains a Logo URL field for the manual override, and a derived favicon is no longer written to `logo_url` at brand creation or on a domain change — the column now means "the icon this brand chose", which is what lets the chain run at all
- Mobile navigation preferences are aligned with the sidebar (#771)
- Database: the missing `cloro_pending_tasks` migration was added (#692) and the `prompt_suggestions` table definition recovered (#711)
- CI: `messages/*.json` is covered by the format check (#698)

### Docs

- The README is retitled and rewritten around AI Search intelligence (#769, #770)
- Migration 00055's comment is corrected — there was no schema drift (#723)

### Contributors

Huge thanks to everyone who shipped code in this release — and a special welcome to our **first-time contributors**: @mikam44700, @shahzainshafique, @dawNotPoi, @luozejian and @kn-dev-code 🎉

Thanks as well to our returning contributors @BharadwajKanneveti, @Maqbool61 and @Pavel-glitch-ui for coming back with more! 🙌

## [0.2.0] - 2026-08-09

### Added

- **Daily Pulse** — a per-brand digest generated after the daily tracking run: KPI strip (visibility rate, 7-day trend, mentions, citations, sentiment), highlights (first-time citations, top prompt gains, leaderboard overtakes, first appearance on a new engine) and anomaly warnings (sharp visibility drop, competitor surge, high-volume prompt losing citations) with a platform-outage guard and a 7-day warning cooldown. Email via Resend on cloud (active/trialing orgs only), a `daily_pulse.created` webhook event everywhere, and Settings → Notifications for per-brand frequency and recipients (#540, #561)
- **Google Search Console integration** — connect a Search Console account from Settings → Integrations via Composio managed auth, map each brand to one of its properties (unambiguous domain matches are premapped automatically), and sync 28 days of query stats daily with 90-day retention (#577, #642, #643, #644, #647). Prompt suggestions are then **fed by real search demand**: queries the brand actually ranks for but doesn't track yet, filtered for coverage, split into head and long-tail, badged by click behaviour (protect traffic / capture demand / low competition) and enriched with cached competition data — GSC-sourced suggestions carry their source query, impressions and clicks (#648, #650). Brands without a connection keep the existing suggestion flow byte for byte, and instances without Composio credentials degrade to a safe no-op
- **Citations: per-URL detail page** — every cited URL opens onto the answers that cited it, the prompt breakdown behind it, and for brand-owned URLs a bridge to its targeting and traffic (#535, #556), with a paginated prompt breakdown table (#600, #628)
- Prompts: **fan-out coverage in the By-prompt view** — each prompt now shows how many of its tracked answers triggered a live search (`12 / 500 · 2%`) alongside the sub-query count, so prompts the engines never search for finally appear as `0 / N` instead of vanishing from the table (#543, #651)
- Insights: **visibility rate trend chart** with a line per tracked brand and end-of-line logos (#571); a **Formulas dialog** in the header explaining every metric (#581); a Reports shortcut next to Export CSV (#567)
- Tracking: **optional US state-level geo-targeting** for prompts (#579), and brand/competitor **mention positions** are recorded on every result to power the position component of the visibility score (#569, #572)
- Topics: sortable leaderboard columns (#620)
- Exports: CSV for the AI Traffic visit log (#607, #630) and for Competitor Gaps, with an explanation for the intentionally disabled Source Types export (#601, #629)
- Prompts: a citations column on the All Prompts table (#534), engine icons in the fan-out queries table (#542), a search box on the fan-out High frequency view (#593, #615), and pagination plus search on Top Sources (#530, #533)
- Content Optimization: server-side pagination on the opportunities list (#610, #633), and search now queries the whole filtered set server-side instead of only the loaded page — so a match on page 3 stops reading as "no results" (#664, #681)
- Billing: prompt volume analysis is triggered automatically after checkout (#582)

### Changed

- **Visibility Rate is now the AI Visibility Score** — a 0-100 blend of how often AI answers mention the brand (60%), cite its site (25%) and how early it's named among tracked brands (15%), computed identically on every surface: Insights KPI header and trend chart, the leaderboard, All Prompts column and prompt detail, Topics overview and detail, Competitors cards, Reports (new reports; older snapshots keep rendering their stored values), the Daily Pulse email, MCP, the public API and the Looker connector (#573, #574, #575). Coverage (appeared in X of Y prompts) stays visible as a secondary line, and detection remains fully deterministic — no LLM judges
- Prompts: the All Prompts **Visibility column now shows the prompt-level Visibility Rate** (share of runs in the last 30 days with a brand mention or citation) instead of the all-runs average score, which runs without any brand presence diluted into misleading single digits — same rate language as the Insights headline and topic pages; the tooltip keeps run counts and the average score across visible runs, and the CSV export gains `visibility_rate_30d` / `visible_runs_30d` (#562)
- Insights: the **24h view anchors to the last completed tracking run** instead of a wall-clock window, so the KPI header, the dashboard and the Pulse email always describe the same slice (#578); the trend chart plots the rolling selected window so it can never disagree with the headline (#576)
- Reports: prompt and topic performance ranks by visibility rate rather than the diluted average (#568)
- Metrics: the position factor is shrunk by mention evidence and its full support raised to 20 mentioned answers, so a single lucky first mention no longer reads as dominance (#584, #585)
- Competitors and topic detail surface the prompt-level visibility rate (#493, #555)
- Platform display labels are resolved from one shared map instead of per-page copies (#553)
- Prompts: pagination unified with the shared `TablePager` (#544, #546)
- Ops: the cloud daily-tracking cron moved to 02:00 UTC (05:00 TR) — self-host schedules are unchanged and stay configurable through `DAILY_CRON_SCHEDULE`; the server image defaults `NODE_ENV` to production, and CI now runs a full Next.js production build (#528)
- Insights: unused chart components removed (#589, #625)

### Fixed

- **Tracking runs tolerate delivery gaps and refuse to stamp partial runs** — the stall window is configurable (`CLORO_STALL_POLL_LIMIT`) and a run that produced far fewer results than it planned no longer becomes the 24h anchor, which previously let a half-delivered night rewrite the dashboard and the Pulse email with numbers nobody could reproduce (#649). Run result counts are read back from the database when stamping, so scraper-only brands no longer stamp zero (#583)
- **Pulses lost to process death are recovered** by a daily catch-up sweep: any brand whose latest completed run never produced a pulse gets one dated to that run's day, with double-sends made impossible by the existing unique key (#654). The pulse also waits for the brand's scraper queue to drain before computing, so the email can't report a partially-delivered window (#570), and `PUBLIC_APP_URL` is normalized to an origin so email links stop pointing at doubled paths (#639, #641)
- Content Optimization: opportunities and briefs are generated **in the brand's language** instead of always English (#638, #640); dismiss actions are gated behind a confirmation dialog for bulk and an undo toast for single rows (#611, #653); stale responses can no longer overwrite the list on rapid filter changes (#663, #682)
- Site Audit: a persistent error card with retry replaces the blank page on load failures (#666, #678); re-run is guarded against double clicks that started two audits and spent two units of quota (#667, #677); the trend chart groups by local day so timezone-shifted audits stop producing duplicate labels (#668, #675); deleting an audit refreshes the trend card and quota (#669, #674); polling timeouts render a real state (#612, #632)
- Error states with retry replace silent failures or misleading empty states across Citations (#599, #623), Topics (#595, #618), prompt detail (#591, #627), prompt suggestions (#609), invoices (#559), agent actions (#551, #646), prompt workflow validation (#549, #645), invites (#566), `savePromptSet` (#536) and `addPromptToSet` (#580)
- Citations: the Region filter is populated from observed data (#598, #622) and YouTube video IDs survive URL normalization (#558)
- Topics: renaming a topic no longer zeroes its prompt count — prompts are counted by `topic_id` instead of category name (#594, #617); the CSV export writes the real `topic_id` instead of an always-empty column (#590, #626); KPI strings are pluralized with aligned decimal formatting (#619)
- AI Traffic: chart date labels are correct across timezones (#605, #621), platforms with zero visits are filtered out of the breakdown (#616), and the empty state is period-specific (#608, #631)
- Site Audit hub: the empty state no longer flashes while loading, and failures or a missing brand no longer render as "no audits yet" (#613, #624)
- Accessibility: insights tooltips and legends are keyboard/screen-reader reachable (#588, #604); the audit range toggles, URL input and signal panels expose their state (#671, #672); Content row actions and the search input have accessible names (#665, #679)
- i18n: the audit hub and report render from message keys instead of hardcoded strings, including status labels that previously leaked raw enum values (#670, #673)
- Formatting: mention/citation counts use thousands separators (#603) and the metric breakdown sheet pluralizes day and mention counts (#602)
- Insights: the Share of Voice pie tooltip explains both of its numbers (#565)
- Competitor aggregates drop rows for deleted competitors (#560)
- Agent: max output tokens raised so long answers stop truncating (#563)
- API: the rate limiter keys on the auth token instead of the client IP, so users behind a shared NAT stop throttling each other (#537)

### Docs

- A custom `robots.txt` with explicit AI-crawler allowances and a sitemap reference (#634)

### Contributors

Huge thanks to everyone who shipped code in this release — and a special welcome to our **first-time contributors**: @arambu1a, @Adarshhic, @Pavel-glitch-ui, @marceli1404, @Jesulac, @MFA-G and @abdulm5 🎉

Thanks as well to our returning contributors @d180, @BharadwajKanneveti, @abdullah91111 and @Maqbool61 for coming back with more! 🙌

## [0.1.7] - 2026-07-25

### Added

- **Reports: templates with a section picker** — four ready-made templates (Weekly Visibility Summary, Monthly Executive Report, Competitor Benchmark, Citation & Sources Report) pre-select a section set the user can toggle per report; four new modules, previous-period deltas and a change-story executive summary (#419), plus mention & citation evidence sections (#444)
- **Public metrics API v1** under `/api/v1`, with docs (#422)
- **Looker Studio Community Connector** (#426)
- Insights: **Visibility Rate is the headline metric** — the prompt-level rate (appeared in X of Y tracked prompts) leads the KPI header and the competitor leaderboard (#490); period-aware Tracked Prompts KPI card with the plan quota (#471); Topic & Prompt Opportunities teaser cards (#459, #479); a refetch overlay while filter changes reload data (#494); head-to-head links on the leaderboard (#506); a no-competitors teaser pointing to the Competitors page after its sidebar entry was removed (#504, #507, #519)
- Prompts: **prompt workflow** — a work status (todo / in progress / done), a notes thread, and target URLs with automatic "cited" tracking as new results arrive, surfaced on both the detail page and the All Prompts table (#511); Add Prompt dialog on the All Prompts tab (#483); edit/delete a prompt in place (#484, #487); **Top Sources card** (Domains/URLs tabs) on the prompt detail page (#495) with an Insights-style date-range filter (#496)
- Topics: **persisted AI topic suggestions** — generated from prompt-data gap signals, stored with accept/dismiss, plan-gated refresh (#463, #497); the overview table, Best/Weakest KPIs and CSV export lead with the prompt-level Visibility Rate (#493, #499); topics can be created directly from the Topics page (#522)
- Citations: CSV export for Top Domains / Top URLs (#449); Source Types moved into a full-width sources-card tab (#486, #488)
- Traffic: pagination and filtering for AI referral visits (#454); a 7/30/90-day range picker (#481), upgraded to a full date-range picker (#509)
- Billing: **Stripe Customer Portal** access from Settings → Billing (update payment method, billing address and VAT/tax ID), and checkout now collects billing address and tax ID up front (#524)
- MCP: topic suggestion tools — list, accept and dismiss (#513)
- Plans: Claude tracking is gated to Enterprise per-customer opt-in on cloud (#423)
- Onboarding: the plan step clarifies that the card is not charged until the trial ends, with a Stripe trust line (#503)
- Sidebar / Mobile nav: Agent nav item shows a **"Set up"** badge on cloud when the org has no Anthropic API key saved; self-host instances are unaffected (#456, #472)

### Changed

- Sidebar: Prompts moved above Topics in the Analytics group (#531)
- Models: Claude tracking upgraded to `claude-sonnet-5` (#421); the duplicated model display-name maps were centralized in one config (#501)
- Prompts: suggestions moved to the All Prompts tab (#466) and collapse to a one-line strip by default — zero suggestion requests until expanded (#470); Query Fan-out opens on the By Prompt view by default (#453)
- Insights: removed the Prompt Results by Topic tree (#458, #477)
- Citations: the default date preset is now 24h, with a period-aware empty state (#485, #489)
- i18n: the Insights (#518), Topics (#517) and Agent (#516) pages are wired to next-intl

### Fixed

- Billing: **monthly quotas anchor to the subscription billing period**, not the calendar month — an org renewing mid-month gets its allowance back at renewal (#500)
- Insights: **Positive Sentiment divides by brand-mentioning answers** — the score is no longer diluted by answers that never mention the brand (#508, #512); zero-base deltas render as "+N new" instead of a meaningless percentage (#520, #521); brand and competitor averages share the same denominator (#478)
- Tracking: Perplexity query fan-out survives the upstream switch to a plain string-array `search_model_queries` — the parser now accepts both the new string entries and the legacy object shape (#525)
- Reports: the KPI section leads with the visibility rate, with a fallback for old snapshots (#515); the AI executive summary reads `*Change` fields as percentage deltas and never implies an impossible previous value (#514, #520, #521)
- Citations: citation counts are hostname-based with an automatic recount when brand domains change (#433); chatgpt-shopping rows are excluded to match the Insights KPIs (#434); overview and gaps scans page past the silent 1000-row cap (#430)
- Topics: the overview scan paginates and excludes chatgpt-shopping (#465)
- Traffic: exact visit counts with paginated breakdown/trend scans (#468)
- Prompts / Query Fan-out: complete aggregation with bounded fetches and real error messages (#428); intents classify progressively — visible page first (#448); the High frequency pager is windowed (`‹ 1 … n-1 n n+1 … last ›`) instead of one button per page (#446, #455); suggestion refresh no longer fails on high-volume estimates (#480); the page's first load is consolidated into one server action (#473); tab/sort URL params update shallowly without a full navigation (#474); loading spinner styles aligned (#482)
- Onboarding: LLM suggestion calls retry and fall back to manual entry (#443); Back/Continue no longer duplicates brands (#467)
- Shopping: product prices are rounded and formatted (#418); chatgpt-shopping stays off brands that have Shopping disabled (#432)
- Content: generated opportunity titles/descriptions no longer leak prompt indexes (#442)
- i18n: template name lookups are guarded with `t.has()` to prevent MISSING_MESSAGE crashes (#425); the proxy bypasses next-intl for RSC and server-action requests (#475)
- MCP: prompt-level visibility rate exposed and the competitor average denominator fixed (#491, #502)
- Web: all outstanding ESLint warnings resolved (#437, #526)

### Docs

- Platform guide for Reports — templates, section picker, PDF export (#438, #527)
- README: Blog added to Resources; website links cleaned up

### Contributors

Thanks to everyone who contributed to this release, including @Maqbool61, @d180, @chinmaywadhe26, @abdullah91111, @Dodothereal, @BharadwajKanneveti, @Utkarsh-Singhal-26 and @Sam-syntax35! 🙌

## [0.1.6] - 2026-07-12

### Added

- **Reports (Simple Reports MVP)**: generate an immutable snapshot report for a brand over a chosen period — AI-written executive summary, KPI cards with deltas, visibility trend chart, share of voice, competitor leaderboard, best/weakest prompts, observed query fan-outs, and top citation sources — plus a report library and a true **vector PDF export** (selectable text, smart page breaks, embedded Inter so Turkish characters render correctly). Soft-launched: reachable at `/dashboard/reports`, no sidebar entry yet (#390)
- Prompts / Query Fan-out: **Intent column** — sub-queries are classified once via LLM and cached, so intents load on demand everywhere after (#333, #353)
- Prompts / Query Fan-out: **By Prompt** grouped view — expand any tracked prompt to see the sub-queries its answers actually ran (#358)
- Prompts / Query Fan-out: the high-frequency table is paginated at 10 rows per page with numbered controls (#349, #355)
- Insights: the result detail now shows the query fan-out captured for that answer (#362)
- Content: the opportunity's Source Data card shows the related prompt's observed query fan-outs — first-hand demand signal next to the estimated keywords (#392, #405)
- Content: bulk **Done** button for selected opportunities (#356), and opportunities are generated in the brand's language (#369)
- Agent: completed Site Audit results render inline in the chat as an audit card (score gauge, category breakdown, top recommendations) instead of raw JSON (#272, #386), and assistant messages gained a copy button (#371, #374)
- Shopping: provider logos replace raw platform slugs in the product tables (#398, #401)
- Citations: the Top Sources **Domains and URLs tables are paginated** at 100 rows per page with globally continuous ranks and per-tab page state (#395, #411)
- Teams: removed the member seat limit on cloud plans (#373)

### Changed

- Sidebar: "Answer Engine Insights" is now **Visibility** and "Content Optimization" is now **Content** (#391)
- Insights: the page title is wired to next-intl (part of #384) (#389)
- Prompts: removed the misleading Keywords and Multiplier columns from the Prompt Volumes table (#347, #359), and large counts use the shared compact number formatter (#348, #370)

### Performance

- Insights: the initial load no longer scans the full results table — counts and limits moved into SQL (#313, #352)
- Citations: domain and article-type classifications are memoized per load (#366, #375)

### Fixed

- Shopping: **ChatGPT Shopping cards were captured but never reached the dashboard** — the normalizer had no ChatGPT branch, so only Copilot cards ever showed. Added the parser (derived from real captured payloads), fixed thousand-separator price parsing ("₺2.699,99" no longer reads as 2.699), and history is recoverable via the existing backfill script (#399, #408)
- Shopping: filter selects show readable labels instead of raw values (#396, #397)
- Onboarding: the competitor step can no longer be skipped without adding at least one competitor (#377, #378)
- Content: sending to a workflow with none connected shows a short "No workflow connected" error instead of a redacted production stack message — single and bulk send (#393, #400)
- Content: filter selects show their labels in the trigger (#364, #368), and the list no longer flashes a skeleton on filter changes or bulk actions (#367)
- Prompts: fan-out intent badges paint together with the table instead of popping in (#380, #387); tracking a fan-out query updates the row in place without a skeleton flash (#346, #407) and reflects on All Prompts (#357); the unanalyzed banner says prompts, not keywords (#381, #388); navigating away mid-load no longer fires a spurious "Failed to load prompt data" toast (#394, #402)
- Topics: KPI cards no longer render a bare `0pts` delta when the change is zero (#360, #410)
- Citations: the competitor filter shows the competitor's name in the trigger instead of its id (#344)

### Docs

- README and docs: Ansvisor mentions, the docs topbar logo, and managed-cloud references now link to the website (#376)

### Internal

- Server: structured logging final slice — the Cloro scraper joined the pino migration (#351)

### Contributors

Thanks to everyone who contributed to this release, including @Sam-syntax35, @Maqbool61, @d180, @prakashiitp, @BharadwajKanneveti and @AyushSrivastava1818! 🙌

## [0.1.5] - 2026-07-06

### Added

- Query Fan-out: the observed sub-queries answer engines actually run while building your answers are now captured and surfaced. Tracking stores the fan-out returned by Cloro (`prompt_results.search_queries`, no extra scraper spend), and a new **Query Fan-out** tab on `/dashboard/prompts` lists the distinct sub-queries with how often each was searched, the source engines, the prompts they came from, and a one-click "+" to promote any of them into a tracked prompt (#341, #342)
- Citations: **Competitor Gaps** — a view of domains that cite your competitors but not you, with a per-competitor source map so you can see exactly who's earning those citations (#326, #327)
- Citations: add a cited domain as a competitor inline with a "+" straight from the Domains table (#329)
- Citations: hover any prompt in the prompt filter dropdown to read its full text (#324)
- Prompts: sortable columns on All Prompts (visibility / mentions / volume / last run) with the active sort deep-linked in the URL (#322)
- Prompts: a banner surfaces keywords that haven't had volume analysis yet, with a one-click Analyze action (#296)
- Brands: pause a brand — a paused brand keeps all its history but is skipped by the daily tracking cron and on-demand runs, so it spends no Cloro/LLM credits until resumed (#308)
- MCP: run a Site Audit from any MCP client (`run_site_audit` + `get_site_audit`, quota-charged), plus `list_site_audits` and `get_site_audit_quota` read tools (#305, #306)
- Assistant: the in-product AI assistant can now run a Site Audit itself, and `list_citations` gained a `source_filter` so it can isolate owned / competitor / external citations (#307, #311)
- Traffic: only platform-attributable AI visits (a real AI referrer or a known `utm_source`) are persisted now — unattributable "unknown" hits are dropped (#310)
- Billing: the free trial is now 14 days, up from 7 (#319)
- Insights: the region filter shows readable region names instead of raw codes (#315, thanks @Peter7896)

### Changed

- Server: structured logging Phase 2 — the remaining `console.*` calls across the routes (request-scoped `req.log`), workers, job manager/runner, `server.js`, middleware, and lib/config were migrated to the `pino` logger, so production logs are leveled, JSON-formatted, and correlatable by request id (#330, #334, #335, #336, #337)
- Server: consolidated the intent-extraction logic into a single shared module (#302)
- Web: centralized the API base-URL configuration so every server action resolves it one way (#292, thanks @BharadwajKanneveti)
- Content Optimization: reordered the KPI cards so Avg. Score comes before Sent to Workflow (#321)
- Insights: the metric breakdown rows are now sorted by their current value (#320, thanks @Peter7896)
- Self-host: ship a generated consolidated `supabase/schema.sql` so a fresh install can be created from one file instead of applying every migration by hand (#331)
- Brands: removed unused imports in the brand settings page (#323)

### Performance

- Topics: opening a topic is much faster — the detail page's six serialized server-action calls were collapsed into one action that runs the reads in parallel server-side (#338)
- Citations: switching between the Domains and URLs tabs is now instant (`keepMounted` + memoization) (#325)

### Fixed

- Team: the "share this link directly" invite link now points at the self-contained `/invite/{token}` accept page instead of an email-only `/auth/confirm` URL, so a shared or copied invite no longer 404s to `?error=auth_confirm_missing_params`; re-inviting a removed member works end to end, and the invite dialog is honest about whether an email was actually sent (#340)
- Billing: non-admin members are blocked from the payment/onboarding screens when an organization's subscription lapses (only admins settle billing) (#317)
- Billing: trialing subscriptions are treated as active in the web plan-guard, so trial users aren't gated out of paid features (#285)
- Insights: the visibility score is no longer floored to 0, so sub-1 averages stay visible (#283)
- Site Audit: AI fix recommendations are anchored to the current date instead of drifting to a stale one (#284)
- Traffic: the tracking beacon is sent as `text/plain` so it stays a CORS-safelisted request and isn't silently blocked (#287)

### Docs

- README: added the AI Visibility Glossary to Resources (#318) and listed Scrape.do under Optional Services for the Site Audit page fetcher (#295)
- Documented `SCRAPEDO_API_KEY` and `AUDIT_LLM_MODEL` for Site Audit in the env references (#294)

### Contributors

Thanks to everyone who contributed to this release, including @Peter7896 and @BharadwajKanneveti! 🙌

## [0.1.4] - 2026-06-21

### Added

- Site Audit: AEO/GEO page scoring under Content Optimization — fetches any URL (Scrape.do proxy + JS render) and scores it across 47 weighted signals in five categories (structure, content, authority, E-E-A-T, trust) using deterministic evaluators plus a batched LLM pass, then returns prioritized, AI-written fix recommendations. Runs asynchronously with live progress, a per-audit detail page at `/dashboard/audit/[id]` (re-run + delete), a primary-domain score trend and category breakdown on the hub, and a monthly per-plan quota (#259, #261, #262, #263, #264, #265, #268)
- Server: structured logging — a `pino`-based logger with levels (`LOG_LEVEL`), per-request correlation IDs (`x-request-id` + per-request child loggers), JSON output, and sensitive-header redaction; the per-request access log dropped to `debug` so it's off by default in production (#273, thanks @Pallavikumarimdb)
- Citations: expanded the source-category domain lists so more citations classify into the right bucket (#276, thanks @BharadwajKanneveti)

### Changed

- Performance: dashboard charts (Recharts) are now lazy-loaded via `next/dynamic` with skeleton fallbacks, trimming the initial route JS across Insights, Shopping, Citations, Topics, Traffic, Prompts, and the Agent panel (#281, thanks @BharadwajKanneveti)
- Insights: the date range now defaults to the last 24h instead of all-time (#274, thanks @Srija-65)
- Insights: clearer "Queued — starting automatically" copy when an analysis is waiting behind another run (#280)
- Web: dropped the unused `framer-motion` dependency (#266) and removed a deprecated unused `Project` type (#258) (both thanks @BharadwajKanneveti)

### Fixed

- Tracking: the "Analyze Prompts" action no longer re-analyzes prompts that already have results — closes a double-spend where the same prompts could be submitted several times during the async webhook window (#278)
- Tracking: the analysis progress bar no longer freezes partway on webhook-mode runs — the drain loop now counts only the current run's tasks (not brand-wide orphans), gives up early if delivery stalls, and a periodic sweep clears orphaned pending-task rows (#279)
- Shopping: Microsoft Copilot `shoppingProducts` wrappers are flattened into per-product cards instead of a single "Unknown Product" (#255)
- Web: switching brand tabs no longer flashes a spurious "Failed to fetch" toast from the aborted in-flight request (#257, thanks @gitbasitmalik)

### Tests

- Server: closed the remaining server-side test gaps tracked in #125 (#256, thanks @Pallavikumarimdb)

### Docs

- Added `CRON_SECRET` to both `.env.example` files, with a note that it's cloud-only and must match on the web app and the server (#277, thanks @P-Maheswari)

### Contributors

Huge thanks to everyone who contributed to this release — and a special welcome to first-time contributors @gitbasitmalik, @Srija-65, and @P-Maheswari! 🎉 Thanks also to @Pallavikumarimdb and @BharadwajKanneveti. 🙌

## [0.1.3] - 2026-06-14

### Security

- Internal API routes now enforce org/brand ownership on every request — closed a set of IDOR gaps where a `:brandId` / `:id` / `:jobId` in the URL was trusted without checking it belonged to the caller's organization (tracking, content, and volumes routes) (#246)
- Enabled Row Level Security on previously exposed tables: `jobs` and `prompt_volumes` (server-only, no client policy) and `competitors` / `topics` (org-membership-scoped member policies mirroring `content_opportunities`) (#250)
- The on-demand tracking endpoint (`POST /api/tracking/check`) now goes through the same cloud cost guard as `analyze-new` — inactive subscriptions get 402, daily-cap / cooldown get 429 — so it can no longer bypass quota on cloud (#252)
- Cloro callback (`/cloro/callback`) now verifies the webhook signature before processing (#229)
- Aggregate / row-fetch RPCs flipped to `SECURITY INVOKER` so they run with the caller's RLS context instead of the definer's (#200)
- RBAC: write controls on Manage Prompts / Manage Topics are hidden for non-admin/manager roles, and Settings → Agent Save/Remove is gated behind admin (#141, #142)

### Added

- Shopping: end-to-end Shopping suite — brand-level Shopping mode toggle, ChatGPT Shopping platform, normalized `prompt_result_shopping_cards` with a parser worker, sidebar entry + overview page, My Products / Competitors tabs with brand matching, a card-eligible prompts tab, and Insights isolation (#143, #144, #155, #157, #176, #178; #176 and #178 thanks @Pallavikumarimdb)
- Agent: `render_chart` tool with inline Recharts visualizations in the chat panel (#138)
- Content: monthly quota for content brief generation (#224)
- Citations: "Own domain only" filter to isolate first-party citations (#164, thanks @Pallavikumarimdb)
- Auth: password visibility toggle on the auth forms (#210, thanks @MaitreyeeDeshmukh)
- Onboarding: in-app Product Tour button (#225, thanks @gaoharimran29-glitch)
- MCP: `get_ai_traffic` (#148), `get_prompt_volumes` (#160), `list_shopping_cards` / `get_product_visibility` (#177), and prompt-level performance aggregation (#181) tools — each with a parallel REST endpoint (#148, #177, #181 thanks @Pallavikumarimdb)
- Tests: Vitest infrastructure for both `web/` (#202) and `server/` (#249), plus unit tests for the CSV serializer (#219), `classifyDomain` / hostname helpers (#248), and `parseResponse` / `countBrandMentions` (#251) (all thanks @Pallavikumarimdb)
- CI: lint + CI pipeline for the `server/` package (#201, thanks @Pallavikumarimdb)
- DX: seed now populates raw `prompt_results.shopping_cards` so the demo dashboard shows shopping data out of the box (#232)

### Changed

- Plans: server plan limits now read from the same source of truth as the web app, so cloud quotas stay in sync (#223)
- Sidebar: tighter nav-item density (#166), removed the redundant Settings entry (#167), and moved the collapse toggle above the profile row with a restyle (#168)
- Brands: brand list cards slimmed to a nav-menu shape (#154, #156), typography aligned with the Insights page (#179), softened active-card outline (#175), bolder breadcrumb avatar fallback (#174)
- Agent: today's date is injected into the system prompt so time-window queries ("last 7 days") resolve correctly (#137)

### Fixed

- Brands: page no longer crashes — `buttonVariants` is now server-safe (#230)
- Auth: the full reset-password flow is wired end-to-end (#151, #171)
- Insights: show platform totals (#172, thanks @nanookclaw); group results by platform on both the insights and prompt-detail views (#235, #237, thanks @VrtxOmega); CSV export writes platform display names instead of raw slugs (#234); moved the raw results count out of the page header (#238)
- Tracking: cloud snippet points at `api.ansvisor.com` (#218); Shopping sidebar entry is gated by the active brand instead of org-wide (#170, #173)
- Team settings: show the role label instead of the raw enum value (#147, thanks @akagifreeez)
- UI: ChatGPT avatar stays visible in light mode (#162, thanks @nanookclaw); `PasswordInput` merges caller `className` via `cn` (#212, thanks @MaitreyeeDeshmukh); icon-only buttons across the dashboard now have accessible names (a11y) (#253, thanks @BharadwajKanneveti)
- Billing: removed a stray debug log from the Stripe checkout route (#184, thanks @krishnaprasharkp)
- Self-host: Docker Compose image tags sync with the package version (#185, thanks @xianzuyang9-blip)

### Docs

- Added a Code of Conduct (Contributor Covenant) (#247), a backend `server/` README (#188, thanks @titanniya542-spec), and fork instructions in CONTRIBUTING (#135, thanks @ayobamiseun)
- Repo: GitHub issue forms + PR template (#233); README polish — Resources section, single H1 tagline, product-tour badge, banner image, `www` links, and marking the in-product AI assistant as shipped (#165, #197, #207, #214, #215, #216; thanks @beanscg, @n1dhiparate, @xzlknr)

### Contributors

Huge thanks to everyone who contributed to this release: @Pallavikumarimdb, @MaitreyeeDeshmukh, @n1dhiparate, @nanookclaw, @VrtxOmega, @ayobamiseun, @akagifreeez, @beanscg, @xzlknr, @titanniya542-spec, @xianzuyang9-blip, @krishnaprasharkp, @gaoharimran29-glitch, and @BharadwajKanneveti. 🙌

## [0.1.2] - 2026-05-31

### Added

- In-product AI agent: chat panel grounded in the MCP read tools, available on every cloud plan via BYOK — paste your own Anthropic API key in Settings → Agent. Self-host uses `ANTHROPIC_API_KEY` from env (#120, #121)
- Settings → Agent: org-level Anthropic API key management for cloud customers; AES-256-GCM encrypted at rest, only `last4` + saver metadata visible to org members, save/clear is admin-only (#121)
- MCP: `generate_content_brief` tool that triggers the brief endpoint (#109)
- MCP: `update_opportunity_status` tool for workflow transitions (#110)
- MCP: `get_competitor_comparison` tool with share-of-voice (#116)
- MCP: `list_citations` tool + REST endpoint (#117)
- MCP: `get_visibility_trend` tool (visibility time-series) + REST endpoint (#118)

### Changed

- Insights: aggregate insights data in Postgres instead of pulling rows into Node — meaningful drops in p95 for orgs with large prompt-result tables (#114)
- Repo: renamed from `aeohub/ansvisor` to `ansvisor/ansvisor`; all internal links + docs updated (#102)
- Marketing: removed the in-app `/pricing` page; canonical pricing lives on `ansvisor.com/pricing`, and `/pricing` on the app redirects there (#119)
- CI: ESLint now runs in CI alongside Prettier and TypeScript (#128, thanks @ayobamiseun); the 8 existing lint errors lurking in the codebase were cleared in the same window so the new check stays green (#133)

### Fixed

- Invite flow: clicks on invite emails now route through a new `/auth/confirm` route handler that does server-side `verifyOtp` and writes the session cookie before the user lands on the accept page. The previous flow ejected invitees to `/sign-up`, where Supabase's silent duplicate-signup obfuscation left them with no password set; the accept card now also asks for a password + full name before joining so the user can sign back in (#127, #129, #130)
- Onboarding: align prompts to the selected plan's engine set on Stripe checkout success — Starter customers no longer see Growth-only platforms after upgrading via the onboarding flow (#111)
- Billing: same alignment runs on every plan-change path (PATCH subscription, webhook, downgrade) so prompts stay consistent with the active plan regardless of which surface fired the change (#112)

## [0.1.1] - 2026-05-26

### Added

- MCP server with API keys + `list_brands` and `get_visibility_summary` tools, exposed at `/api/mcp` (#20)
- MCP: `list_prompts` / `get_prompt` and `list_topics` / `get_topic` tools, plus parallel REST endpoints (#35)
- MCP: `list_content_opportunities` / `get_content_opportunity` tools + REST endpoints (#74)
- Anthropic Skills: Ansvisor AEO Coach ships in two flavours — MCP tool for Claude Desktop / Code / Cursor / Zed, and standalone REST for claude.ai web (#23)
- Analytics: PostHog + Vercel Analytics with self-host opt-in posture (#13)
- Analytics: universal user identification and onboarding-funnel instrumentation (#30)
- CSV export buttons on Topics (#53), Prompts (#54), and Answer Engine Insights (#73)
- Citations: searchable prompt combobox filter (#55)
- Sidebar: user profile chip (avatar + name) linking to settings (#52)
- Prompts: Competition column with a 5-bar difficulty meter (#82)
- Tracking: capture Perplexity `shopping_cards` into `prompt_results` (#83)
- Tracking: capture Google AI Mode `shoppingCards` into `prompt_results` (#86)
- Tracking: capture Microsoft Copilot `shoppingCards` into `prompt_results` (#87)
- DX: `supabase/seed.sql` ships a populated local dashboard (one demo org, brand, prompts, ~120 prompt results, competitors, content opportunities, AI traffic logs) — `demo@ansvisor.local` / `demo123` (#75)
- Tooling: Prettier configuration + CI workflow (format check & typecheck) (#80)

### Changed

- README: replaced the intro with a build-in-public manifesto (#90)
- README / docs metadata: tagline updated to "AI Visibility & AI Search Optimization" (#89)
- Docs: rewrote "What is Ansvisor?" around AI Search Visibility / GEO / AEO (#92)
- README: stargazers CTA above "Why Ansvisor?" (#77)
- Onboarding: signout button in the bottom-right corner (#68)
- Settings: contact-us CTA opens the contact page (#81)
- CI: auto-welcome first-time contributors on PRs only (#34, #59)

### Fixed

- Billing: block tracking + features for orgs without an active subscription (#56)
- Citations: group raw model slugs under display names in the Platforms filter (#48)
- Insights: adaptive Y-axis on the Brand vs Competitors chart (#37)
- Insights: silence navigation-cancellation toast (#70)
- MCP: use the app URL for the MCP endpoint (#33)
- UI: ComboboxTrigger overflow — respect caller width and clip long values (#91)
- Onboarding: preserve pending content opportunities (#63)
- UI: sign-in / sign-up header logo points at the marketing site (#57)
- UI: remove unused dashboard layout header (#36)
- Refresh stale package-lock metadata (#51)

## [0.1.0] - 2026-04-09

### Added

- Initial open-source release
- Web frontend (Next.js 16) with dashboard, analytics, and content optimization
- Backend server (Express) with multi-provider AI tracking (ChatGPT, Gemini, Perplexity, Grok, Claude)
- Docker Compose setup for self-hosting
- Multi-language support (13 languages, 18 regions)
- Plan-based feature gating (self-hosted, starter, growth, enterprise)
- Real-time brand visibility monitoring across AI search engines
- Competitor tracking and content optimization suggestions
- Prompt volume analysis
- Stripe integration for cloud billing
