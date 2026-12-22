---
title: Use a different Google account for a brand
route: /dashboard/settings/integrations
keywords: [google account per brand, use the same account, connect another google account, search console per brand, analytics per brand]
synonyms: [different gsc account for a brand, client google account, agency google login, switch google account]
plan: all
updated: 2026-12-22
last_checked: 2026-11-30
owner: Cihan
app_version: 0.3.0
approved: true
sources: [web/messages/en.json]
---
Each brand reads Search Console and Analytics from one Google account. Every brand starts with the workspace's account, the one connected in **Settings › Integrations**. A brand can instead use the same account as another brand, or a Google account of its own, for example a client's.

## Change a brand's Google account

Open the brand's **Settings › Integrations**. Each Google card says which account the brand uses and which other brands use it too. Admins and managers who can see the brand can:

- **Use the same account as…**: pick another brand's account, or the workspace's, without signing in again.
- **Connect another Google account**: sign in with Google in the window that opens. The brand keeps its account until you finish.
- **Disconnect**: the brand stops reading from Google. The workspace's account stays for the other brands.

Changing or disconnecting the account clears the brand's property, since it was picked from the old account. Pick it again from the new account's list.

## See which brand uses which account

In **Settings › Integrations**, click the **Google Search Console** or **Google Analytics** card. In its panel, **Google per brand** lists each brand with its Search Console and Analytics account. Click **Change** to open that brand's settings. The demo brand isn't listed there, or in any other integration's brand list: it only shows sample data.

## When the properties can't be read

If Google says Ansvisor has no access, a box on Google's sign-in screen was left unticked. Click **Disconnect**, then connect again and tick every box Google shows.
