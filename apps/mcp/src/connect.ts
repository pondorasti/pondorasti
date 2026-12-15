import { getSession, rejectForeignPost, type Session } from "./auth"
import { findConnector, toolPattern } from "./connectors/registry"
import type { ConnectorEntry } from "./connectors/shared/connector"
import { escape, html, page, text } from "./login"

/**
 * Links the gateway to an account, for every connector in the registry with `connect`
 * handlers (src/connectors/registry.ts):
 *   GET  /connect/<id>           sign-in or status page
 *   POST /connect/<id>           owner session → redirect to the provider's sign-in
 *   GET  /connect/<id>/callback  finish the sign-in; credentials go to the credential store
 *   POST /connect/<id>/disconnect  owner session → forget the sign-in (upstreams)
 *   GET  /connect/<id>/client-metadata.json  public OAuth client ID (CIMD upstreams, e.g. luma)
 *   POST /connect/<id>/import    public: move credentials a local helper left in KV
 */
export async function connect(request: Request, env: Env): Promise<Response | undefined> {
  const url = new URL(request.url)
  const match = url.pathname.match(
    /^\/connect\/([a-z]+)(?:\/(callback|disconnect|client-metadata\.json|import))?$/
  )
  if (!match) return undefined
  const [, id, sub] = match
  const connector = findConnector(id)
  const handlers = connector?.connect
  if (!connector || !handlers) return text("Unknown connector", 404)

  if (handlers.public) return handlers.public(request, env)
  if (sub === "client-metadata.json") return clientMetadata(request, env, handlers.clientMetadata)
  if (sub === "import") return importCredentials(request, env, handlers.import)

  if (request.method !== "GET" && request.method !== "POST") return text("Method not allowed", 405)
  const rejected = rejectForeignPost(request, env)
  if (rejected) return rejected
  const callback = sub === "callback"
  const session = await getSession(request, env)
  if (!session) {
    if (callback || request.method === "POST")
      return text("Sign in with Google and restart the connection.", 401)
    return connectForm(connector, false, undefined)
  }
  const context = { request, url, env, session }
  if (sub === "disconnect") {
    if (request.method !== "POST" || !handlers.disconnect) return text("Method not allowed", 405)
    return handlers.disconnect(context)
  }
  if (callback) {
    if (request.method !== "GET") return text("Method not allowed", 405)
    return handlers.callback ? handlers.callback(context) : text("Not found", 404)
  }
  if (request.method === "POST") {
    return handlers.start ? handlers.start(context) : text("Method not allowed", 405)
  }
  if (handlers.page) return handlers.page(context)
  const status = (await connector.status?.(env)) ?? "disconnected"
  return connectForm(connector, status !== "disconnected", session)
}

/** Fetched by the upstream's authorization server, so it is public and cacheable. */
function clientMetadata(
  request: Request,
  env: Env,
  document: ((env: Env) => object | undefined) | undefined
) {
  const body = document?.(env)
  if (!body) return text("Not found", 404)
  if (request.method !== "GET" && request.method !== "HEAD") return text("Method not allowed", 405)
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } })
}

/**
 * Public, because the local helper has no gateway session: all it does is move what
 * is already in KV into the encrypted store, which the store also does on its own
 * within a minute. Rate-limited like sign-in starts.
 */
async function importCredentials(
  request: Request,
  env: Env,
  run: NonNullable<ConnectorEntry["connect"]>["import"]
) {
  if (!run) return text("Not found", 404)
  if (request.method !== "POST") return text("Method not allowed", 405)
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown"
  if (!(await env.LOGIN_LIMITER.limit({ key: `import:${ip}` })).success) {
    return text("Too many attempts. Try again in a minute.", 429)
  }
  return Response.json(await run(env), { headers: { "Cache-Control": "no-store" } })
}

function connectForm(connector: ConnectorEntry, connected: boolean, session: Session | undefined) {
  const name = escape(connector.name)
  return html(
    page(
      `${connected ? "Reconnect" : "Connect"} ${name}`,
      `<p>Signs the gateway into ${name} so its tools appear as <b>${escape(toolPattern(connector))}</b>.</p>
<form method="post">
  <input type="hidden" name="returnTo" value="/connect/${escape(connector.id)}">
  ${session ? `<p>Signed in as <b>${escape(session.email)}</b>.</p>` : "<p>Sign in with Google to manage this connection.</p>"}
  <div class="row">${session ? `<button value="approve">Continue to ${name}</button>` : '<button formaction="/login/google" value="approve">Continue with Google</button>'}</div>
</form>${
        session && connected && connector.connect?.disconnect
          ? `
<form method="post" action="/connect/${escape(connector.id)}/disconnect">
  <p>Disconnecting forgets the sign-in; its tools disappear until you connect again.</p>
  <div class="row"><button value="disconnect">Disconnect ${name}</button></div>
</form>`
          : ""
      }`
    )
  )
}
