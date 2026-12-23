---
title: Set up company sign-in (SSO) for your team
route: /dashboard/settings/team
keywords: [sso, saml, company sign-in, only company sign-in, enforce sso, okta, entra id, google workspace, default role]
synonyms: [require sso, force company login, turn off passwords for my team, new people role sso, who can still log in with a password]
plan: enterprise
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.4.0
approved: false
sources: [web/messages/en.json]
---
With company sign-in, your team signs in to Ansvisor through your company's identity provider (Okta, Microsoft Entra ID, Google Workspace or another SAML 2.0 system). Admins manage it in **Settings › Team & access › Sign-in & security**.

## Connecting it

Ansvisor connects company sign-in with your IT team: write to support. Once it's connected, the tab shows the e-mail domains it covers.

## Only company sign-in

Turn on **Only company sign-in** and people on your domains can no longer sign in with a password, Google or GitHub; they're asked to use **Continue with company account**. Admins can always sign in another way, so you can get back in if your identity provider is down. People on other domains, such as an agency, keep signing in as before.

## New people

Pick the role (**Manager** or **Analyst**) and the brands someone gets the first time they sign in. It doesn't change anyone already in the workspace; change roles later under **Members**.
