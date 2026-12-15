# @adonis-agora/payments-dashboard

## 1.0.1

### Patch Changes

- [#336](https://github.com/DavideCarvalho/adonis-agora-payments/pull/336) [`4c14210`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/4c142106a66ba17871ce5e57bbfd976b2ba1f80b) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - chore(deps): refresh dependency versions within patch/minor ranges.

## 1.0.0

### Major Changes

- [#222](https://github.com/DavideCarvalho/adonis-agora-payments/pull/222) [`b57fa20`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/b57fa209cf7da05b6c26eebb8ced5341d85eaa67) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Dashboard `authorize` adopts the shared Agora console contract, and the console behaves like every other Agora console.
  
  - `authorize` takes an inline function, an authorizer class (built through the container, so `@inject()` works), or a lazy import `() => import('#policies/console_access')`. An authorizer may answer `{ redirectTo }`: a `302` for page navigations, `401 { error: 'unauthenticated', redirectTo }` for API calls. A throw is a `403`.
  - With `authorize` omitted the console is open outside production and answers every request with `403` in production, and the app logs one warning at boot: ``[@adonis-agora/payments] console has no `authorize` configured: it is open outside production and denies every request in production. Set `authorize` in config/payments_dashboard.ts.``
  - `PAYMENTS_DASHBOARD_TOKEN` is removed, with the `x-payments-token` header and the `?token=` query param, and `defaultAuthorize` is no longer exported. For token access use the new `authorizeByToken({ token: env.get('CONSOLE_TOKEN') })`, which checks `Authorization: Bearer <token>` in constant time and answers `401` otherwise. An empty token throws when the config loads.
  - API denials from `authorize` answer `{ error: 'forbidden' }` (`403`) or `{ error: 'unauthenticated' }` (`401`, was `'unauthorized'`).
  - `dashboardAuth` is removed, with no alias: the built-in login page, `GET|POST <path>/login`, `POST <path>/session`, `GET <path>/logout`, the signed session cookie and its `login`/`session` hooks, and the exports `resolveDashboardAuth`, `performLogin`, `performSession`, `readSession`, `sanitizeReturnTo`, `SESSION_COOKIE_NAME`, `signSessionCookie`, `verifySessionCookie`, `renderLoginPage` and the types `DashboardAuthOptions`, `ResolvedDashboardAuth`, `AuthMode`, `LoginHook`, `LoginOutcome`, `SessionHook`, `SessionOutcome`, `DashboardSession`, `DashboardSessionUser`, `SignOptions`, `VerifyOptions`, `InjectedAuth`. Sign-in is your app's own: gate the console in `authorize` and return `{ redirectTo: '/login' }` for a signed-out visitor. `ResolvedPaymentsDashboardConfig` has no `dashboardAuth`, and the injected page config no `auth`.
  - The console UI has no Sign out link. On a `401` from its API it follows the body's `redirectTo`, or reloads the console page so the server answers the navigation.
  - Refunds and dispute resolutions are recorded against the app's signed-in user (`ctx.auth.user`'s `email`, `name` or `id`), `bearer` for a token caller, else unattributed.
  - The access-denied page drops the `session-required` reason; `loginHref` is only what you pass in `accessDenied`.
  
  Exported from `@adonis-agora/payments/dashboard`: `ConsoleAuthorize`, `ConsoleAuthorizer`, `ConsoleAuthorizerClass`, `ConsoleAuthorizeResult`, `resolveConsoleAuthorize`, `authorizeByToken`. `ResolvedPaymentsDashboardConfig['authorize']` is now `ConsoleAuthorize | null`. The payments client endpoint (`config/payments_client.ts`) and payment-driver tokens are unchanged.

- [#237](https://github.com/DavideCarvalho/adonis-agora-payments/pull/237) [`66d22c9`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/66d22c97f1c287de431cd0ca01ae9c8904b667f4) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console list endpoints use the `@adonis-agora/filter` wire format. `GET <path>/api/{payments,subscriptions,disputes,webhook-events,customers,audit}` take `filter[field]=value` (exact, one value), an optional `sort` limited to the list's one order, and `page`/`size`, and answer `{ data, meta: { total, perPage, currentPage, lastPage, firstPage } }` with a real total. Unknown filter fields, unsupported operators and other sorts answer `400`. The payments `reference` lookup is `filter[externalReference]`, the disputes work list is `filter[dueWithin]` with its total in `meta.total`. `BillingStore` count reads take the list filters (`PaymentCountQuery`, `SubscriptionCountQuery`, `DisputeCountQuery`, `WebhookEventCountQuery`) and a new `countCustomers` is required. The bundled console builds its requests with `@adonis-agora/filter-client` and pages with the real total.

- [#220](https://github.com/DavideCarvalho/adonis-agora-payments/pull/220) [`198495f`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/198495f227b18603e0082687d1d7b116eccac4f5) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - 1.0. The 0.x aliases are removed. See "Migrating to 1.0" in the docs.
  
  - `@adonis-agora/payments`: `Payment.pixQrCode` is removed. Use `Payment.pixQrCodeImage`.
  - `@adonis-agora/payments`: `Payment.pixCopiaECola` and `CheckoutSession.pixCopiaECola` are removed. Use `pixCode`. No driver sets the old names any more.
  - `@adonis-agora/payments`: the `billing.durable` config option is removed. Use `billing.dispatcher` (`true` → `'durable'`, `false` → `'in-process'`). A config that still sets `durable` fails at boot with a message naming the replacement. The `configure` stub now writes `dispatcher: 'auto'`.
  - `@adonis-agora/payments`: the payments client endpoint's default `authorize`/`owner` read only `ctx.auth.user`; the `ctx.auth.getUser()` probe (old authkit-client) is removed. Pass your own `authorize`/`owner` for any other auth shape.
  - `@adonis-agora/payments`: `PROVIDER_SCAN_CAP` is no longer exported from `@adonis-agora/payments/dashboard`.
  - `@adonis-agora/payments-dashboard`: the SPA no longer reads the `window.__PAYMENTS_BASE__` / `__PAYMENTS_API__` / `__PAYMENTS_CURRENCY__` / `__PAYMENTS_AUTH__` globals; config comes only from the provider's JSON data block. Without a block it falls back to `/payments`, the server's default mount (was `/payments-dashboard`).
  - `@adonis-agora/payments-dashboard`: the `react` / `react-dom` peers are dropped. The console ships prebuilt with React bundled.
  - The optional `@adonis-agora/durable` peer is widened to `>=0.1.0 <2.0.0 || >=1.0.0-rc.0 <2.0.0`.
  - All packages require Node `>=24` (tested on 24 and 26).

### Minor Changes

- [#263](https://github.com/DavideCarvalho/adonis-agora-payments/pull/263) [`1b64797`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/1b647976717980423b691f45eaf224d1a8b0350a) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The console's lists page by cursor, so a deep page costs what the first one does and no page counts the whole table.
  
  - `GET <api>/payments`, `/subscriptions`, `/customers`, `/webhook-events`, `/audit` and `/disputes` (the log) accept `first`/`after` and answer `{ data, meta: { nextCursor, prevCursor, hasNext, hasPrev } }`. They seek past `(created_at, id)` with no `COUNT(*)`. `page`/`size` keep the offset envelope and its `meta.total`. Subscriptions sends its two status counts (`past_due`, failing renewals) on the first page only. The Disputes work list (`dueWithin`) keeps `page`/`size`.
  - `BillingStore` list queries take an optional `keyset: { after }`: newest first by `(createdAt, id)`, `size + 1` rows. Both built-in stores implement it. The offset order now breaks ties on `created_at` by `id` too, so rows written in the same instant no longer repeat or go missing across pages.
  - The console pages with Previous/Next and keeps the walked cursors in the URL (`#/payments?after=…`), so back/forward and shared links still work. The lists no longer show a row total.
  - New migration `add_billing_list_indexes` (published by `configure`), plus `createBillingListIndexes` / `dropBillingListIndexes`. It adds `(created_at, id)` on audit events, customers, disputes and subscriptions, and `(status, created_at)` on disputes, built `CONCURRENTLY` on Postgres. Opt-in: run it once on existing installs (see Production → Indexes).
  - Fix: `node ace configure @adonis-agora/payments`, `make:billable` and `make:webhook-handler` failed to render their stubs: unescaped backticks in the comments broke the stub template. A spec now renders every stub through the real engine.

- [`c31d1a8`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/c31d1a870ecbc16871be77e1d98c1b787145009a) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The console follows the viewer's capabilities: actions the viewer may not run are disabled with the reason, using the shared console capability rules (write implies read; a `*` counts only as the last segment of a capability). Ships with the federated-console authentication changes.

- [#276](https://github.com/DavideCarvalho/adonis-agora-payments/pull/276) [`fad3326`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/fad332634e85407ddeb447680a3fac167561db67) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console timestamps: the Customers and Subscriptions lists show a **Created** column and the Disputes log an **Updated** column (full instant on hover, `—` when unknown); the payment and subscription details show both Created and Updated.

- [#275](https://github.com/DavideCarvalho/adonis-agora-payments/pull/275) [`6ec8a64`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/6ec8a64d2e911a65603127675153539d52a4461c) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Federated console. An app that runs payments standalone (its own gateways, credentials, webhooks and billing store) can appear in another app's payments console, typically the Hub's: list it under `apps` in `config/payments_dashboard.ts` (`store: { connection, schema }`, `controlPlane: { connection, prefix }`, `actions`, `timeoutMs`) and the console reads its billing tables through a store that refuses every write, masking document numbers (`***.456.789-**`), reducing payment methods to brand + last 4 and dropping raw payloads, PIX codes and anything named like a credential. Every action (refund, cancel/resume/re-price a subscription, retry a webhook event, resolve a dispute) is a console command on the owning app's Redis (`<prefix>-payments-console`): exactly one instance claims it and runs it through its own console handlers, gateway and audit trail, with the Hub's viewer as the actor. The owning app opts in with `consoleCommands` in `config/payments.ts`, every action off unless listed in `consoleCommands.actions`; the console's `authorize` must also grant the viewer the action's capability (new `capabilities` field, e.g. `payments:refund`) and may limit the apps with a new `apps` field. Every federated action needs an `Idempotency-Key`: the owning app runs a key once and answers a retry with the first answer (Stripe also gets the key). New routes `GET /api/apps` and `POST /api/subscriptions/:id/cancel|resume|reprice` (also for the console's own subscriptions); every API route takes `?app=`. The console gets an App picker with a federated badge and notice, and disables the actions of a browse-only app.

- [#225](https://github.com/DavideCarvalho/adonis-agora-payments/pull/225) [`da2bcf4`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/da2bcf4419969d8f2b30baddca089db33a18a8aa) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Organizations as tenants. With tenancy on in `@adonis-agora/context` (payments' new `tenancy` option defaults to `'inherit'`; nothing changes while it is off): `ensureCustomer` with a store and no `owner` records the active organization as the owner; `payments.currentOwner()` / `payments.currentCustomer()` answer the active organization's customer, else the signed-in user's (`userOwnerType`, default `'User'`); metered usage with no `customerId` is the current customer's; `payments.scopedStore()` confines reads to the current organization; app webhook handlers run inside the organization that owns the customer. The console's `authorize` may answer `tenants: '*' | string[]`; reads are confined to the viewer's organizations, `?tenant=` picks one (a pick outside the grant reads as empty and is audited), and the SPA gains an Organization picker. Store reads accept `owners` (custom stores opt in with `ownerScoping: true`). `payments:sync` gains `--tenant`, `--backfill-owner`, `--owner-id` and `--owner-key`.

- [#240](https://github.com/DavideCarvalho/adonis-agora-payments/pull/240) [`3d9ffe3`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/3d9ffe3c3dcc85dc3776c61e8fa29366be80c292) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The payments console now runs on the shared Agora console kit, with the same look as the other Agora consoles.
  
  - Shell: a left sidebar grouped into MONITOR (Overview, Activity), BILLING (Payments, Subscriptions, Customers, Disputes) and INTEGRATIONS (Webhook events). It becomes a drawer at phone width. The topbar holds the page title, the organization picker and ⌘K search. The footer shows the signed-in user, a light/dark toggle and sign-out. The centered max-width layout is gone, and the accent is cyan `#22d3ee`. Viewing a single organization still hides Activity and Webhook events.
  - Pages: each page has a header, metric cards, and tables on the kit's DataTable with skeleton rows, empty states and pagers. Error boundaries wrap every page and region. Payment and subscription details open as a side sheet, and refund and dispute outcome use the kit dialogs. Light mode works. The fonts (Sora and JetBrains Mono) are bundled, so there are no Google Fonts requests.
  - Server: the page's data block gains `search`, `viewer` and `signOut`. A new `viewer(ctx)` config option sets the user row, and without it the console reads `ctx.auth.user`. A new `signOut` option sets the sign-out, and without it the console uses the sign-out authkit announces on the `agora.consoles` registry. A POST sign-out carries `request.csrfToken`. `renderIndexHtml` takes these shell fields as its fifth argument, and a bare switcher config still works there.

- [#228](https://github.com/DavideCarvalho/adonis-agora-payments/pull/228) [`7f8a8a2`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/7f8a8a2d3560d5aca56dfc7fb20e59f7277021c4) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The payments console joins the Agora console switcher. It registers itself in the app's `'agora.consoles'` registry (created by whichever console boots first), and its heading becomes a menu to the other Agora consoles the viewer may open, each checked with that console's own `authorize` (300 ms each, in parallel; `ctx.agoraProbe` is `true` while they run). Ctrl/Cmd-K searches every console the viewer may open; payments answers payments (gateway id or reference), customers (gateway id or owner id) and subscriptions (gateway id or reference, opening that subscription), only within the organizations the viewer may see. New routes: `GET <path>/api/consoles` and `GET <path>/api/consoles/search?q=`, behind the console's `authorize`. `registerAgoraConsole` is exported from `@adonis-agora/payments/dashboard` for consoles an app mounts itself. Nothing changes for an app with a single console.

- [#228](https://github.com/DavideCarvalho/adonis-agora-payments/pull/228) [`7f8a8a2`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/7f8a8a2d3560d5aca56dfc7fb20e59f7277021c4) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The payments console can open one subscription in full (`#/subscriptions/<id>`): its state, plan and amount, trial and period dates, cancellation and renewal failures, the customer it bills, the payments charged for it, the deliveries naming them, and what people did to it. Rows of the subscriptions list open it, the customers screen links to a customer's subscriptions (`#/subscriptions?customer=<id>`), and a subscription found by the Ctrl/Cmd-K search opens it directly.

- [#227](https://github.com/DavideCarvalho/adonis-agora-payments/pull/227) [`78d6fdf`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/78d6fdfbff204063059b3a8157a43db8cb42c973) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - A webhook retry from the payments console is now recorded in the activity trail as `webhook.retried`, with who ran it (the console viewer, or `mcp:<caller>` from the dev MCP tools: both paths write the same row), the gateway, and the event's type and previous error. The retry response carries the audit row. The Activity screen can filter retries.

- [#262](https://github.com/DavideCarvalho/adonis-agora-payments/pull/262) [`1aa545a`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/1aa545aad30d751a0f573bbf0b03e7320b88859e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console filters now live in the URL, so a filtered view can be shared, bookmarked and reloaded, and back/forward step through it: status, gateway and page on Payments, Subscriptions, Disputes, Webhook events and Activity, the Payments lookup, the Customers gateway and owner id, the webhook event type, the Disputes horizon and the Overview period. They sit in the hash's query next to the `status`/`customer` seeds the health panel already wrote (`#/payments?status=failed&provider=asaas&page=2`); a value at its default is left out, so existing links open as before, and opening a payment or a subscription keeps the list's filters.

### Patch Changes

- [#247](https://github.com/DavideCarvalho/adonis-agora-payments/pull/247) [`8386171`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/8386171c4602cc2d900917ee0cd1d4daf17d6351) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console sidebar matches the old authkit admin console exactly (Agora console kit): nav rows are 32px with no gap between them, section labels and the brand/switcher header use authkit's spacing, the footer role shows as sent (no forced uppercase), and the theme toggle sits left-aligned with a 13px icon next to a 26px sign-out button.

- [#244](https://github.com/DavideCarvalho/adonis-agora-payments/pull/244) [`4bef1ba`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/4bef1badc96be5684d467a88b69033fe91f7821d) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Server: the `agora.consoles` registry accepts the `flags` and `cms` icon keys, so those consoles show their own tile instead of `generic`. Console: the console switcher shows the CMS console with its own orange tile and glyph, and the kit gains a 16px `DocumentIcon`; the collapsible nav section toggle has a test pinning its focus ring (Agora console kit round 3).

- [#255](https://github.com/DavideCarvalho/adonis-agora-payments/pull/255) [`a728e0b`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/a728e0ba00e8b4f5d7959ef0b1f08f7b2d742eaa) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The console kit gains charts on TanStack Charts (`agora-kit/charts`: TimeSeriesChart, BarChart, Sparkline, DonutChart) with a themed tooltip on hover and keyboard focus. No chart in this console uses it yet; nothing changes on screen and its JS bundle stays the same (the chart styles add a few lines of CSS).

- [#267](https://github.com/DavideCarvalho/adonis-agora-payments/pull/267) [`8f9f728`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/8f9f72838b9cb59f98346d1892f5335c54e753c8) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console ⌘K: arrow keys now visibly move the selection. The highlighted item was styled with a bare `data-selected:` (cmdk marks every item `true` or `false`) and with the dialog's own surface color, so moving looked like nothing happened.

- [#269](https://github.com/DavideCarvalho/adonis-agora-payments/pull/269) [`b5d56d0`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/b5d56d0a4da4db0bc60c9199869b263f2ced5d47) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console: creatable comboboxes keep the typed text when you leave the field, and server-side suggestions no longer wipe what you are typing.

- [#268](https://github.com/DavideCarvalho/adonis-agora-payments/pull/268) [`5da31db`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/5da31db51c41e8eac56ac5d14514d7768004d04d) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console: the webhook events "Type" filter is a select with autocomplete (type `refund` to find `payment.refunded`), over the event types the ledger has received. Adds the kit's `ComboSelect` / `ComboMultiSelect`.

- [#256](https://github.com/DavideCarvalho/adonis-agora-payments/pull/256) [`4c8a8ab`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/4c8a8ab232c12e3e94853058eb6c3be617375a09) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - ⌘K now navigates: it lists every page of the console's sidebar and every other Agora console you can open ("Go to Workflows", found by "durable" too), matched case- and accent-insensitively, before the console's own commands and the cross-console search hits. ⌘K opens even without a search endpoint, and shows the pages and consoles before anything is typed.

- [#272](https://github.com/DavideCarvalho/adonis-agora-payments/pull/272) [`65dfff0`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/65dfff022c9a2fc69d1d062d3e3164b769041867) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The Organization picker is now the kit's shared header picker, the same as telescope's: the noun on the left, a searchable list, and a chip when there is one organization or none. Going to another console keeps `?app=` / `?tenant=`, through the switcher, ⌘K or search. Back/forward to an entry with another `?tenant=` now updates the picker and reads the data again for it.

- [#273](https://github.com/DavideCarvalho/adonis-agora-payments/pull/273) [`c402d11`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/c402d110d5c26ff67338675a0b3d56594c3bd718) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Scope picker: the button is named "App: Hub" / "Organization: Globex" for screen readers, search also matches the hint, the highlight stays on a real option when the list shrinks, and focus returns to the button after a pick.

## 1.0.0-rc.20

### Minor Changes

- [`c31d1a8`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/c31d1a870ecbc16871be77e1d98c1b787145009a) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The console follows the viewer's capabilities: actions the viewer may not run are disabled with the reason, using the shared console capability rules (write implies read; a `*` counts only as the last segment of a capability). Ships with the federated-console authentication changes.

## 1.0.0-rc.19

### Minor Changes

- [#276](https://github.com/DavideCarvalho/adonis-agora-payments/pull/276) [`fad3326`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/fad332634e85407ddeb447680a3fac167561db67) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console timestamps: the Customers and Subscriptions lists show a **Created** column and the Disputes log an **Updated** column (full instant on hover, `—` when unknown); the payment and subscription details show both Created and Updated.

## 1.0.0-rc.18

### Minor Changes

- [#275](https://github.com/DavideCarvalho/adonis-agora-payments/pull/275) [`6ec8a64`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/6ec8a64d2e911a65603127675153539d52a4461c) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Federated console. An app that runs payments standalone (its own gateways, credentials, webhooks and billing store) can appear in another app's payments console, typically the Hub's: list it under `apps` in `config/payments_dashboard.ts` (`store: { connection, schema }`, `controlPlane: { connection, prefix }`, `actions`, `timeoutMs`) and the console reads its billing tables through a store that refuses every write, masking document numbers (`***.456.789-**`), reducing payment methods to brand + last 4 and dropping raw payloads, PIX codes and anything named like a credential. Every action (refund, cancel/resume/re-price a subscription, retry a webhook event, resolve a dispute) is a console command on the owning app's Redis (`<prefix>-payments-console`): exactly one instance claims it and runs it through its own console handlers, gateway and audit trail, with the Hub's viewer as the actor. The owning app opts in with `consoleCommands` in `config/payments.ts`, every action off unless listed in `consoleCommands.actions`; the console's `authorize` must also grant the viewer the action's capability (new `capabilities` field, e.g. `payments:refund`) and may limit the apps with a new `apps` field. Every federated action needs an `Idempotency-Key`: the owning app runs a key once and answers a retry with the first answer (Stripe also gets the key). New routes `GET /api/apps` and `POST /api/subscriptions/:id/cancel|resume|reprice` (also for the console's own subscriptions); every API route takes `?app=`. The console gets an App picker with a federated badge and notice, and disables the actions of a browse-only app.

## 1.0.0-rc.17

### Patch Changes

- [#273](https://github.com/DavideCarvalho/adonis-agora-payments/pull/273) [`c402d11`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/c402d110d5c26ff67338675a0b3d56594c3bd718) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Scope picker: the button is named "App: Hub" / "Organization: Globex" for screen readers, search also matches the hint, the highlight stays on a real option when the list shrinks, and focus returns to the button after a pick.

## 1.0.0-rc.16

### Patch Changes

- [#272](https://github.com/DavideCarvalho/adonis-agora-payments/pull/272) [`65dfff0`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/65dfff022c9a2fc69d1d062d3e3164b769041867) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The Organization picker is now the kit's shared header picker, the same as telescope's: the noun on the left, a searchable list, and a chip when there is one organization or none. Going to another console keeps `?app=` / `?tenant=`, through the switcher, ⌘K or search. Back/forward to an entry with another `?tenant=` now updates the picker and reads the data again for it.

## 1.0.0-rc.15

### Patch Changes

- [#269](https://github.com/DavideCarvalho/adonis-agora-payments/pull/269) [`b5d56d0`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/b5d56d0a4da4db0bc60c9199869b263f2ced5d47) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console: creatable comboboxes keep the typed text when you leave the field, and server-side suggestions no longer wipe what you are typing.

## 1.0.0-rc.14

### Patch Changes

- [#268](https://github.com/DavideCarvalho/adonis-agora-payments/pull/268) [`5da31db`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/5da31db51c41e8eac56ac5d14514d7768004d04d) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console: the webhook events "Type" filter is a select with autocomplete (type `refund` to find `payment.refunded`), over the event types the ledger has received. Adds the kit's `ComboSelect` / `ComboMultiSelect`.

## 1.0.0-rc.13

### Patch Changes

- [#267](https://github.com/DavideCarvalho/adonis-agora-payments/pull/267) [`8f9f728`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/8f9f72838b9cb59f98346d1892f5335c54e753c8) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console ⌘K: arrow keys now visibly move the selection. The highlighted item was styled with a bare `data-selected:` (cmdk marks every item `true` or `false`) and with the dialog's own surface color, so moving looked like nothing happened.

## 1.0.0-rc.12

### Minor Changes

- [#263](https://github.com/DavideCarvalho/adonis-agora-payments/pull/263) [`1b64797`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/1b647976717980423b691f45eaf224d1a8b0350a) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The console's lists page by cursor, so a deep page costs what the first one does and no page counts the whole table.
  
  - `GET <api>/payments`, `/subscriptions`, `/customers`, `/webhook-events`, `/audit` and `/disputes` (the log) accept `first`/`after` and answer `{ data, meta: { nextCursor, prevCursor, hasNext, hasPrev } }`. They seek past `(created_at, id)` with no `COUNT(*)`. `page`/`size` keep the offset envelope and its `meta.total`. Subscriptions sends its two status counts (`past_due`, failing renewals) on the first page only. The Disputes work list (`dueWithin`) keeps `page`/`size`.
  - `BillingStore` list queries take an optional `keyset: { after }`: newest first by `(createdAt, id)`, `size + 1` rows. Both built-in stores implement it. The offset order now breaks ties on `created_at` by `id` too, so rows written in the same instant no longer repeat or go missing across pages.
  - The console pages with Previous/Next and keeps the walked cursors in the URL (`#/payments?after=…`), so back/forward and shared links still work. The lists no longer show a row total.
  - New migration `add_billing_list_indexes` (published by `configure`), plus `createBillingListIndexes` / `dropBillingListIndexes`. It adds `(created_at, id)` on audit events, customers, disputes and subscriptions, and `(status, created_at)` on disputes, built `CONCURRENTLY` on Postgres. Opt-in: run it once on existing installs (see Production → Indexes).
  - Fix: `node ace configure @adonis-agora/payments`, `make:billable` and `make:webhook-handler` failed to render their stubs: unescaped backticks in the comments broke the stub template. A spec now renders every stub through the real engine.

## 1.0.0-rc.11

### Minor Changes

- [#262](https://github.com/DavideCarvalho/adonis-agora-payments/pull/262) [`1aa545a`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/1aa545aad30d751a0f573bbf0b03e7320b88859e) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console filters now live in the URL, so a filtered view can be shared, bookmarked and reloaded, and back/forward step through it: status, gateway and page on Payments, Subscriptions, Disputes, Webhook events and Activity, the Payments lookup, the Customers gateway and owner id, the webhook event type, the Disputes horizon and the Overview period. They sit in the hash's query next to the `status`/`customer` seeds the health panel already wrote (`#/payments?status=failed&provider=asaas&page=2`); a value at its default is left out, so existing links open as before, and opening a payment or a subscription keeps the list's filters.

## 1.0.0-rc.10

### Patch Changes

- [#256](https://github.com/DavideCarvalho/adonis-agora-payments/pull/256) [`4c8a8ab`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/4c8a8ab232c12e3e94853058eb6c3be617375a09) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - ⌘K now navigates: it lists every page of the console's sidebar and every other Agora console you can open ("Go to Workflows", found by "durable" too), matched case- and accent-insensitively, before the console's own commands and the cross-console search hits. ⌘K opens even without a search endpoint, and shows the pages and consoles before anything is typed.

## 1.0.0-rc.9

### Patch Changes

- [#255](https://github.com/DavideCarvalho/adonis-agora-payments/pull/255) [`a728e0b`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/a728e0ba00e8b4f5d7959ef0b1f08f7b2d742eaa) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The console kit gains charts on TanStack Charts (`agora-kit/charts`: TimeSeriesChart, BarChart, Sparkline, DonutChart) with a themed tooltip on hover and keyboard focus. No chart in this console uses it yet; nothing changes on screen and its JS bundle stays the same (the chart styles add a few lines of CSS).

## 1.0.0-rc.8

### Patch Changes

- [#247](https://github.com/DavideCarvalho/adonis-agora-payments/pull/247) [`8386171`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/8386171c4602cc2d900917ee0cd1d4daf17d6351) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console sidebar matches the old authkit admin console exactly (Agora console kit): nav rows are 32px with no gap between them, section labels and the brand/switcher header use authkit's spacing, the footer role shows as sent (no forced uppercase), and the theme toggle sits left-aligned with a 13px icon next to a 26px sign-out button.

## 1.0.0-rc.7

### Patch Changes

- [#244](https://github.com/DavideCarvalho/adonis-agora-payments/pull/244) [`4bef1ba`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/4bef1badc96be5684d467a88b69033fe91f7821d) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Server: the `agora.consoles` registry accepts the `flags` and `cms` icon keys, so those consoles show their own tile instead of `generic`. Console: the console switcher shows the CMS console with its own orange tile and glyph, and the kit gains a 16px `DocumentIcon`; the collapsible nav section toggle has a test pinning its focus ring (Agora console kit round 3).

## 1.0.0-rc.6

### Minor Changes

- [#240](https://github.com/DavideCarvalho/adonis-agora-payments/pull/240) [`3d9ffe3`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/3d9ffe3c3dcc85dc3776c61e8fa29366be80c292) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The payments console now runs on the shared Agora console kit, with the same look as the other Agora consoles.
  
  - Shell: a left sidebar grouped into MONITOR (Overview, Activity), BILLING (Payments, Subscriptions, Customers, Disputes) and INTEGRATIONS (Webhook events). It becomes a drawer at phone width. The topbar holds the page title, the organization picker and ⌘K search. The footer shows the signed-in user, a light/dark toggle and sign-out. The centered max-width layout is gone, and the accent is cyan `#22d3ee`. Viewing a single organization still hides Activity and Webhook events.
  - Pages: each page has a header, metric cards, and tables on the kit's DataTable with skeleton rows, empty states and pagers. Error boundaries wrap every page and region. Payment and subscription details open as a side sheet, and refund and dispute outcome use the kit dialogs. Light mode works. The fonts (Sora and JetBrains Mono) are bundled, so there are no Google Fonts requests.
  - Server: the page's data block gains `search`, `viewer` and `signOut`. A new `viewer(ctx)` config option sets the user row, and without it the console reads `ctx.auth.user`. A new `signOut` option sets the sign-out, and without it the console uses the sign-out authkit announces on the `agora.consoles` registry. A POST sign-out carries `request.csrfToken`. `renderIndexHtml` takes these shell fields as its fifth argument, and a bare switcher config still works there.

## 1.0.0-rc.5

### Major Changes

- [#237](https://github.com/DavideCarvalho/adonis-agora-payments/pull/237) [`66d22c9`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/66d22c97f1c287de431cd0ca01ae9c8904b667f4) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Console list endpoints use the `@adonis-agora/filter` wire format. `GET <path>/api/{payments,subscriptions,disputes,webhook-events,customers,audit}` take `filter[field]=value` (exact, one value), an optional `sort` limited to the list's one order, and `page`/`size`, and answer `{ data, meta: { total, perPage, currentPage, lastPage, firstPage } }` with a real total. Unknown filter fields, unsupported operators and other sorts answer `400`. The payments `reference` lookup is `filter[externalReference]`, the disputes work list is `filter[dueWithin]` with its total in `meta.total`. `BillingStore` count reads take the list filters (`PaymentCountQuery`, `SubscriptionCountQuery`, `DisputeCountQuery`, `WebhookEventCountQuery`) and a new `countCustomers` is required. The bundled console builds its requests with `@adonis-agora/filter-client` and pages with the real total.

## 1.0.0-rc.4

### Minor Changes

- [#228](https://github.com/DavideCarvalho/adonis-agora-payments/pull/228) [`7f8a8a2`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/7f8a8a2d3560d5aca56dfc7fb20e59f7277021c4) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The payments console joins the Agora console switcher. It registers itself in the app's `'agora.consoles'` registry (created by whichever console boots first), and its heading becomes a menu to the other Agora consoles the viewer may open, each checked with that console's own `authorize` (300 ms each, in parallel; `ctx.agoraProbe` is `true` while they run). Ctrl/Cmd-K searches every console the viewer may open; payments answers payments (gateway id or reference), customers (gateway id or owner id) and subscriptions (gateway id or reference, opening that subscription), only within the organizations the viewer may see. New routes: `GET <path>/api/consoles` and `GET <path>/api/consoles/search?q=`, behind the console's `authorize`. `registerAgoraConsole` is exported from `@adonis-agora/payments/dashboard` for consoles an app mounts itself. Nothing changes for an app with a single console.

- [#228](https://github.com/DavideCarvalho/adonis-agora-payments/pull/228) [`7f8a8a2`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/7f8a8a2d3560d5aca56dfc7fb20e59f7277021c4) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The payments console can open one subscription in full (`#/subscriptions/<id>`): its state, plan and amount, trial and period dates, cancellation and renewal failures, the customer it bills, the payments charged for it, the deliveries naming them, and what people did to it. Rows of the subscriptions list open it, the customers screen links to a customer's subscriptions (`#/subscriptions?customer=<id>`), and a subscription found by the Ctrl/Cmd-K search opens it directly.

## 1.0.0-rc.3

### Minor Changes

- [#227](https://github.com/DavideCarvalho/adonis-agora-payments/pull/227) [`78d6fdf`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/78d6fdfbff204063059b3a8157a43db8cb42c973) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - A webhook retry from the payments console is now recorded in the activity trail as `webhook.retried`, with who ran it (the console viewer, or `mcp:<caller>` from the dev MCP tools: both paths write the same row), the gateway, and the event's type and previous error. The retry response carries the audit row. The Activity screen can filter retries.

## 1.0.0-rc.2

### Minor Changes

- [#225](https://github.com/DavideCarvalho/adonis-agora-payments/pull/225) [`da2bcf4`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/da2bcf4419969d8f2b30baddca089db33a18a8aa) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Organizations as tenants. With tenancy on in `@adonis-agora/context` (payments' new `tenancy` option defaults to `'inherit'`; nothing changes while it is off): `ensureCustomer` with a store and no `owner` records the active organization as the owner; `payments.currentOwner()` / `payments.currentCustomer()` answer the active organization's customer, else the signed-in user's (`userOwnerType`, default `'User'`); metered usage with no `customerId` is the current customer's; `payments.scopedStore()` confines reads to the current organization; app webhook handlers run inside the organization that owns the customer. The console's `authorize` may answer `tenants: '*' | string[]`; reads are confined to the viewer's organizations, `?tenant=` picks one (a pick outside the grant reads as empty and is audited), and the SPA gains an Organization picker. Store reads accept `owners` (custom stores opt in with `ownerScoping: true`). `payments:sync` gains `--tenant`, `--backfill-owner`, `--owner-id` and `--owner-key`.

## 1.0.0-rc.1

### Major Changes

- [#222](https://github.com/DavideCarvalho/adonis-agora-payments/pull/222) [`b57fa20`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/b57fa209cf7da05b6c26eebb8ced5341d85eaa67) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Dashboard `authorize` adopts the shared Agora console contract, and the console behaves like every other Agora console.
  
  - `authorize` takes an inline function, an authorizer class (built through the container, so `@inject()` works), or a lazy import `() => import('#policies/console_access')`. An authorizer may answer `{ redirectTo }`: a `302` for page navigations, `401 { error: 'unauthenticated', redirectTo }` for API calls. A throw is a `403`.
  - With `authorize` omitted the console is open outside production and answers every request with `403` in production, and the app logs one warning at boot: ``[@adonis-agora/payments] console has no `authorize` configured: it is open outside production and denies every request in production. Set `authorize` in config/payments_dashboard.ts.``
  - `PAYMENTS_DASHBOARD_TOKEN` is removed, with the `x-payments-token` header and the `?token=` query param, and `defaultAuthorize` is no longer exported. For token access use the new `authorizeByToken({ token: env.get('CONSOLE_TOKEN') })`, which checks `Authorization: Bearer <token>` in constant time and answers `401` otherwise. An empty token throws when the config loads.
  - API denials from `authorize` answer `{ error: 'forbidden' }` (`403`) or `{ error: 'unauthenticated' }` (`401`, was `'unauthorized'`).
  - `dashboardAuth` is removed, with no alias: the built-in login page, `GET|POST <path>/login`, `POST <path>/session`, `GET <path>/logout`, the signed session cookie and its `login`/`session` hooks, and the exports `resolveDashboardAuth`, `performLogin`, `performSession`, `readSession`, `sanitizeReturnTo`, `SESSION_COOKIE_NAME`, `signSessionCookie`, `verifySessionCookie`, `renderLoginPage` and the types `DashboardAuthOptions`, `ResolvedDashboardAuth`, `AuthMode`, `LoginHook`, `LoginOutcome`, `SessionHook`, `SessionOutcome`, `DashboardSession`, `DashboardSessionUser`, `SignOptions`, `VerifyOptions`, `InjectedAuth`. Sign-in is your app's own: gate the console in `authorize` and return `{ redirectTo: '/login' }` for a signed-out visitor. `ResolvedPaymentsDashboardConfig` has no `dashboardAuth`, and the injected page config no `auth`.
  - The console UI has no Sign out link. On a `401` from its API it follows the body's `redirectTo`, or reloads the console page so the server answers the navigation.
  - Refunds and dispute resolutions are recorded against the app's signed-in user (`ctx.auth.user`'s `email`, `name` or `id`), `bearer` for a token caller, else unattributed.
  - The access-denied page drops the `session-required` reason; `loginHref` is only what you pass in `accessDenied`.
  
  Exported from `@adonis-agora/payments/dashboard`: `ConsoleAuthorize`, `ConsoleAuthorizer`, `ConsoleAuthorizerClass`, `ConsoleAuthorizeResult`, `resolveConsoleAuthorize`, `authorizeByToken`. `ResolvedPaymentsDashboardConfig['authorize']` is now `ConsoleAuthorize | null`. The payments client endpoint (`config/payments_client.ts`) and payment-driver tokens are unchanged.

## 1.0.0-rc.0

### Major Changes

- [#220](https://github.com/DavideCarvalho/adonis-agora-payments/pull/220) [`198495f`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/198495f227b18603e0082687d1d7b116eccac4f5) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - 1.0. The 0.x aliases are removed. See "Migrating to 1.0" in the docs.
  
  - `@adonis-agora/payments`: `Payment.pixQrCode` is removed. Use `Payment.pixQrCodeImage`.
  - `@adonis-agora/payments`: `Payment.pixCopiaECola` and `CheckoutSession.pixCopiaECola` are removed. Use `pixCode`. No driver sets the old names any more.
  - `@adonis-agora/payments`: the `billing.durable` config option is removed. Use `billing.dispatcher` (`true` → `'durable'`, `false` → `'in-process'`). A config that still sets `durable` fails at boot with a message naming the replacement. The `configure` stub now writes `dispatcher: 'auto'`.
  - `@adonis-agora/payments`: the payments client endpoint's default `authorize`/`owner` read only `ctx.auth.user`; the `ctx.auth.getUser()` probe (old authkit-client) is removed. Pass your own `authorize`/`owner` for any other auth shape.
  - `@adonis-agora/payments`: `PROVIDER_SCAN_CAP` is no longer exported from `@adonis-agora/payments/dashboard`.
  - `@adonis-agora/payments-dashboard`: the SPA no longer reads the `window.__PAYMENTS_BASE__` / `__PAYMENTS_API__` / `__PAYMENTS_CURRENCY__` / `__PAYMENTS_AUTH__` globals; config comes only from the provider's JSON data block. Without a block it falls back to `/payments`, the server's default mount (was `/payments-dashboard`).
  - `@adonis-agora/payments-dashboard`: the `react` / `react-dom` peers are dropped. The console ships prebuilt with React bundled.
  - The optional `@adonis-agora/durable` peer is widened to `>=0.1.0 <2.0.0 || >=1.0.0-rc.0 <2.0.0`.
  - All packages require Node `>=24` (tested on 24 and 26).

## 0.5.2

### Patch Changes

- [#179](https://github.com/DavideCarvalho/adonis-agora-payments/pull/179) [`6968caf`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/6968cafa9897c05669886d0472f35ca82111c228) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - perf: memoize the `Intl.NumberFormat`/`Intl.DateTimeFormat` instances behind the money, count and date cell formatters instead of constructing a new one per cell on every refetch (~20-50x cheaper per formatted value).

## 0.5.1

### Patch Changes

- [#176](https://github.com/DavideCarvalho/adonis-agora-payments/pull/176) [`97fa0f6`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/97fa0f6b687f521befc24a0f157358e528382bef) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Faster, race-free webhook ledger and indexed console reads.
  
  - **Concurrent duplicate deliveries no longer answer `500`.** The ledger claim is now the `INSERT` on the unique `gateway_event_id`: when a gateway redelivers while the first attempt is still running, exactly one delivery runs and the others answer as redeliveries instead of failing on the constraint (which made the gateway retry yet again). Re-claiming a `failed` event is a conditional `UPDATE`, so two concurrent retries cannot both re-run it. A new `payment.succeeded` delivery takes 4 database round trips instead of 6.
  - **Payment timeline is an indexed lookup.** `billing_webhook_events` gains `payment_gateway_id` (added automatically, or by re-running the published migration), filled from the normalized event's `gatewayId` on `payment.*` events. `listWebhookEventsForPayment` matches on it; rows recorded before the column existed are still found by the payload substring scan. The dashboard reports `events.matchedBy: 'payment-gateway-id'`. A delivery that is about another payment but whose payload merely mentions this one is no longer listed.
  - **Indexes.** Usage indexes now end in `recorded_at` (and `(recorded_at, meter)` serves the overview), so `usage().remaining()` reads only the window instead of every row the owner ever recorded; the three superseded usage indexes are dropped. New indexes on `status`/`created_at` (payments, webhook events, subscriptions), `created_at`, and `(status, paid_at)` for revenue.
  - **Dashboard correctness.** `?provider=` is applied by the store on the payments, subscriptions and webhook-event pages, so rows older than the 1000 newest are no longer missing (`meta.truncated` is always `false`). A payment's disputes are read with the new `listDisputes({ paymentGatewayId })` filter instead of being picked out of the newest 50 disputes.
  - **Fewer gateway calls on redelivery.** Mercado Pago and Mollie (next-gen) drivers implement the new optional `webhookEventIds()`: with a webhook secret configured, a redelivery of an event the ledger already holds is answered without fetching the resource again.
  - Woovi's RSA public key is parsed once per key instead of on every webhook.
  - **SQLite: ids stay uuids.** The default models now set `selfAssignPrimaryKey`, so Lucid keeps the uuid their `beforeCreate` hook generates instead of replacing it with the rowid SQLite's INSERT reports. On SQLite every later `where id = ?` used to miss, so a webhook was never marked `processed` or `failed`. Postgres and MySQL already kept the uuid and are unchanged.
  - **SQLite: JSON columns round-trip.** Every default model's JSON column (`payload`, `metadata`, `normalized`, also on the `withPayment`/`withSubscription` mixins) now serializes to a JSON string on write and parses it on read, only when the connection is SQLite. Updating an existing row, such as a `payment.updated` on a recorded payment or the retry of a failed event, used to fail there because the driver cannot bind an object, and reads came back as strings. Postgres and MySQL get the value untouched both ways, so what they write is unchanged.

## 0.5.0

### Minor Changes

- [#148](https://github.com/DavideCarvalho/adonis-agora-payments/pull/148) [`2ae630b`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/2ae630b7393c4e251ce47049b3467282a335326b) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Drop Node 20, which reached end-of-life on 2026-04-30, and Node 22, which AdonisJS 7 does not support (it requires Node >=24): `engines.node` is now `>=24`. The supported Node lines are 24 and 26, and CI runs the test suite on each of them.

## 0.4.0

### Minor Changes

- [#43](https://github.com/DavideCarvalho/adonis-agora-payments/pull/43) [`ea598e8`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/ea598e840aa85e4b2634863165da6bd4fcde90f8) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Pagination is now `{ page, size }` everywhere, matching `@adonis-agora/filter`.
  
  **Breaking rename.** Every list read took `{ limit?, offset? }` with a **0-based** `offset`; it now
  takes `{ page?, size? }` with a **1-based** `page` (default `1`) and `size` as the page size
  (default 50, capped at 200 — the same numbers as before). The 0-based SQL offset became an internal
  detail computed by the store, so it can no longer leak into a public type or a query string.
  
  The reason is ecosystem consistency, not taste: `@adonis-agora/filter` exposes `FilterInput.page`
  /`.size` and resolves them to `{ page, size }`, and every `@adonis-agora/*` library is being moved
  onto that one shape so an app (or a console) never has to remember which library counts from zero.
  The match is **structural** — this package still depends on no filter package.
  
  ```ts
  // before
  await store.listPayments({ status: 'failed', limit: 20, offset: 40 })
  // after — page 3 of 20, 1-based
  await store.listPayments({ status: 'failed', size: 20, page: 3 })
  ```
  
  What changed, concretely:
  
  - `BillingListQuery`, `PaymentListQuery`, `WebhookEventListQuery`, `CustomerListQuery`,
    `AuditEventQuery`, `DisputeDeadlineQuery`, `OpenDisputeQuery` and
    `listWebhookEventsForPayment`'s options: `limit`/`offset` → `size`/`page`.
  - `AuditEventCountQuery` is now `Omit<AuditEventQuery, 'page' | 'size'>`, and
    `countDisputesDueWithin` takes `Omit<DisputeDeadlineQuery, 'page' | 'size'>`.
  - `BILLING_LIST_DEFAULT_LIMIT` → `BILLING_LIST_DEFAULT_SIZE` (still 50);
    `BILLING_LIST_MAX_LIMIT` → `BILLING_LIST_MAX_SIZE` (still 200).
  - `clampLimit`/`clampOffset` → `clampSize`/`clampPage`, plus `listOffset(page, size)` for stores
    that need the SQL offset.
  - Dashboard JSON API: lists read `?page=1&size=25` instead of `?limit=25&offset=0`, and echo the
    paging back under `meta: { page, size, count, … }` instead of `page: { limit, offset, … }`.
    `count === size` is still the only "there might be more" signal. `meta` is Lucid's own spelling —
    `.paginate()` answers `{ meta, data }` — and it is the envelope key every `@adonis-agora` console
    now uses.
  - Dashboard SPA: `paymentsClient` list options take `{ page, size }`, the `Page` wire type is now
    `ListMeta` and every list response carries it as `meta`, and the `Pager` control is page-based
    (`page`/`size`/`onPage`). `ScanNotice` takes a `meta` prop.

## 0.3.0

### Minor Changes

- [#14](https://github.com/DavideCarvalho/adonis-agora-payments/pull/14) [`3a885c4`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/3a885c478dec80ca1b112e318ec3890b6a1bd77c) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Dashboard: survives a strict CSP, fits on a phone, has URLs, and no longer links to a 404.
  
  - **Every API request 404 under a nonce CSP — fixed.** The provider used to hand the SPA its
    mount/API base as an inline `<script>` setting `window.__PAYMENTS_*__`. A host with
    `script-src 'self' 'nonce-…'` (`@adonisjs/shield`'s `@nonce`) drops that script silently; the SPA
    then fell back to `/payments-dashboard/api` and every request from a console that rendered fine
    answered 404. The config now travels as a `<script type="application/json">` data block, which
    is never executed and so cannot be refused. Nothing to change on the host. The globals are still
    honoured as a fallback for tests/embedding.
  
  - **Hash routes.** The current screen lives in the URL fragment (`#/webhooks`,
    `#/webhooks?status=failed`, `#/payments?customer=cus_…`, `#/payments/<gatewayId>` for one payment
    open in full), so the back button works, a reload comes back to the same screen, and a view can be
    pasted into a ticket. The health panel's buttons write the same hashes they used to set in state.
    A fragment rather than a path because the provider deliberately registers no SPA catch-all.
  - **Mobile.** Every pill row (the tab bar, the status filters) scrolls sideways instead of pushing
    the page wider than the viewport; the detail and confirm dialogs no longer overflow on a long
    gateway id; tighter page padding under `sm`.
  - **Sign out only where it can work.** The config block now carries the auth surface
    (`auth: { modes } | null`), and the SPA shows the Sign out link only
    when `dashboardAuth` is configured — that is the only configuration that registers
    `<path>/logout`; on every other deployment the link was a 404 one click away.
  - **Favicon.** Inline SVG icon, so the browser's automatic `/favicon.ico` probe stops 404ing in the
    host app's log.
  
  `renderIndexHtml` gains an optional fifth argument (`InjectedAuth`) and now emits the JSON block instead of the globals; `CONFIG_ELEMENT_ID`/`InjectedConfig` are exported. Existing callers are unaffected.

## 0.2.1

### Patch Changes

- [#11](https://github.com/DavideCarvalho/adonis-agora-payments/pull/11) [`7702f90`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/7702f90a239a8062b940edf797e2c65fa962a5c4) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Stripe SDK 19–22 accepted as a peer (`^17 || ^18 || ^19 || ^20 || ^21 || ^22`)
  
  Stripe 22 widened `Invoice.Status` with an open string member, so the driver now maps invoice
  statuses explicitly: the known ones pass through, an unknown one falls back to `draft` — the
  same default a missing status already had. Nothing narrows for apps still on 17 or 18.
  
  The dashboard is rebuilt on Tailwind 4, React 19 and Vite 8 — same tokens and layout.

## 0.2.0

### Minor Changes

- [#6](https://github.com/DavideCarvalho/adonis-agora-payments/pull/6) [`5d2a895`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/5d2a895a41736ea924c1851c71e59a29034b299f) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Seven things a real operator could not see once money was flowing. Each was found by asking a
  question of a running install and discovering the console had no way to answer it.

  **"Did THIS student's payment land?" had no answer.** `listPayments` returned
  `externalReference` — the app's own join key, the one id an operator actually holds — and the
  dashboard's payments handler dropped it before serialising, so the screen showed the gateway's
  `pay_…` instead. There was no lookup by reference or by gateway id anywhere: the handler filtered
  on `status`/`provider`, and so did the client. `PaymentListQuery` now carries
  `externalReference`, `gatewayId` and `customerId` (all EXACT — `order-4` must never return
  `order-42`), `GET <dashboard>/api/payments` takes `?reference=` / `?gatewayId=` / `?customerId=`,
  the row payload carries `externalReference` and `refundedAmount`, and the screen has one search
  box that tries the app's reference first and the gateway id second, because an operator pasting
  from a support ticket does not know which of the two they are holding.

  **There was no customers endpoint at all**, though `billing_customers` has held
  `owner_type`/`owner_id` — written by every app calling `ensureCustomer` — since the first
  release. That mapping is the only thing tying a payment to a person: the payment row carries
  `cus_…` and nothing else. `GET <dashboard>/api/customers` lists it with `ownerType`/`ownerId`/
  `gatewayId`/`provider` filters, the store gained `listCustomersByGatewayIds` so a page of payments
  resolves its owners in one read rather than one query per row, and every payment row now carries
  an `owner`. A gateway customer nobody mapped reads as **unmapped**, not as a blank — it means
  charges are landing that this console can never attribute.

  **No per-payment view, and the ledger could not be filtered.** `BillingListQuery` had no event
  `type`, so "did a refund event ever arrive?" was unaskable. It does now, and `GET /api/providers`
  reports the event types an install has actually received so the filter is built from data rather
  than from the twenty types the package can emit. `GET /api/payments/:gatewayId` assembles what IS
  knowable about one charge: current state, owner, the disputes filed against it, the ledger rows
  whose stored delivery names it, and who refunded it. **It is not a history, and it does not claim
  to be** — `billing_payments` is a single mutable row upserted in place, so what it used to be is
  recorded nowhere. The ledger strand is a `CAST(payload AS TEXT) LIKE` scan and says so on the wire
  (`events.matchedBy`) and on screen: it is unindexed, it can over-match, and it cannot see a
  delivery that never stored the id. No history table was invented. The honest fix is a
  `payment_gateway_id` column the **processor** fills on the way in, which is a write path this
  change does not touch.

  **The dispute-deadline check was structurally dead on a real install.** `disputes_due` was the
  only dispute check, and both reads behind it require `evidence_due_by IS NOT NULL` — a column that
  can only ever be filled by a gateway that publishes a deadline. On Asaas it comes from
  `chargeback.deadlineToSendDisputeDocuments`, which the driver's own comments note no published
  webhook example even contains. So a chargeback could be open with the money already pulled back
  and `payments:health` reported healthy. A new **`open_disputes`** check counts every unanswered
  dispute (`warning`, `open`, `under_review`) with no deadline required and **no threshold that can
  turn it off** — an open chargeback is money already out of the account, so there is no horizon at
  which it stops mattering. `BillingHealth` gained `openDisputes` (oldest first, because with no
  deadline, age is the only priority left) and the health panel names them.

  **A lost Asaas dispute could never be closed, so the alarm stayed red forever.** Asaas publishes
  no lost-dispute event and the driver hardcodes `outcome: 'won'` on close, so `billing_disputes`
  sat at `open` indefinitely; `listDisputesDueWithin` counts past-deadline rows on purpose, so the
  check stayed red and a fifteen-minute cron logged the same failure until nobody read it — burying
  every other finding with it. `POST <dashboard>/api/disputes/:gatewayId/resolve` records how a
  dispute ENDED: a finished status (`lost`/`won`/`expired`/`canceled`), an outcome, a note, and WHO
  said so. It sends nothing to a gateway, and the dialog says so twice: the decision was made at the
  bank, this writes down which way it went. There is still no "fight" and no "accept" — that is a
  business rule and it stays in the app's code.

  **A rejected delivery left no record and no check covered it.** A bad signature, an unparsable
  body or an unknown provider is answered `400` with nothing written anywhere, so a rotated webhook
  token was invisible: zero events, zero failures, every check green. `unconfirmed_payments`
  eventually fires at 2 h, but only for charges the app itself created — refund, chargeback and
  dispute-closure deliveries produce no pending payment and simply vanished. A new
  `billing_audit_events` table records them, a **`rejected_deliveries`** check counts them over 24 h,
  and `GET <dashboard>/api/audit` surfaces them. **The rejection itself happens in
  `providers/payments_provider.ts`, which this change does not touch: the endpoint must call
  `store.recordAuditEvent({ action: 'webhook.rejected', provider, message })` on each `400` path for
  the check to see anything.** Until it does, the store, the check and the screen are in place and
  the count is zero.

  **And a refund issued from the console left no audit trail.** The only record was a diagnostic
  carrying a gateway id, a provider and an amount — and no actor, even though the dashboard's own
  `enforce()` had already verified exactly who authorised the request. `enforce()` now returns that
  user, `Deps.actor` carries it per request, and a successful refund writes an audit row naming the
  person, the amount asked for and whether it was partial. A refund the gateway REFUSED writes
  nothing: an audit of refunds that never happened is an audit nobody can trust. A console with no
  `dashboardAuth` records `actor: null` — "unattributed", never an invented "system".

  `billing_audit_events` is a new TABLE, so it needs nothing from the schema module's post-ship
  ALTER phase: `CREATE TABLE IF NOT EXISTS` carries it to an existing install exactly as well as to a
  fresh one. An install that upgrades the package before running the migration keeps working — every
  audit write is additional to an action that already happened, so a missing table skips the note and
  answers `null` rather than failing a refund the gateway already accepted.

  The console gained two screens (**Customers** and **Activity**) and a per-payment detail view.
  1261 unit tests, 109 integration tests against real Postgres, 119 dashboard tests, typecheck and
  lint clean. Every fix proven by mutation, including the JSONB cast — `jsonb LIKE text` is not an
  operator in Postgres, and the in-memory store would have gone on passing without it.

- [#6](https://github.com/DavideCarvalho/adonis-agora-payments/pull/6) [`5d2a895`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/5d2a895a41736ea924c1851c71e59a29034b299f) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Add the **Disputes** screen to the billing console. `billing_disputes` had a full JSON API and no
  UI, so the one table in this package with a deadline was the one you could not see.

  A chargeback has a clock, and missing it loses the money **by default rather than on the merits**,
  so the screen leads with the clock rather than with the log. Two panels, in this order:

  - **Evidence windows closing** — `GET <api>/disputes?dueWithin=<hours>`: open disputes carrying a
    deadline, soonest first, deadline as the leading column. The countdown is in hours (`in 5 hours`),
    not days: rendering that as "today" is the difference between filing this morning and losing by
    default. The horizon picker opens on **72 h** — the same horizon `payments:health` alerts on, so
    the console and the cron agree about "soon" — and the count above the table is the server's
    unbounded `dueWithin.total`, not the page it happened to fit.
  - **All disputes** — the log, newest first, filterable by status and gateway.

  The work list is deliberately **not** filterable by gateway. It is the one list whose whole job is
  that nothing gets missed, and narrowing it to Stripe while an Asaas window shuts tonight is exactly
  the failure it exists to prevent.

  Three nullable facts are rendered as the things they mean, not as missing data:

  - a window **already past its deadline still appears**, marked `past due` with how long ago — it is
    still open and still unanswered, and going quiet the moment it expires reads as resolved;
  - a dispute with **no deadline** is absent from the work list and says _the gateway sends no
    deadline_ in the log, rather than showing a dash. Several gateways send no date, and Woovi's
    three-day rule is policy rather than a field;
  - a dispute with **no amount** (Stripe's early fraud warning carries none) says so instead of
    rendering `R$ 0,00`.

  `warning` does not look like a chargeback: nothing has been pulled back, a refund still prevents the
  debit, and the row says _no money moved_ in words rather than leaving it to a hue. The seven
  `DisputeStatus` values get their own hues, and an unmodelled gateway status falls back to grey
  rather than borrowing one.

  **The screen is read-only and stays that way.** No "fight this", no "accept", no "refund": whether
  contesting is worth it turns on margin, customer value, the dispute fee and the chargeback ratio
  that puts a merchant into a card network's monitoring programme. That is a business rule that lives
  in your app's code, and a console button invites someone to press it without any of that context.
  The JSON API has no action route for disputes, and a test asserts the client grows no method that
  implies one.

  Also in the console: the health panel's fourth check (`disputes_due`) now has somewhere to go — its
  button opens the Disputes screen on exactly the rows it counted — and the panel names **which**
  windows are closing, with gateway, dispute id and countdown, instead of only how many.

- [#6](https://github.com/DavideCarvalho/adonis-agora-payments/pull/6) [`5d2a895`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/5d2a895a41736ea924c1851c71e59a29034b299f) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Turn the billing dashboard into a management console: health panel, subscriptions screen, gateway filter, and the first two actions.

  The console could tell you what happened; it could not tell you what needed doing, and it could not
  do anything about it. Four changes:

  - **A health panel at the top of the Overview**, above the revenue tiles. `billingHealth()` — the
    three silent failures of a billing install (events claimed and never finished, events the
    dispatcher gave up on, charges created that never confirmed) — existed only behind
    `node ace payments:health`. It is now `GET <path>/api/health` and the first thing on the page: a
    quiet green line when the install is clean, and when it is not, the count, what it means, which
    provider and event type is failing, and a link straight to those rows.
  - **A subscriptions screen** (`GET <path>/api/subscriptions`), defaulting to `past_due`, showing
    plan, customer, trial end and period end. `paused` is rendered as its own state with its own hue
    and an explicit "not billing" — a paused subscriber is not paying, and reading them as active
    grants access to someone who is not.
  - **A gateway filter** on payments, subscriptions and webhook events, built from
    `GET <path>/api/providers` — what your data actually contains, not the eighteen drivers the
    package ships. A filtered page reports when its scan stopped short rather than showing a
    confident empty result.
  - **Two actions**, the console's first writes. `POST <path>/api/payments/:gatewayId/refund`
    (optional partial amount, confirmed in the UI with the amount and the customer, refused before the
    call for a gateway with no refund API, reporting the gateway's own message when it refuses) and
    `POST <path>/api/webhook-events/:gatewayEventId/retry`, which re-runs a failed event through your
    own webhook handlers. Both are `POST` only and both run through the existing `authorize` guard and
    the `dashboardAuth` session.

  Also: the payments filter now offers `authorized` and `disputed` (both were reachable statuses with
  no way to filter for them), and the SPA's money formatter was aligned with `src/money.ts` — it was
  missing the three-decimal currencies entirely, so a KWD amount rendered 10× too large.

- [#6](https://github.com/DavideCarvalho/adonis-agora-payments/pull/6) [`5d2a895`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/5d2a895a41736ea924c1851c71e59a29034b299f) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Revenue was reported gross with nothing saying so, and a partial refund was invisible in it.

  `billing_payments.refunded_amount` landed in the previous release precisely so a PARTIAL refund
  could be recorded without mangling `amount` or `status`: a R$10 refund on a R$100 charge leaves the
  row `paid` at `amount: 10000, refundedAmount: 1000`, and the net is one subtraction. But every
  aggregate went on summing `amount` alone. `revenue()` and `billingOverview`'s revenue metric counted
  that charge at its full R$100, the console printed it under the single word **Revenue**, and nothing
  on the screen admitted the number was gross. Money that had already gone back to the cardholder was
  being reported as earned.

  **`revenue()` is unchanged and still gross.** It was the only revenue figure this library had for
  two releases and apps read it; redefining it in a release that already carries breaking changes
  would have moved numbers on other people's screens with no error to announce it. Gross and net are
  both legitimate — gross is what you collected, net is what you kept — so the fix publishes both.

  **`store.netRevenue({ from, to })` is new**, on the `BillingStore` SPI and on BOTH implementations
  (`LucidBillingStore` and the `InMemoryBillingStore` in `/testing`). It takes exactly the rows and
  the window `revenue()` takes — `status = 'paid'`, windowed on `paid_at` — and sums
  `amount - COALESCE(refunded_amount, 0)` instead of `amount`. Integer minor units throughout, never a
  division. Two details it has to get right, both proven against real Postgres: `refunded_amount` is
  `NULL` on every row written before the column existed and `amount - NULL` is `NULL` in SQL, which
  `SUM` spreads across the whole window — so one legacy row would report zero net revenue for an
  install that took a million; and a `BIGINT` sum arrives from node-postgres as a **string**, so it is
  consumed through `Number` like every other amount in the store. On an install whose table predates
  the column, `netRevenue()` answers exactly what `revenue()` does, because no refund was ever
  recorded to subtract.

  **`billingOverview` now returns two money metrics**, `revenue` (label `Revenue, gross (cents)`) and
  `net_revenue` (label `Revenue, net of refunds (cents)`). The `revenue` key keeps its key, its
  position and its value; only its label gained the word "gross". If you render the metric list by
  key, add `net_revenue` to whatever you treat as money — a money metric rendered as a plain count is
  the figure wrong by 100×.

  **The console shows both**, as **Revenue (gross)** ("Paid payments settled in this window. Refunds
  NOT subtracted.") and **Revenue (net)** ("The same payments, minus what was refunded. This is what
  you kept."), each labelled in words so neither can be read as the other.

  Nothing else that reports money inherited the blindness: `billingHealth` and `payments:sync` report
  counts, not amounts, and the payments list and per-payment view already showed `refundedAmount`
  beside the charge. `meteredBill`'s `total` is a projected overage charge rather than settled
  revenue, so refunds do not apply to it.

- [#5](https://github.com/DavideCarvalho/adonis-agora-payments/pull/5) [`1db1891`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/1db1891cad2481c468169de8398ffb307befb01a) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - Add `@adonis-agora/payments-dashboard`, the billing console for `@adonis-agora/payments`.

  A React SPA (Vite + Tailwind + TanStack Query) with three read-only screens — an overview of
  `billingOverview()`'s revenue/subscription/usage aggregates over a selectable window, a payment list,
  and the webhook-event ledger that surfaces `failed` rows with the handler error that caused them.
  Everything is a `BillingStore` read; the console makes no gateway calls and has no control actions.

  The Adonis half ships inside `@adonis-agora/payments` and mirrors `@adonis-agora/durable`'s dashboard:
  a `dashboard_provider` that serves the built bundle from disk (never importing the SPA package), the
  `BASE_PLACEHOLDER` rewrite that lets one bundle mount at any path, framework-light JSON handlers, and
  the same optional `dashboardAuth` session gate. New entry points: `@adonis-agora/payments/dashboard`
  and `@adonis-agora/payments/dashboard_provider`, plus a published `config/payments_dashboard.ts`.

  The dashboard is off-able entirely (`enabled: false` registers no routes at all) and defaults to the
  same safe auth posture as the durable console: open outside production, and in production a bearer
  token equal to `PAYMENTS_DASHBOARD_TOKEN`, denying when it is unset.

  Also adds two narrow reads to the `BillingStore` contract — `listPayments(query)` and
  `listWebhookEvents(query)` — implemented in both `LucidBillingStore` and `InMemoryBillingStore`. They
  return a normalized plain shape rather than the implementation's row type, so a reader never depends
  on Lucid.

### Patch Changes

- [#6](https://github.com/DavideCarvalho/adonis-agora-payments/pull/6) [`5d2a895`](https://github.com/DavideCarvalho/adonis-agora-payments/commit/5d2a895a41736ea924c1851c71e59a29034b299f) Thanks [@DavideCarvalho](https://github.com/DavideCarvalho)! - The console's two actions now echo the host app's CSRF token

  The dashboard is mounted inside a host application, and an AdonisJS app running
  `@adonisjs/shield` guards every state-changing route with CSRF. The SPA sent no token, so
  `POST …/refund` and `POST …/webhook-events/:id/retry` were rejected before they reached the
  dashboard's own authorization — the button did nothing, and nothing on screen said why.

  Shield publishes the token as an `XSRF-TOKEN` cookie for exactly this purpose. Both POSTs
  now read it and send `x-xsrf-token`. No cookie means no header, which is the right answer
  for a host that does not run shield: an empty token would be worse than none.

  Reads are untouched — CSRF only guards mutations.
