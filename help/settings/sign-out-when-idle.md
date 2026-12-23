---
title: Sign people out when they're idle
route: /dashboard/settings/team
keywords: [idle timeout, inactivity, sign out, session timeout, automatic logout, security]
synonyms: [log out after inactivity, auto logout, session expires, signed out while away, idle session]
plan: enterprise
updated: 2026-12-23
last_checked: 2026-12-23
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/messages/en.json]
---
Admins can have Ansvisor sign people out after a period without activity, so a computer left open doesn't leave your workspace open. It's in **Settings › Team & access › Sign-in & security**, on the **Sign out when idle** card. It's on Enterprise and agency plans; other plans see the card locked.

## Turning it on

Pick a time under **Sign out after this long without activity**: 15 or 30 minutes, or 1, 2, 4, 8 or 12 hours. Then click **Save**. Pick **Off** and save to turn it off. It applies to everyone in the workspace, Admins included. Open sessions follow the new time from their next page.

## What counts as activity

Moving the mouse, typing, scrolling, touching the screen or opening a page in any Ansvisor tab. Working in one tab keeps all of a person's tabs open.

## The warning

A minute before the limit, a dialog asks **Are you still there?** and counts down. **Stay signed in** keeps the session; **Sign out** ends it now. When time runs out, every open tab signs out and the sign-in page says why. Signing in again returns to the page the person was on.

## What it doesn't affect

It only ends the session in that browser. Other devices keep their own timer. API keys and MCP connections keep working.
