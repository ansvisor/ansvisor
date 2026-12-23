---
title: Custom roles
route: /dashboard/settings/roles-access
keywords: [custom roles, custom role, new role, edit role, delete role, permissions, roles and permissions, based on, content editor role]
synonyms: [make my own role, limit what someone can do, role that can publish but not change prompts, narrower role, fine-grained permissions]
plan: enterprise
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [CONTRIBUTING.md]
---
A custom role gives people only some of what a built-in role can do, for example a role that publishes content but doesn't change prompts. Custom roles come with Enterprise and the agency plans; on other plans, **Roles & permissions** shows a lock instead.

## Make a role

Admins make roles in **Settings › Team & access**, on the **Roles & permissions** tab, with **New role**. Give it a name, pick what it is **Based on** (**Manager** or **Analyst**), and tick its permissions.

A custom role never does more than its base: data access follows the base role, and only the base's permissions can be ticked. **Invite people and change their role** and **Billing, plan, AI credit and storage packs** need **Manager** as base. Seeing the workspace is always on.

Some things stay with Admins and are never in a custom role: roles and teams, company sign-in, Chat's rules, connections and keys, and deleting a brand. A workspace has up to 20 custom roles.

## Give someone a role

In **Members**, pick the custom role from the person's role picker; custom roles are listed after the built-in ones. The person's role becomes the role's base, and they can do only what the custom role allows, in the app and in Chat. Picking a built-in role takes the custom role away.

Someone with **Invite people and change their role** can only give roles and brands they have themselves, and never Admin.

## Change or delete a role

Each role's card shows its base and how many people hold it. **Edit** changes its name, description and permissions; people see the change on their next page. A role keeps its base: for another base, make a new role.

**Delete role** asks first. People who held it go back to the base role, with all that role can do.
