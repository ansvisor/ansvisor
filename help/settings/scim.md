---
title: Provisioning (SCIM and Google Workspace)
route: /dashboard/settings/roles-access
keywords: [SCIM, provisioning, Google Workspace, Google directory, Google groups, SCIM token, SCIM endpoint, Okta, Microsoft Entra ID, Azure AD, automatic provisioning, identity provider, deprovisioning, SCIM groups, group mapping, sync log]
synonyms: [add people from Okta, remove people automatically, sync users from Entra, user provisioning, connect identity provider, replace SCIM token, revoke SCIM token, map a group to a team, set roles from Okta groups, push groups, SCIM log, sync people from Google, add people from Google Workspace, connect Google Admin, sync now, disconnect Google Workspace]
plan: enterprise
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONTRIBUTING.md]
---
With provisioning, your directory adds people to Ansvisor and removes them as they join or leave your company: Okta or Microsoft Entra ID through SCIM, or Google Workspace. It comes with Enterprise and needs company sign-in; see Company sign-in (SSO).

## Before you start

Admins open **Settings › Team & access** and the **Provisioning (SCIM)** tab. If company sign-in isn't connected yet, the tab says so first: ask us to connect it under **Sign-in & security**.

## Create the token

If **Where people come from** shows first, select **Create token** on Okta or Microsoft Entra ID. Under **Connection**, copy the **SCIM endpoint** and select **Create token**. The token is shown once: copy it and paste it, with the endpoint, in your identity provider's SCIM settings. It works for this workspace only, and only for SCIM. Keep it like a password.

We keep only a fingerprint of the token, never the token itself, so we can't show it again.

## What your identity provider does

When you assign someone to Ansvisor, your identity provider adds them, with their work e-mail on one of your company sign-in domains. They join the workspace the first time they sign in with their company account; someone already a member with that e-mail is matched to them at once.

When you unassign or turn someone off, they leave the workspace at once and are signed out. Their work, comments and history stay. Turned back on, they come in again at their next company sign-in. The workspace's last Admin is never removed this way.

## Map groups to teams and roles

Groups your identity provider pushes show under **Groups**, with how many people each has. A group does nothing until you **Map** it: pick a team (or no team), a role (Manager, Analyst, a custom role, or Admin after one more question) and an order. Everyone in the group gets that team and role at once, and so does anyone added to it later.

Someone in several mapped groups gets the one with the lowest order number. Someone who leaves every mapped group goes back to the role for a first company sign-in and no team. People in no mapped group keep what you gave them. Stop using a group with the bin icon. The workspace's last Admin always stays Admin.

## The sync log

**Sync log** lists what your identity provider asked for, or what each Google Workspace sync did, in the last 30 days and what Ansvisor did: people added, turned off or removed, groups and their members, and teams and roles set. **Problems** shows only what was skipped, such as an e-mail outside your company sign-in domains or the last Admin kept. Only Admins see it.

## Set it up in Okta

1. In Okta, open the Ansvisor app you use for company sign-in and turn on **SCIM provisioning**.
2. Under **Provisioning › Integration**, paste the **SCIM endpoint** as the base URL, choose **HTTP Header** authentication and paste the token.
3. Use **Email** as the unique identifier, then **Test Connector Configuration** and save.
4. Under **To App**, turn on **Create Users**, **Update User Attributes** and **Deactivate Users**.
5. Assign people, and under **Push Groups** push the groups you want to map.

## Set it up in Microsoft Entra ID

1. In Entra, open the Ansvisor enterprise application you use for company sign-in and go to **Provisioning**.
2. Set **Provisioning Mode** to **Automatic**. Paste the **SCIM endpoint** as the **Tenant URL** and the token as the **Secret Token**, then **Test Connection** and save.
3. Under **Users and groups**, assign the people and groups to provision.
4. Turn **Provisioning Status** on. Entra syncs about every 40 minutes; **Provision on demand** adds one person now.

## Connect Google Workspace

A workspace has one source: a SCIM token or Google Workspace, never both. Under **Where people come from**, select **Connect** on Google Workspace. A super admin then does three steps in the Google Admin console:

1. Create an admin role with only **Users › Read** and **Groups › Read**.
2. Assign it to Ansvisor's service account, shown in the dialog with a copy button.
3. Paste your customer ID and select **Check and continue**.

Ansvisor gets read-only access, and no password or key of yours. To take access away, remove the role from the service account in Google.

## Pick Google groups

Tick the groups that get Ansvisor; Ansvisor reads no one else. Each ticked group gets a team, a role and an order, as under Groups above. Ansvisor reads them every hour, or now with **Sync now**.

Someone suspended or deleted in Google, or in no ticked group any more, loses access at the next sync; their work stays. If Google refuses or can't be reached, nobody is added or removed. A sync that would remove more than a fifth of the people waits until an Admin confirms it. **Disconnect** stops the reading; people keep their access.

## Replace or revoke it

**Replace** makes a new token and stops the old one at once; paste the new one in your identity provider. **Revoke** stops it: your identity provider can no longer add or remove anyone, and people already in the workspace stay. Both ask first, and both show in the activity log.
