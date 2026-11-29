# Extension slots

The web app has a small, generic hook for extra modules that a build may include. The public repo includes none, and a self-hosted install needs nothing: leave it as it is.

## The registry

- `web/src/extensions/index.ts` lists the build's extensions. In this repo it exports an empty list.
- `web/src/extensions/server.ts` lists their server-only parts under the same ids: strings, pages and Chat tool rows. In this repo it is empty too. The browser's code never imports it.
- A hosted build may replace both files at build time. Self-host leaves them empty.

The contract is `web/src/lib/extensions/types.ts`. An extension may declare menu items, additions to a few named slots and link tabs (client side), plus strings, pages and Chat tool rows (server side). Each part can require a plan (`minPlan`) or roles (`roles`). Self-hosted passes every plan requirement.

## Where extensions show

| Place                            | Render point                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------- |
| Main menu (sidebar and mobile)   | `useExtensionNav`, items appended to the Analytics or Execution group                  |
| Pages                            | `/dashboard/x/<id>/<path>/…` (`app/[locale]/(dashboard)/dashboard/x/[...slug]`)        |
| Tracked Prompts row menu         | `<ExtensionSlot name="prompts.tracked.rowMenu" />`                                     |
| A prompt's positions panel       | `<ExtensionTabTriggers />` and `<ExtensionTabContents />` for `prompts.positions.tabs` |
| Content › Opportunities row menu | `<ExtensionSlot name="content.opportunities.itemActions" />`                           |
| Visibility tab bar               | `useExtensionLinkTabs`, links to the extension's pages                                 |

With the registry empty, every place renders nothing, the menu is the same object, and the reserved route answers 404.

Strings go in the server part's `messages`. They are never merged into the app's message bundle. The dashboard layout hands `ExtensionsProvider` only the ids and strings of the extensions on for the viewer's organization. Slots read them with `useExtensionText()`, and so can an extension's own components. A workspace an extension is off for gets none of its strings, labels or page code in props or the page payload.

The client-side part (menu entries, slot components and link tabs) is in the browser's code of a build that lists it. Keep it to label keys, generic icons and small components, and load anything larger with `next/dynamic`. Pick neutral extension ids, because ids appear in addresses.

Chat tool rows are listed for the server by `extensionChatTools(organizationId)` in `web/src/lib/extensions/server.ts`. Chat's run loop doesn't read them yet.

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
- The request carries `x-ansvisor-user-id`, `-org-id`, `-role`, `-plan`, `-brand-ids` (sorted, comma-separated), `-timestamp` (Unix seconds) and `-content-sha256`.
- `x-ansvisor-signature` is `v1=` plus the hex HMAC-SHA256, under the secret, of these lines joined by `\n`: the method, the path with its query, the timestamp, the body's SHA-256, and each identity header as `name:value`, as listed above. The service should check it and refuse an old timestamp.
- Bodies over 1 MB get 413. A service that hasn't started answering in 15 seconds gets 504.
