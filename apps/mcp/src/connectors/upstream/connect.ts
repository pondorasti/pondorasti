import { escape, html, page, text } from "../../login"
import type { ConnectHandlers } from "../shared/connector"
import { upstreamStore } from "./proxy"
import { UPSTREAMS, type UpstreamId, clientMetadataDocument } from "./upstreams"

/**
 * /connect/<id> for a proxied MCP server. The sign-in runs in the upstream's credential
 * store in flow mode: the new sign-in is kept apart and only replaces the working one
 * once the callback succeeds, so an abandoned or failed reconnect changes nothing.
 */
export function upstreamConnect(id: UpstreamId): ConnectHandlers {
  const { name } = UPSTREAMS[id]
  const store = (env: Env) => upstreamStore(env, id)
  const unchanged = (env: Env) =>
    store(env)
      .upstreamStatus(id)
      .then((status) =>
        status === "disconnected" ? "" : ` The existing ${name} connection is unchanged.`
      )
      .catch(() => "")
  const shared: ConnectHandlers = {
    clientMetadata: (env) => clientMetadataDocument(id, env),
    import: (env) => store(env).importNow(`upstream:${id}`),
    async disconnect({ env }) {
      await store(env).upstreamDisconnect(id)
      return html(
        page(
          `${escape(name)} disconnected`,
          `<p>The gateway forgot its ${escape(name)} sign-in; its ${id}_* tools are gone until you <a href="/connect/${id}">connect again</a>.</p>`
        )
      )
    }
  }
  if (id === "robinhood") return { ...shared, ...robinhood }

  return {
    ...shared,
    async start({ env }) {
      const started = await store(env).upstreamStartSignIn(id)
      if ("redirect" in started) return Response.redirect(started.redirect, 302)
      return text(
        `${name} sign-in could not be started: ${started.failed}${await unchanged(env)}`,
        502
      )
    },
    async callback({ env, url }) {
      const params = url.searchParams
      const finished = await store(env).upstreamFinishSignIn(id, {
        state: params.get("state") ?? "",
        code: params.get("code") ?? "",
        iss: params.get("iss") ?? undefined,
        error: params.get("error") ?? undefined
      })
      switch (finished.status) {
        case "expired":
          return text("This sign-in link expired or was already used. Start again.", 400)
        case "declined":
          return text(`${name} sign-in failed: ${finished.error}.${await unchanged(env)}`, 400)
        case "failed":
          return text(
            `${name} sign-in could not be completed: ${finished.message}${await unchanged(env)}`,
            502
          )
        case "connected":
          return html(
            page(`${escape(name)} connected`, `<p>Its tools now show up as <b>${id}_*</b>.</p>`)
          )
      }
    }
  }
}

/**
 * Robinhood's DCR echoes arbitrary redirect URIs, but its authorization server only
 * accepts approved platforms and localhost. Never erase working tokens by starting a
 * hosted flow that cannot finish: linking runs locally (bun run connect:robinhood).
 */
const robinhood: ConnectHandlers = {
  start: () => localhostOnly(),
  callback: () => localhostOnly(),
  async page({ env, session }) {
    const status = await upstreamStore(env, "robinhood").upstreamStatus("robinhood")
    const connected = status === "connected"
    return html(
      page(
        connected ? "Robinhood connected" : "Connect Robinhood",
        `<p>Signed in as <b>${escape(session.email)}</b>.</p>
<p>${connected ? "Its tools are available as <b>robinhood_*</b>." : status === "expired" ? "Robinhood's sign-in expired." : "Robinhood is not connected yet."}</p>
<p>Robinhood requires a local sign-in callback. To ${status === "disconnected" ? "connect" : "reconnect"}, run
<code>bun run connect:robinhood</code> from <code>apps/mcp</code> on your computer, then approve access in the browser.</p>`
      )
    )
  }
}

const localhostOnly = () =>
  text("Robinhood requires localhost linking. Run bun run connect:robinhood in apps/mcp.", 409)
