---
title: Roles: who can do what
route: /dashboard/settings/roles-access
keywords: [roles, invite a teammate, share with a teammate, who can do what, admin, manager, analyst, agency partner, permissions, roles and access, team and access, team, invite member, pending invitations, remove member, admin switches, requests]
synonyms: [user roles, team permissions, why is a button missing, read-only role, access levels, change someone's role]
plan: all
updated: 2026-12-25
last_checked: 2026-12-25
owner: Cihan
app_version: 0.3.0
approved: true
sources: [CONTRIBUTING.md]
---

Everyone in your workspace has one of four roles: **Admin**, **Manager**, **Analyst** or **Agency partner**. Admins set roles in **Settings › Team & access** (**Team** where Chat is off). A button your role can't use isn't shown.

## Team & access

The page has three tabs: **Members**, **Roles & permissions** and **Requests**. Admins invite people with **Invite member** at the top. The invite e-mail reaches existing accounts too; if none can be sent, you get a link.

**Members** says how many seats are used and on which plan; point at its **(i)** for what the plan includes and how much of the AI limit is used. Each person's row shows their role, brands, what the role does through Chat (point at it for the full words) and when they last signed in. An admin changes someone's role from the picker in their row; **Remove**, the bin icon, shows when you point at a row. Nobody changes or removes themselves. Pending invitations are listed below.

**Requests** lists the Ask your Admin requests from Chat and Settings, with how many wait for an admin; its **(i)** explains how they work.

## Share a finding with a teammate

The first time your brand has something worth showing a colleague, a small window says what was found: a competitor ahead of you on prompts, prompts you lost in AI answers this week, or a visitor an AI assistant sent to your site. Type a teammate's email and click **Invite**: they join as an Analyst, with the same invitation as **Invite member**, and you can change their role later.

It shows once, never on the first page you open, and only to people who can invite, never on the demo brand or while the workspace is read-only. **Not now** brings it back after 14 days; closing it with the cross, **Don't show again** or sending an invitation hides it for good.

## Roles & permissions

Four cards sum up each role in a sentence. Below them, a table lists what each role can do in the app and in Chat, marked **READ**, **WRITE**, **EXECUTE** or **NEVER**.

On Enterprise and the agency plans, **Custom roles** sit at the top of this tab, above the four cards: roles an Admin builds from single permissions, each on Manager or Analyst. See the Custom roles article for how they work.

The **Teams** tab, on the same plans, gives each team its brands and an AI share; see Teams.

**Admin switches** sit under the table: **Managers can publish and send** and **Members can use Full auto**. Only admins flip them; everyone else sees how they stand. Point at a switch's **(i)** for what it does. When some publishing groups are off, the switch says which; turning it on allows them all. **Settings › Chat** has a switch for each group.

## What everyone can do

Every role reads the dashboards, prompts, citations, mentions and reports, and asks Chat. The daily work is everyone's too:

- the **Action Center**: sending findings to it, and working on actions and tasks;
- writing in the **Content Editor**;
- running a **Site Audit**.

Agency partners can do what Analysts can.

## What admins and managers do

Admins and Managers also:

- add and change prompts, topics and competitors, and the prompts' locations;
- run tracking now;
- generate suggestions, opportunities, briefs, Improve and tasks, which use the plan's AI allowance;
- send to your webhook and your CMS, and archive or delete;
- approve brand facts, and change a brand's settings and connections.

Through Chat, they make changes to the workspace, each after a card they confirm.

## What only admins do

Only Admins change billing and the plan, invite people, change roles and remove people, and set Chat's rules and the AI provider keys. They can let Managers change menus in **Menu access**. On Enterprise, they also set up **Provisioning (SCIM)**, so your identity provider adds and removes people; see Provisioning (SCIM).
