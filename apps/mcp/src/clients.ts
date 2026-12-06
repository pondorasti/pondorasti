import type { GrantSummary } from "@cloudflare/workers-oauth-provider"
import { getSession, rejectForeignPost } from "./auth"
import { GROUPS_BEFORE_SCOPES, SCOPE_GROUPS, isScopeGroup } from "./connectors/groups"
import { escape, field, html, page, text } from "./login"
import { USER_ID } from "./oauth"

/** More grants than anyone approves by hand; the list stops there. */
const MAX_PAGES = 10

/**
 * /clients, for the owner's Google session only: every approved MCP client, what it may
 * use and until when, with a button to revoke it. Revoking deletes the grant and all its
 * tokens, so the client has to be approved again.
 *   GET  /clients  the list
 *   POST /clients  grant=<id>: revoke it, then back to the list
 */
export async function clients(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") return text("Method not allowed", 405)
  const rejected = rejectForeignPost(request, env)
  if (rejected) return rejected
  const session = await getSession(request, env)
  if (!session) {
    if (request.method === "POST") return text("Sign in with Google before revoking apps.", 401)
    return html(
      page(
        "Approved apps",
        `<form method="post">
  <input type="hidden" name="returnTo" value="/clients">
  <p>Sign in with Google to see and revoke the apps you approved.</p>
  <div class="row"><button formaction="/login/google" value="approve">Continue with Google</button></div>
</form>`
      )
    )
  }

  const oauth = env.OAUTH_PROVIDER
  if (request.method === "POST") {
    const grant = field(await request.formData(), "grant")
    if (!/^[\w-]{1,128}$/.test(grant)) return text("Unknown grant.", 400)
    await oauth.revokeGrant(grant, USER_ID)
    return new Response(null, {
      status: 303,
      headers: { Location: "/clients", "Cache-Control": "no-store" }
    })
  }

  const grants: GrantSummary[] = []
  let cursor: string | undefined
  for (let pages = 0; pages < MAX_PAGES; pages++) {
    const result = await oauth.listUserGrants(USER_ID, { cursor })
    grants.push(...result.items)
    cursor = result.cursor
    if (!cursor) break
  }
  grants.sort((a, b) => b.createdAt - a.createdAt)
  const items = await Promise.all(grants.map((grant) => describe(env, grant)))
  return html(
    page(
      "Approved apps",
      `<p>Signed in as <b>${escape(session.email)}</b>. Each app keeps access while it signs in at least once a month, until the date shown.</p>
${items.length ? `<ul class="grants">${items.join("\n")}</ul>` : "<p>No apps are approved.</p>"}
<form method="post"><button formaction="/logout">Sign out</button></form>`
    )
  )
}

async function describe(env: Env, grant: GrantSummary) {
  // A CIMD client's name comes from its metadata document; a lookup failure keeps the ID.
  const client = await env.OAUTH_PROVIDER.lookupClient(grant.clientId).catch(() => null)
  const name = client?.clientName ?? grant.clientId
  const recorded: unknown = grant.metadata?.groups
  const groups = Array.isArray(recorded)
    ? recorded.filter(isScopeGroup).map((group) => SCOPE_GROUPS[group].name)
    : undefined
  const access = groups
    ? groups.join(", ") || "nothing"
    : `${GROUPS_BEFORE_SCOPES.map((group) => SCOPE_GROUPS[group].name).join(", ")} (approved before access could be narrowed)`
  const redirect = grant.redirectUri ? safeHost(grant.redirectUri) : undefined
  return `<li>
  <b>${escape(name)}</b>${client?.clientName ? ` <small>${escape(grant.clientId)}</small>` : ""}<br>
  <small>Approved ${date(grant.createdAt)}${grant.expiresAt ? `, expires ${date(grant.expiresAt)}` : ""}${redirect ? `, tokens sent to ${escape(redirect)}` : ""}</small><br>
  Can use: ${escape(access)}
  <form method="post"><input type="hidden" name="grant" value="${escape(grant.id)}"><button name="action" value="revoke">Revoke</button></form>
</li>`
}

const date = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10)

function safeHost(url: string) {
  try {
    return new URL(url).host
  } catch {
    return undefined
  }
}
