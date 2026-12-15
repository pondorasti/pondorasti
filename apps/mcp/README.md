# MCP

One OAuth login at `https://mcp.alexandru.so/mcp` for the personal services I want
Claude (or any MCP client) to reach. A single Cloudflare Worker is both the OAuth
authorization server and the MCP server; the upstream credentials never leave it.

## How it works

- `src/worker.ts`: `@cloudflare/workers-oauth-provider` serves discovery, client
  registration (DCR and Client ID Metadata Documents), the token endpoint, and guards
  `/mcp`. Grants live in the `OAUTH_KV` namespace.
- `src/authorize.ts`: the consent page. It shows which app is asking and where the
  tokens go, lets you choose which connector groups it may use (all are checked by
  default), then requires the owner's Google session before approving access. The
  groups are stored in the grant's encrypted props; `/mcp` registers only their tools.
  Clients approved before groups existed keep the groups that existed then
  (`GROUPS_BEFORE_SCOPES` in `src/connectors/groups.ts`); a new group needs a new approval.
- `src/clients.ts`: `/clients`, behind the owner's Google session, lists every approved
  client with what it can use and when it expires, and revokes grants (the grant and
  all its tokens are deleted; the client has to be approved again).
- `src/auth.ts`: Google OpenID Connect sign-in, restricted to `LOGIN_GOOGLE_EMAIL`.
  It verifies Google's signature, issuer, audience, nonce, token expiry, and verified
  email. Login flows use PKCE and a browser-bound state cookie. Browser sessions
  last eight hours; session identifiers are stored hashed in `OAUTH_KV`.
- `src/mcp.ts`: stateless MCP server (`createMcpHandler` from MCP SDK v2). Each
  connector the client was granted registers prefixed tools.
- `src/connectors/registry.ts`: every connector, in one list: id, name, tool prefixes,
  consent group, `register`, and optional `/connect` handlers, status and extra HTTP
  routes (`ConnectorEntry` in `src/connectors/shared/connector.ts`). The MCP server,
  `/connect/<id>`, login return paths and the consent page all read it.
- `src/credentials/`: account credentials (the Google refresh token, each upstream's
  client registration and tokens) live in a `CredentialStore` Durable Object, one per
  credential (`google`, `upstream:<id>`), encrypted at rest with AES-256-GCM under the
  `CREDENTIALS_KEY` secret. Each value is bound to its credential and field. The object
  is the only place a credential is read or refreshed, and it runs refreshes one at a
  time, so concurrent requests never spend the same rotating refresh token. Tool calls
  get access tokens only. Credentials that predate the store (plaintext in `OAUTH_KV`)
  move in on first use and are deleted from KV; the store checks KV again at most once
  a minute, for tokens an older deploy or the Robinhood helper wrote there.
- `src/connectors/hevy/hevy.ts`: Hevy tools using `HEVY_API_KEY` against Hevy's public API
  (see [Hevy](#hevy)).
- `src/connectors/notion/notion.ts`: Notion API tools using the `NOTION_TOKEN` internal
  integration secret. Notion enforces access to explicitly shared pages and their
  children. These serve `notion_*` unless Notion's hosted MCP is signed in (see
  [Notion page access](#notion-page-access)).
- `src/connectors/google/auth.ts`: one Google sign-in for Gmail and Calendar, using the
  OAuth client in the `alexandru-mcp` Google Cloud project. Client credentials are
  Cloudflare secrets; account tokens are in the `google` credential store.
- `src/connectors/google/mcp-proxy.ts`, `gmail.ts`, `calendar.ts`: Gmail and Calendar proxy
  Google's hosted Workspace MCP servers, which Google requires AI agents to use instead
  of the REST APIs from 2027-02-01. Every Google tool appears as `gmail_<tool>` or
  `calendar_<tool>`. The older gateway tool names keep their old arguments. Sending
  (`gmail_send_message`, `gmail_reply`, `gmail_forward`) also needs `confirm: true`.
  `calendar_free_busy` and "this and following" recurring edits still use the Calendar
  REST API, because Google's server can't do them yet.
- Google asks you to approve some actions, such as reading outside content (mail from
  other senders, imported calendars) and sending, through an MCP approval form. The
  gateway answers these forms itself with "Allow once", so every MCP client works.
  Sending still needs `confirm: true`. Prompts on tools Google marks destructive
  (trash, spam, unlabel, delete) are never auto-answered; they go to your MCP client,
  which needs MCP 2026-07-28 with form elicitation, and older clients get an error
  describing what Google wanted approved.
- `src/connectors/upstream/proxy.ts`: remote MCP servers the gateway proxies as `<id>_<tool>`
  (YC, Robinhood and Luma). Link YC at `/connect/yc` and Luma at `/connect/luma` after
  signing in with Google; link Robinhood with the local helper below. Registration and
  tokens are in the `upstream:<id>` credential store; a reconnect keeps the working
  tokens until its callback succeeds. If a sign-in expires, the upstream shows one `<id>_reconnect` tool with the
  link. Calls always go live.
- `src/connectors/health/`: Apple Health, sent by Health Auto Export to
  `POST /health/ingest` (the connector's `routes` in the registry) and served as
  `health_*` tools and to macro's dashboard (`MacroHealth`), in the "Health and fitness" consent group with Hevy. See [Apple Health](#apple-health).

Each connector registers on its own, under its own prefixes, so one failing (or one bad
tool) never hides the others. Upstream tool lists (Google's included) are cached in
`OAUTH_KV`, refreshed in the background after an hour, and a failed listing is retried
after a minute. Every outbound call goes through `src/connectors/shared/fetch.ts`
(30-second timeout, no redirects followed).

To add a connector, write `src/connectors/<name>/<name>.ts` exporting a
`register<Name>(server, env)` and add one entry to `CONNECTORS` in
`src/connectors/registry.ts` with its tool prefixes and group (add the group to
`SCOPE_GROUPS` in `src/connectors/groups.ts` if it needs its own checkbox). Give it
`connect` handlers if it signs in to an account, and keep account credentials in the
credential store. To add a remote MCP server, add its URL to `UPSTREAMS` in
`src/connectors/upstream/upstreams.ts` and a group with the same id; set
`clientIdMetadataDocument: true` if it only accepts Client ID Metadata Documents.

## Local development

```sh
cp .dev.vars.example .dev.vars   # fill in the gateway and service credentials
bun run dev                      # http://localhost:8787/mcp
```

`--local-upstream` keeps the request host as localhost; without it wrangler rewrites it
to the custom domain and OAuth discovery points at production.

## Deploy

Production runs as the Cloudflare Worker `alexandru-mcp`. Its custom domain is
`mcp.alexandru.so`, and its OAuth KV namespace ID is pinned in `wrangler.jsonc`.

Cloudflare Workers Builds deploys `main` when `apps/mcp/**`, `package.json`, or
`bun.lock` changes. It runs from `apps/mcp` with Bun 1.4.3, checks types with
`bun run typecheck` and `bun run test`, then deploys with `bun run deploy`, which applies
any new D1 migrations (`migrations/`) to `alexandru-health` before deploying the Worker.

For manual updates, authenticate Wrangler and set any missing secrets first:

```sh
bunx wrangler login
bunx wrangler secret put HEVY_API_KEY
bunx wrangler secret put GOOGLE_CLIENT_ID
bunx wrangler secret put GOOGLE_CLIENT_SECRET
bunx wrangler secret put NOTION_TOKEN     # internal integration token, not a personal token
bunx wrangler secret put HAE_INGEST_TOKEN # bearer token Health Auto Export sends
openssl rand -base64 32 | bunx wrangler secret put CREDENTIALS_KEY
bun run deploy
```

Link Google, YC and Luma once at `https://mcp.alexandru.so/connect/google`, `/connect/yc`
and `/connect/luma`.
For Robinhood, use the local helper below; `/connect/robinhood` shows its status.
The Google OAuth client must have **Use this client for an AI-powered agent** turned on,
and the project needs `gmailmcp.googleapis.com` and `calendarmcp.googleapis.com` enabled
alongside the Gmail and Calendar APIs. Reconnect `/connect/google` whenever
`GOOGLE_SCOPES` in `src/connectors/google/auth.ts` changes.
Google needs the callback URL
`https://mcp.alexandru.so/connect/google/callback` on its OAuth client; local
development uses `http://localhost:8787/connect/google/callback`.

Gateway sign-in uses the same OAuth client with separate callbacks:
`https://mcp.alexandru.so/login/google/callback` and
`http://localhost:8787/login/google/callback`. It requests only `openid email` and
does not store Google API tokens. Gmail/Calendar linking remains a separate flow.
The allowed login account is configured by `LOGIN_GOOGLE_EMAIL` in `wrangler.jsonc`.
Sign-in starts are limited to five per minute per IP.

In your MCP client, add `https://mcp.alexandru.so/mcp` as a custom connector and
sign in with Google, then approve the app. Hevy is available immediately after its API
key is configured. Google, YC, Robinhood, and Luma tools appear after their account sign-in completes.

## Hevy

Tools cover every JSON endpoint of [Hevy's public API](https://developers.hevy.com):
workouts (list, get, count, changes since a time, log, replace, edit), routines (list,
get, create, replace, edit), routine folders, exercise templates and history, body
measurements, and user info. Image uploads and the internal web API are not used.

- **Partial edits**: `hevy_edit_routine` and `hevy_edit_workout` read the record, apply
  `changes` (update one exercise's sets or notes, swap, add, remove; targets are indexes
  as read, optionally checked against the template id) and write it back once. A
  rejected change writes nothing. `hevy_edit_routine` also renames or moves a routine
  (`folder_id`) without resending its exercises.
- **Weights**: Hevy stores kg and converts lb with kg = lb / 2.20462, so `weight` +
  `unit: "lb"` is converted with that same factor and stores what the app would. Every
  result adds `<name>_lb` beside each `<name>_kg`.
- **Routine notes**: Hevy accepts them but never returns them, and a routine update
  replaces the whole routine. The gateway keeps the notes it last wrote in D1
  (`hevy_routine_notes` in `alexandru-health`) with the routine's `updated_at` from that
  write. Reads show them as `known` while Hevy reports the same `updated_at`, and updates
  that don't pass notes re-send them; once the routine changed elsewhere they're shown as
  `possibly_stale` and not re-sent, and the result warns that Hevy may have cleared them.
- **Workout privacy**: Hevy doesn't return `is_private`, and its update overwrites it,
  so workout updates and edits require it explicitly.

## Apple Health

[Health Auto Export](https://help.healthyapps.dev/en/health-auto-export/automations/rest-api)
(HAE) on the iPhone sends Apple Health data with REST API automations: JSON, export
version 2, `Authorization: Bearer <HAE_INGEST_TOKEN>`, Batch Requests on.

- `ingest.ts`: `POST /health/ingest` checks the token, stores the body gzipped in the
  private R2 bucket `alexandru-health` (`inbox/`, deleted after 30 days by a lifecycle
  rule), logs it in the `ingests` table and queues it on `alexandru-health-ingest`. It
  answers 202 without waiting on D1, so a large backfill batch can't time out on the phone.
  Bodies over 16 MB get 413 (turn on Batch Requests). The queue consumer parses the
  upload and writes it to D1; failures retry five times, then go to
  `alexandru-health-ingest-dlq`.
- `parse.ts`: HAE's [JSON format](https://help.healthyapps.dev/en/health-auto-export/export-format)
  to rows. Units are normalized on the way in (lb to kg, mi to km, kJ to kcal, °F to °C).
  Data types it doesn't know yet are kept as events under their own name.
- `store.ts`: D1 database `alexandru-health` (schema in `migrations/`). Health metrics
  are one row per HAE time bucket and metric. HAE resends overlapping days on every run,
  so every write is an upsert that only rewrites rows whose values changed. GPS routes
  (`routes/`) and ECG voltages (`ecg/`) are stored in R2.
- `health.ts`: the tools. `health_status` (freshness per automation and data type),
  `health_metric` (a metric grouped by minute to month), `health_samples`, `health_day`,
  `health_weights` and `health_daily_energy` (macro's weigh-in and energy rules, in
  `rules.ts`), `health_sleep`, `health_workouts`, `health_workout` (series, and the full
  GPS route with `include_route`), `health_events` (symptoms, State of Mind, medications,
  ECG with voltages, heart rate notifications, cycle tracking) and `health_sql` (read-only
  SELECT). Local days use `HEALTH_TIME_ZONE` (America/Los_Angeles) unless a tool call
  passes `timeZone`.
- `days.ts`: the per-day reads behind `health_weights`, `health_daily_energy` and macro's
  entrypoint (morning weights, daily sums of energy and steps), so they can't drift apart.
- `macro.ts`: `MacroHealth`, a named Worker entrypoint that
  [macro.alexandru.so](../macro/README.md) calls over a service binding. Its one method,
  `log({ from, to })` (at most 400 days), returns only what that public site shows: each
  day's morning weight, resting and active kcal for complete days, and step counts (today's
  so far included). A named entrypoint has no URL, so nothing here is reachable from the
  internet and it needs no token; only Workers in this Cloudflare account can bind to it.

Deletions in Apple Health aren't propagated: a resend can't prove a sample is gone. Fix
a stray sample with `bunx wrangler d1 execute alexandru-health --remote --command "…"`.

Use Summarize Data on with Minutes for health metrics: HAE's summaries merge iPhone and
Apple Watch the way the Health app does, so steps aren't double counted, while raw
samples overlap. Sleep is a separate automation with Summarize Data off, so the stage
segments come through.

Tests run against `fakes.ts` (D1 on `node:sqlite` with the real migrations, in-memory R2
and Queue) and synthetic payloads in `fixtures.ts`. Never commit real exports: this
repository is public.

## Robinhood

Robinhood uses its official hosted Trading MCP at
`https://agent.robinhood.com/mcp/trading`. Its registration endpoint echoes our
hosted callback, but authorization rejects it with `Mismatching Redirect URI`.
Robinhood supports localhost callbacks, so link from a local checkout instead:

```sh
cd apps/mcp
bunx wrangler login    # unless already authenticated with Cloudflare
bun run connect:robinhood
```

The helper opens Robinhood, receives its localhost callback with PKCE and
single-use state, then uploads the client and OAuth tokens to the production
`OAUTH_KV` under `upstream:robinhood:*` and asks the gateway
(`POST /connect/robinhood/import`) to move them into the encrypted credential store,
which deletes them from KV. Credentials stay in memory until upload; mode-600
temporary upload files are removed afterward. No additional Worker secret or API key
is required. The Worker refreshes tokens as needed. Run the same command if Robinhood
requires a new authorization.

`/connect/robinhood` shows connection status after the owner signs in with Google.
It does not start the unsupported hosted flow or erase existing credentials.
Tools use the `robinhood_` prefix and preserve upstream schemas and annotations.
They include account, market-data, and trading tools. Linking places no orders.
Robinhood may require account onboarding, which you complete directly with Robinhood.

## Luma

Luma uses its official hosted MCP at `https://mcp.luma.com`. It has no dynamic client
registration and issues no client IDs, so the gateway identifies itself with a Client ID
Metadata Document: its `client_id` is
`https://mcp.alexandru.so/connect/luma/client-metadata.json`, a public client (PKCE, no
secret) whose only redirect URI is `https://mcp.alexandru.so/connect/luma/callback`.
Luma fetches that document during sign-in, so nothing needs to be registered with Luma
and no secret is required.

After deploying, sign in with Google at `/connect/luma` and authorize in Luma. Tokens live in
the `upstream:luma` credential store and are refreshed there. Tools use the `luma_`
prefix and keep Luma's schemas and annotations. Luma can't cancel events or issue refunds.
Local development can't link Luma, because Luma can only fetch an HTTPS metadata document.

The gateway does not advertise elicitation upstream. Each gateway request is stateless,
so it can't hold a Luma call open while relaying a prompt to you, and Luma uses its
non-interactive path instead. If Luma needs you in a browser (URL elicitation), the tool
returns the link with an error asking you to open it and retry.

## Notion page access

1. Open [Notion connections](https://app.notion.com/developers/connections) and create
   an **API token** internal connection named `mcp.alexandru.so` in the intended workspace.
   Use its integration token, not a personal access token: a personal token inherits
   the user's wider page permissions.
2. Enable the content capabilities you need. The gateway supports reading, creating,
   and updating pages and blocks, plus reading/querying databases and data sources.
3. In **Content access → Edit access**, select only the pages/databases the gateway
   should use. Selecting a parent includes all its child pages. New integrations have
   no page access until content is shared.
4. Store the token as the Cloudflare secret `NOTION_TOKEN`, then deploy. For local
   development, add it to the ignored `.dev.vars` file.

Changes to page access take effect on subsequent API calls without redeploying. Search
is title-based over shared pages/data sources.

### Hosted Notion MCP (experiment)

`/connect/notion` can instead sign the gateway into Notion's hosted MCP
(`https://mcp.notion.com/mcp`, OAuth with a Client ID Metadata Document, like Luma).
While that sign-in exists, `notion_*` is every hosted tool, renamed from
`notion-create-pages` to `notion_create_pages`, and it reaches **everything the Notion
account can see**, not just the pages shared with the integration. **Disconnect hosted
MCP** on the same page forgets the sign-in and goes back to the integration's tools,
which also serve whenever the hosted tool list can't be fetched. Local development can't
sign in, because Notion fetches the HTTPS metadata document.

Run `bun run test` for the login, consent, client list, credential store, Notion
permission-error, and Workspace proxy checks. The Workspace tests run against fake servers registered with Google's
recorded tool schemas (`src/connectors/google/fixtures/*-mcp-tools.fixture.json`, from `tools/list` on 2026-12-03).
