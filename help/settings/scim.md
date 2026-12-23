---
title: Provisioning (SCIM)
route: /dashboard/settings/roles-access
keywords: [SCIM, provisioning, SCIM token, SCIM endpoint, Okta, Microsoft Entra ID, Azure AD, automatic provisioning, identity provider, deprovisioning]
synonyms: [add people from Okta, remove people automatically, sync users from Entra, user provisioning, connect identity provider, replace SCIM token, revoke SCIM token]
plan: enterprise
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONTRIBUTING.md]
---
With SCIM, your identity provider (Okta or Microsoft Entra ID) adds people to Ansvisor and removes them as they join or leave your company. It comes with Enterprise and needs company sign-in; see Company sign-in (SSO).

## Before you start

Admins open **Settings › Team & access** and the **Provisioning (SCIM)** tab. If company sign-in isn't connected yet, the tab says so first: ask us to connect it under **Sign-in (SSO)**.

## Create the token

Under **Connection**, copy the **SCIM endpoint** and select **Create token**. The token is shown once: copy it and paste it, with the endpoint, in your identity provider's SCIM settings. It works for this workspace only, and only for SCIM. Keep it like a password.

We keep only a fingerprint of the token, never the token itself, so we can't show it again.

## What your identity provider does

When you assign someone to Ansvisor, your identity provider adds them, with their work e-mail on one of your company sign-in domains. They join the workspace the first time they sign in with their company account; someone already a member with that e-mail is matched to them at once.

When you unassign or turn someone off, they leave the workspace at once and are signed out. Their work, comments and history stay. Turned back on, they come in again at their next company sign-in. The workspace's last Admin is never removed this way.

## Replace or revoke it

**Replace** makes a new token and stops the old one at once; paste the new one in your identity provider. **Revoke** stops it: your identity provider can no longer add or remove anyone, and people already in the workspace stay. Both ask first, and both show in the activity log.
