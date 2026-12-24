---
title: Allow access only from your company's IP addresses
route: /dashboard/settings/team
keywords: [ip allowlist, allowed ip addresses, office network, vpn, restrict access, ip range, cidr]
synonyms: [only open from the office, block other networks, limit login by ip, access closed from this network, api key 403]
plan: enterprise
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/messages/en.json]
---
With an IP allowlist, your workspace opens only from the networks you list, such as your office or your company VPN. Admins manage it in **Settings › Team & access › Sign-in & security**, under **Allowed IP addresses**.

## Adding addresses

Write one address (for example 203.0.113.7) or a range (203.0.113.0/24), add a label such as "Head office" and click **Add**. **Add my IP** adds the address you're on right now. The list holds up to 100 addresses.

## Turning it on

Turn on **Allow access only from these addresses** and confirm. Your current address must be in the list first, so you can't lock yourself out, and you can't remove the entry you're connected through. A change reaches everyone within about 30 seconds.

## What people on other networks see

Someone signed in from another network sees **Access closed from this network**, with their address. They can connect to the VPN and click **Try again**, or ask an admin to add the address. API keys and MCP connections used from elsewhere are refused too, so add the addresses of tools like Zapier. Signing in itself and Ansvisor's e-mails aren't affected.

## Seeing what happened

Turning the list on or off, adding and removing addresses, and refused requests are all written to the **Activity log**, under **Security**.
