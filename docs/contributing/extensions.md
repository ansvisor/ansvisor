# Extension slots

The web app has a small, generic hook for extra modules that a build may include. The public repo includes none, and a self-hosted install needs nothing: leave it as it is.

## The registry

- `web/src/extensions/index.ts` lists the build's extensions. In this repo it exports an empty list.
- `web/src/extensions/server.ts` lists their server-only parts under the same ids: strings, pages and Chat tool rows. In this repo it is empty too. The browser's code never imports it.
- A hosted build may replace both files at build time. Self-host leaves them empty.

The contract is `web/src/lib/extensions/types.ts`. An extension may declare menu items, additions to a few named slots, link tabs and Settings sections (client side), plus strings, pages and Chat tool rows (server side). Each part can require a plan (`minPlan`) or roles (`roles`). Self-hosted passes every plan requirement.

## Where extensions show

| Place                            | Render point                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------- |
| Main menu (sidebar and mobile)   | `useExtensionNav`, items appended to the Analytics or Execution group                  |
| Pages                            | `/dashboard/x/<id>/<path>/…` (`app/[locale]/(dashboard)/dashboard/x/[...slug]`)        |
| Tracked Prompts row menu         | `<ExtensionSlot name="prompts.tracked.rowMenu" />`                                     |
| A prompt's positions panel       | `<ExtensionTabTriggers />` and `<ExtensionTabContents />` for `prompts.positions.tabs` |
| Content › Opportunities row menu | `<ExtensionSlot name="content.opportunities.itemActions" />`                           |
| Visibility tab bar               | `useExtensionLinkTabs`, links to the extension's pages                                 |
| Settings                         | `useExtensionSettingsSections`, entries after the app's own sections                   |

With the registry empty, every place renders nothing, the menu is the same object, and the reserved route answers 404.

### What each slot is handed

Each slot's props are a typed context of fields the host row or panel already has:

- `prompts.tracked.rowMenu` (`PromptRowContext`): `brandId`, `promptId`, `promptText`, `topicId` (or null) and `regions` (the location codes the prompt is tracked in).
- `content.opportunities.itemActions` (`OpportunityItemContext`): `brandId`, `opportunityId`, `title`, `type`, `status`, `promptId` (or null) and `topicName` (or null). The row has no topic id.
- `prompts.positions.tabs` (`PromptPanelContext`): `brandId` (or null), `promptId`, `from`, `to` and `region` (or null for every location).

### Link tabs

A link tab shows as selected while the address open now is its page or a path under it. `BrandVisibilityTabs` reads the address itself. An extension page that draws the tab bar can also pass `extensionPath`.

### Settings sections

`settings` entries add a section to Settings' list, after the app's own, at `/dashboard/settings/x-<extension id>-<section id>`. The section's component gets `{ brandId }` (the brand picked in the app, or null). An entry is listed and opened only while the extension is on for the workspace and the viewer's plan and role pass its `minPlan` and `roles`. Otherwise its address opens Account.

Strings go in the server part's `messages`. They are never merged into the app's message bundle. The dashboard layout hands `ExtensionsProvider` only the ids and strings of the extensions on for the viewer's organization. Slots read them with `useExtensionText()`, and so can an extension's own components. A workspace an extension is off for gets none of its strings, labels or page code in props or the page payload.

The client-side part (menu entries, slot components, link tabs and Settings sections) is in the browser's code of a build that lists it. Keep it to label keys, generic icons and small components, and load anything larger with `next/dynamic`. Pick neutral extension ids, because ids appear in addresses.

## Chat tools

Chat tool rows are listed for the server by `extensionChatTools(organizationId)` in `web/src/lib/extensions/server.ts`. Chat reads them through `web/src/lib/chat/registry/extension-tools.ts`:

- A run's rows are `runChatTools(organizationId)`: Chat's own `CHAT_TOOLS`, plus the rows of the extensions on for that organization. With none on, it is `CHAT_TOOLS` itself.
- Each row goes through the same approval precedence as Chat's own: `minRole`, `excludeRoles`, `planGate`, `brandOf`, the brand scope and the mode.
- A read is always untrusted data and taints the run. Its name may not be one of the trusted or workspace reads.
- A write always shows an approval card, in every mode, Full auto included (policy Ask, `alwaysCard`), whatever the row declares.
- Execute rows, rows that go live on their own and rows that run without a session are dropped. So is a row whose name or label key is already one of Chat's.
- A waiting card is found again by `chatToolFor(name, organizationId)` (Approve, Skip, Slack and the grouped approvals).

Extension rows are not listed on Settings › Chat, so their policy can't be changed there. Their steps use the generic step label.

## Turning it on

All of these are read on the server only, at request time:

- `EXTENSIONS_ENABLED`: off unless `true`.
- `EXTENSIONS_ORGS`: organization ids, comma-separated. Empty means every organization.
- `EXTENSIONS_IDS`: extension ids, comma-separated. Empty means every listed extension.

## Backend proxy

`/api/x/<id>/…` forwards to `EXTENSIONS_SERVICE_URL/<id>/…`. Without `EXTENSIONS_SERVICE_URL` and `EXTENSIONS_SERVICE_SECRET` (at least 16 characters) it answers 404.

- Only a signed-in member of an organization the extension is on for gets through. Otherwise it answers 401, 403 or 404.
- Changes (POST, PUT, PATCH, DELETE) are refused with 402 while the workspace is read-only.
- Only `accept`, `accept-language`, `content-type`, `if-match` and `if-none-match` are forwarded. Cookies, authorization and other tokens never are. Only `content-type`, `etag` and `last-modified` come back.
- The request carries `x-ansvisor-user-id`, `-org-id`, `-role`, `-plan`, `-brand-ids` (sorted, comma-separated), `-timestamp` (Unix seconds), `-nonce` (16 random bytes as 32 lower-case hex characters, new for every request) and `-content-sha256`.
- `x-ansvisor-signature` is `v1=` plus the lower-case hex HMAC-SHA256, under the secret, of this canonical string: these lines joined by `\n` (no trailing newline):

  ```text
  <METHOD, upper case>
  <path with its query, as sent to the service, e.g. /<extension id>/items?q=1>
  <x-ansvisor-timestamp>
  <x-ansvisor-nonce>
  <x-ansvisor-content-sha256>
  x-ansvisor-user-id:<value>
  x-ansvisor-org-id:<value>
  x-ansvisor-role:<value>
  x-ansvisor-plan:<value>
  x-ansvisor-brand-ids:<value>
  ```

- The service should rebuild the string from what it received, compare the signature in constant time, refuse a timestamp outside its window (for example 5 minutes), and refuse a nonce it has already seen within that window.
- Bodies over 1 MB get 413. A service that hasn't started answering in 15 seconds gets 504.
