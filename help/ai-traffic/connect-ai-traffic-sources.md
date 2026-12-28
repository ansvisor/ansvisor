---
title: Connect AI traffic data sources
route: /dashboard/traffic
keywords: [tracking snippet, connect google analytics, connect search console, data sources, install snippet, check again, tracking code not detected]
synonyms: [set up ai traffic, add tracking code, link analytics, ga4, gsc, send the snippet to my developer]
plan: all
updated: 2026-12-28
last_checked: 2026-12-28
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/ai-traffic-analytics.mdx]
---
The **Data sources** strip at the top of **AI Traffic & Revenue**' **Overview** tab shows the four sources the page reads, each with its icon and a dot for its state: green when it sends data, amber while it syncs, an empty ring when it isn't connected. A section whose source isn't connected stays on its tab with a **Needs …** tag and a **Connect …** button for that source. Only admins and managers can connect a source.

## What each source adds

- **Tracking snippet**: AI-referred visits, page by page, as they happen.
- **Google Analytics**: AI visits on days the snippet has none, plus engaged visits, key events, revenue and the AI share of all traffic.
- **Google Search Console**: Google clicks, the pages where AI may be taking them, and the Google searches you don't track yet.
- **AI bots**: which AI bots read your pages, from your own Cloudflare, Vercel, Fastly or any server's logs, on the Growth plan and above.

## Add the tracking snippet

Until the snippet is seen on your site, the **Overview** tab opens with **Tracking code not detected on** your domain, the steps to add it and the snippet itself. **Install** in the Data sources strip opens it too; once the snippet is seen, the button reads **Code**. The page fills in your own address and tracking code, so copy it rather than typing it.

Add it to the head of every page you want to track, your 404 page included, so **Broken AI links** can see visitors who land on a missing page. **Email this to my developer** opens your email app with the snippet and steps; **Copy message** copies the same text.

Brand setup doesn't ask for the snippet. Until its first visit, it's among the first **Setup** steps of your **Playbook** in the Action Center. The same snippet is also in **Settings › Brands**, on your brand's **Tracking** tab.

## Check that the snippet works

After you publish it, click **Check again**: Ansvisor reads your home page once and looks for the snippet. Your home page is also checked when the brand is set up, or once when you open this page if it never was and no AI visit has arrived: the card reads **Checking your home page…** meanwhile. The snippet itself adds no request for your other visitors.

The **Tracking snippet** card then reads:

- **Active · last visit …**: an AI-referred visit in the last week;
- **Installed · no AI visits in the last 7 days**: the check found it, or it has sent a visit before;
- **Not detected on** your domain: neither, so the page doesn't show 0 visits as a result.

Added the snippet with a tag manager? The check can't see it in the page, so the card changes with the first AI visit.

## What the snippet collects

The snippet sends nothing for a visitor who didn't come from an AI assistant. For an AI-referred visit it sends the page address, the referrer, the AI source, the browser, its language and screen size, and the page's status as the browser saw it. Ansvisor adds the country.

The snippet sets no cookies, and without conversions it stores nothing in the visitor's browser. The visitor's IP address is never stored.

## Connect Google Analytics and Search Console

Click **Connect** on either card in the Data sources strip and sign in to Google; access is read-only. If the card then reads **Connected · choose a property for this brand**, click **Manage**: that source's panel opens in **Settings › Integrations**, where you pick the property. Connections are shared across your organization.

On a self-hosted server, both cards read **Not set up on this server** until the server has its Google connection keys.

## Connect Fastly AI bot logs

On **AI Traffic & Revenue**, open **Connect** on the **AI bots** card and choose **Fastly HTTPS log stream**. Create the connection and copy its endpoint, bearer header and custom log format. The secret is shown once.

In Fastly, add an **HTTPS logging endpoint**. Use the endpoint from Ansvisor, set the method to **POST**, and add an **Authorization** header with the bearer value. Choose newline-delimited entries and a custom log format, paste the format supplied by Ansvisor, and activate the service configuration. Ansvisor answers the domain-control challenge automatically, so no DNS record is needed.

Fastly sends every request log, including non-bot requests; all records count toward the monthly raw-log cap. Ansvisor stores only requests whose user agent and source IP match a known AI bot and its published ranges.
## When the first numbers arrive

Google Analytics' first numbers arrive in about 15 minutes; up to 14 months of history can take up to 24 hours. Search Console's can take up to 48 hours, because Google reports about two days late.

## Connect Netlify AI bot logs

Netlify log drains are available on Enterprise plans. On **AI Traffic & Revenue**, open **Connect** on the **AI bots** card and choose **Netlify log drain**. Create the connection and copy its endpoint and bearer header. The secret is shown once.

In Netlify, open your site's **Log drains** and add a **General HTTP endpoint** drain. Use the endpoint from Ansvisor, keep the format Netlify suggests for HTTP endpoints, and add the **Authorization** header with the bearer value.

Netlify sends every request log, including non-bot requests; all records count toward the monthly raw-log cap. Ansvisor stores only requests whose user agent and source IP match a known AI bot and its published ranges.

## Connect Akamai AI bot logs

On **AI Traffic & Revenue**, open **Connect** on the **AI bots** card and choose **Akamai DataStream 2**. Create the connection and copy its endpoint, username and password. The password is the secret and is shown once.

In Akamai Control Center, create a DataStream 2 stream for your site's property. Tick the data set fields, and pick the log format and the **Custom HTTPS** destination, as the setup steps in Ansvisor show. Set the endpoint, and set **Authentication** to **Basic** with the username and password.

DataStream sends every request log, including non-bot requests; all records count toward the monthly raw-log cap. Ansvisor stores only requests whose user agent and source IP match a known AI bot and its published ranges.

## Connect AWS CloudFront AI bot logs

On **AI Traffic & Revenue**, open **Connect** on the **AI bots** card and choose **AWS CloudFront**. Create the connection and copy its endpoint, access key and log fields. The access key is the secret and is shown once.

In the AWS console, switch to **US East (N. Virginia)** and create an **Amazon Data Firehose** stream: source **Direct PUT**, destination **HTTP endpoint**. Paste the endpoint and access key, set content encoding to **GZIP** and the buffer hints Ansvisor shows. Then open your CloudFront distribution's **Logging** tab, add an **Amazon Data Firehose** destination with that stream, and pick the output format and fields Ansvisor shows.

CloudFront sends every request log, usually within an hour; all records count toward the monthly raw-log cap. Ansvisor stores only requests whose user agent and source IP match a known AI bot and its published ranges.

## Connect Google Cloud CDN AI bot logs

On **AI Traffic & Revenue**, open **Connect** on the **AI bots** card and choose **Google Cloud CDN**. Create the connection and copy its inclusion filter, endpoint and audience. The audience is the secret and is shown once.

In the Google Cloud console:

1. Turn on logging for the load balancer's backend services, sample rate 1.
2. Create a **Pub/Sub** topic without a default subscription.
3. In **Log Router**, create a sink to that topic with the inclusion filter.
4. Create a service account, without roles.
5. Create a **Push** subscription on the topic with the endpoint. Turn on **Enable authentication**, choose the service account and paste the audience. Set it to **Never expire**.

Only requests that name an AI bot are sent and count toward the monthly raw-log cap. Ansvisor stores only those whose source IP is verified.

After you revoke the connection, delete the subscription too.

## Connect a WordPress site's AI bot requests

On **AI Traffic & Revenue**, open the **AI bots** tab and pick **WordPress**. With another connection already there, choose **Any server (webhook)** under **Manage** instead. Create the connection and copy its endpoint and secret. The secret is shown once.

Install the **Ansvisor AI Bots** plugin from Ansvisor's GitHub repository and activate it. In WordPress, open **Settings › Ansvisor AI bots** and paste the endpoint and the secret. If the site is behind a proxy or CDN, pick the header that carries the visitor's IP.

The plugin sends only AI bot requests, after each page is sent. Pages served from a cache or a CDN in front of WordPress never reach it.
