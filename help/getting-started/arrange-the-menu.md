---
title: Hide and move menu rows
route: /dashboard
keywords: [edit menu, menu edit button, hide menu group, move menu group, hide analytics, hide execution, hide menu item, move menu item, reorder menu, rearrange sidebar, customize menu, hidden pages, put back in the menu, left menu order, drag menu, clean up the menu]
synonyms: [remove from sidebar, sort the menu, personalize the navigation, menu too long, where did my page go, missing menu item]
plan: all
updated: 2027-01-02
last_checked: 2027-01-02
owner: Cihan
app_version: 0.5.0
approved: false
sources: [web/src/lib/menu-layout.ts, web/src/components/layout/menu-row.tsx, web/src/components/layout/hidden-rows.tsx]
---

Arrange the left menu the way you work. Your changes are only yours: teammates keep their own menu, and yours is the same on every device and for every brand.

## Edit the menu

Press the sliders button at the bottom of the menu, beside the light and dark switch; point at it and it says **Edit menu**. Every row now shows a grip and a crossed-out eye. Press **Done** when you finish, and they go away. With the menu collapsed to icons, open it first.

## Move a row

While editing, drag the grip at a row's end up or down; a gold line shows where the row will stand. You can also move to the grip with **Tab** and use the up and down arrow keys. A row moves within its own group: an area among the areas of its group, a page among its area's pages, and the rows at the bottom among themselves.

## Move or hide a whole group

A group's title, such as **Analytics & Data**, has the same grip and eye while editing: they move the group above or below the other one, or hide it with everything in it. **Hidden** then lists the group with its pages, which still open from there; its eye brings the whole group back.

## Hide a row

While editing, press the crossed-out eye on a row. **Undo** in the message brings it straight back. Hiding only tidies the menu: the page still opens from a link or the command palette, and its data keeps coming in.

## Open or bring back a hidden row

**Hidden**, above the rows at the bottom of the menu, counts what you hid. Press it to see the list. Press a name to open its page, or the eye to put the row back. **Put them all back** returns everything. A hidden page also has a **Put back in the menu** button at its top.

## On a phone

The phone's menu follows the same order and has the same **Hidden** list. Rows are moved and hidden on a wider screen.

## A page you never hid is missing

An Admin can take sections off a role's or a person's menu, and your work areas in **Settings** can too. **Hidden** doesn't list those.
