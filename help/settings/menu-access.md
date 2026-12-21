---
title: Choose who sees which menu sections
route: /dashboard/settings/menu-access
keywords: [menu access, hide menu sections, role menu, customize menu, sidebar sections, page tabs, open an area, close an area, menu arrow, menu preview, connect ai apps, mcp button]
synonyms: [hide pages from users, left menu per role, restrict menu, simplify sidebar, hide the mcp button]
plan: all
updated: 2026-12-21
last_checked: 2026-12-16
owner: Cihan
app_version: 0.3.0
approved: true
sources: [docs/guides/menu-access.mdx, web/src/components/layout/sidebar.tsx, web/src/config/dashboard.ts]
---
**Menu access** in Settings decides which sections are on each person's left menu, so everyone sees the part of Ansvisor they use. It only hides: a section off someone's menu still opens from a link, and what their role can do there doesn't change. Point at the **(i)** beside the page's subtitle for these rules. Ansvisor opens on **Prompts › Tracked Prompts**, or on the Action Center's **Today** tab for someone whose menu leaves Prompts off. To change what someone can do, change their role in **Settings › Team & access**.

The page has three tabs: **Roles**, **People** (with how many people it lists) and **Who can change**.

## Areas and their pages

The left menu lists the areas under **Analytics & Data** (track, measure and discover) and **Execution** (act, improve and win). In light mode the titles are dark and bold so the two sections stand apart; a short grey line under each title says what it is for.

**Visibility**, **Prompts**, **Action Center**, **Content** and **Site Audit** have pages, listed under the area in the menu and as the tabs at the top of its page, such as **Mentions** and **Citations** under **Visibility**, or **Pages** and **Issues** under **Site Audit**. Click the area to open its first page. The area you're in opens by itself; the arrow at the right of an area opens or closes its pages, and the menu remembers your choice on this browser. With the menu narrowed to icons, only the areas show. A page off someone's menu is off their tabs too.

## Choose what each role sees

The **Roles** tab lists the menu's sections in its groups: **Chat**, **Analytics & Data**, **Execution** and **Bottom of the menu**. Pages that are tabs now (**Mentions**, **Citations** and **Products** under **Visibility**, **Agents** under **Action Center**) sit indented under their area, marked **tab**, as does **Lost this week**, the Overview's Lost prompts page. **Lost this week** got its own line in December 2026: a role that had **Overview** off sees it until you untick it too. Each role has a column, headed by how many sections it sees, such as **12 of 14**. Tick what a role sees; each box is saved as you click it.

- **Admin** always sees **Everything**.
- **Action Center** is on everyone's menu and can't be turned off.
- **Use a set…** fills a role's column from a work area's ready-made set, or **Everything**. Adjust it from there.

Until an admin hides something, every role sees every section.

## Connect AI apps (MCP)

**Connect AI apps (MCP)**, under **Bottom of the menu**, is the **MCP** button at the foot of the left menu. Untick it to take the button off a role's menu. Only the button goes: MCP keeps working for that role, with the role's own rights, and **Settings › MCP & API Keys** still connects apps. A ready-made set leaves this box as it is.

## Preview a role's menu

**Preview**, beside the table, shows the left menu a role ends up with. Pick **Manager**, **Analyst** or **Agency Partner**. It lists each area with the tabs it keeps, and the **MCP** button when it stays, and changes as you tick boxes.

It follows the same rules as the left menu, for the brand you have open and your plan. A person's own changes and work areas can change their menu further.

## Change one person's menu

The **People** tab lists everyone but the admins, with their role, the work areas they picked, their menu and how many sections it keeps. A menu reads like **Analyst's menu**, or **Custom: +Prompts, −Content** when it differs from their role's. The **(i)** explains how a menu is built.

Click **Customize** to tick or untick a section for that person alone, even one their role hides. Each change is marked **shown for them** or **hidden for them**, and saved as you click. **Use Analyst's menu**, named after their role, takes their changes back.

## Who can change menus

Admins always change menus, and can let managers do it too: in the **Who can change** tab, switch a manager on. That manager then sees **Menu access** in Settings, and nothing else of the admins' settings. They change what each role sees and every non-admin's menu, never an admin's. With no managers yet, **Open Team** takes you to **Team & access** to give someone the Manager role.

Only admins choose who changes menus. A manager who becomes another role stops changing menus.

## How a menu is worked out

A person's menu is their role's sections, changed by their own exceptions from **People**, then narrowed to the sections of their work areas, when they picked any. Work areas never take **Connect AI apps** off.

**Action Center** always stays, and nobody takes a section off an admin's menu; only an admin's own work areas narrow it. A section added to Ansvisor later is on everyone's menu until someone hides it. **Portfolio**, first in the menu for anyone who can see two brands or more, isn't a section: menus and work areas don't hide it.
