# GA4 conversions (cloud only)

Google Ads learns which ad click became a customer from GA4 conversions. On the official cloud, the app sends GA4 the same property www uses. It does this only when `NEXT_PUBLIC_IS_CLOUD=true` and `NEXT_PUBLIC_GA4_MEASUREMENT_ID` is set. Without both, nothing loads and nothing is sent; that covers every self-hosted install. The code is in `web/src/lib/ga4`.

## What is sent

| Event | From | When |
| --- | --- | --- |
| `sign_up` `{method}` | the browser | once per account, on its first signed-in page |
| `trial_start` `{plan, value, currency}` | the browser | once per account, on the admin's first page while the workspace is trialing |
| `purchase` `{transaction_id, value, currency, items}` | the server (Measurement Protocol) | once per workspace, for its first paid Stripe invoice |

- Only the account's id goes to Google (`user_id`), never an e-mail address or a name.
- Accounts made before `GA4_EVENTS_SINCE` are never sent the browser events.

## Once, and never twice

- **Browser events:** the server claims each event in the account's `app_metadata` (`ga4_sign_up_at`, `ga4_trial_start_at`) before the browser sends it (`claimGa4Events`). A page that fails to send an event, for example because of an ad blocker, misses it; no page ever sends it twice.
- **`purchase`:** claimed by a row in `ga4_purchases` (00589). The table has one row per workspace and one per invoice, written before sending. A workspace that paid an invoice before this went live never gets one for a renewal.

## Where the ad click comes from

- **The ad click:** www adds `ft_gclid`, `ft_src`, `ft_med`, `ft_cmp` and `ft_lp` to sign-up links. The sign-up and sign-in pages keep them in the `ans_ad_click` cookie after checking each value's characters and length.
  - Without `ft_*`, those pages read an ad's own `gclid` (or `gbraid` / `wbraid`) and `utm_*`, with the page as the landing page.
  - A kept click with a click id is never replaced by one without.
  - The app's address (`/`) keeps its query on the way to sign-in.
  - An e-mail sign-up also sends the click with the account (`user_metadata.signup_ad_click`), for a confirmation link opened in another browser. It is checked again when read.
- **The compare page's tool:** `?from=<tool>` on a sign-up link, checked against the list in `web/src/lib/import-tools.ts`; anything else is dropped. It travels the same way (the `ans_from_tool` cookie, `user_metadata.signup_from_tool`), is stored as `app_metadata.from_tool`, and goes to PostHog's `signed_up` as `from_tool`. Self-hosted installs keep it too; it only opens setup's import.
- **What the first signed-in page does with it:**
  - stores the ad click in the account's `app_metadata` (`ad_click`), together with the GA client id from `_ga` (`ga_client_id`);
  - adds the ad click to PostHog's `signed_up` as `ft_*` properties.
- **The `purchase` event's client id:** the stored `ga_client_id`. If none was stored, it uses `<user id>.0`.

## Consent

- **EU/EEA, UK, CH, IS, LI and NO:** all four consent types default to `denied`.
- **Elsewhere:** they default to `granted`.
- **Cookie banner:** the app has none yet. Adding one, or a privacy-policy line, is the owner's call.

## Settings

| Variable | Where | What |
| --- | --- | --- |
| `NEXT_PUBLIC_GA4_MEASUREMENT_ID` | web (Vercel) | `G-…`, the same as www |
| `GA4_API_SECRET` | web server (Vercel, not public) | Measurement Protocol secret; never in the browser or logs |

The `purchase` event is sent from the web app's Stripe webhook, so `GA4_API_SECRET` must be set where that webhook runs, which is the web app's environment.

## Checking

1. Open www with `?utm_source=test&utm_medium=cpc&utm_campaign=test-attr`, click "Start for Free" and make a test account.
2. In GA4 › Admin › DebugView, see `sign_up`. Then start a trial and see `trial_start`.
3. Delete the test account.
