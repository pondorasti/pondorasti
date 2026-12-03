import {
  AuthorizationError,
  CimdFetchError,
  type AuthRequest,
  type ClientInfo
} from "@cloudflare/workers-oauth-provider"
import { getSession, rejectForeignPost, type Session } from "./auth"
import { ALL_GROUPS, SCOPE_GROUPS, type ScopeGroup, isScopeGroup } from "./connectors/groups"
import { CONNECTORS, toolPattern } from "./connectors/registry"
import { escape, field, html, STYLE, text } from "./login"
import { SCOPE, USER_ID } from "./oauth"

/**
 * GET shows who is asking and where tokens will go, and which connector groups to allow
 * (all, unless unchecked); POST checks the Google session and approves. The library keeps
 * the request server-side between the two, so the form carries only a single-use,
 * browser-bound handle (its CSRF protection).
 *
 * The chosen groups go into the grant's props, which the library encrypts and hands to
 * /mcp with every request; src/mcp.ts registers only those groups' tools. They are also
 * kept in the grant's metadata, which /clients shows.
 */
export async function authorize(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER
  try {
    if (request.method === "GET") {
      const authRequest = await oauth.parseAuthRequest(request)
      const client = await oauth.lookupClient(authRequest.clientId)
      if (!client) return text("Unknown OAuth client", 400)
      const consent = await oauth.beginConsent(authRequest)
      return html(
        page(client, authRequest, consent.handle, request, await getSession(request, env)),
        consent.headers
      )
    }
    if (request.method !== "POST") return text("Method not allowed", 405)
    const rejected = rejectForeignPost(request, env)
    if (rejected) return rejected

    const form = await request.formData()
    const handle = field(form, "handle")
    if (form.get("decision") !== "approve") {
      const denied = await oauth.denyConsent(request, handle)
      return new Response(null, { status: 302, headers: denied.headers })
    }

    const session = await getSession(request, env)
    if (!session) return text("Sign in with Google before approving this app.", 401)
    const chosen = form.getAll("group").filter(isScopeGroup)
    const groups = ALL_GROUPS.filter((group) => chosen.includes(group))
    if (!groups.length) {
      return text("Choose at least one connector group, or deny access. Go back to change it.", 400)
    }

    const approved = await oauth.approveConsent(request, handle, { scope: [SCOPE] })
    const { redirectTo } = await oauth.completeAuthorization({
      request: approved.request,
      userId: USER_ID,
      metadata: { email: session.email, groups },
      scope: [SCOPE],
      props: { userId: USER_ID, groups }
    })
    approved.headers.set("Location", redirectTo)
    return new Response(null, { status: 302, headers: approved.headers })
  } catch (error) {
    if (error instanceof AuthorizationError && error.redirectUri) {
      const redirect = new URL(error.redirectUri)
      redirect.searchParams.set("error", error.code)
      redirect.searchParams.set("error_description", error.description)
      if (error.state) redirect.searchParams.set("state", error.state)
      if (error.issuer) redirect.searchParams.set("iss", error.issuer)
      return Response.redirect(redirect.href, 302)
    }
    if (error instanceof AuthorizationError) return text(error.description, 400)
    if (error instanceof CimdFetchError) return text("This app could not be verified.", 400)
    throw error
  }
}

function page(
  client: ClientInfo,
  request: AuthRequest,
  handle: string,
  httpRequest: Request,
  session: Session | undefined
) {
  const name = escape(client.clientName ?? client.clientId)
  const redirectHost = escape(new URL(request.redirectUri).hostname)
  const local = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/.test(
    new URL(request.redirectUri).hostname
  )
  const publisher = client.clientId.startsWith("https://")
    ? `Published by <b>${escape(new URL(client.clientId).hostname)}</b>.`
    : "This app registered itself; its name is not verified."
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect ${name}</title>
${STYLE}
<h1>Connect ${name} to mcp.alexandru.so?</h1>
<p>${publisher} Access tokens will be sent to <b>${redirectHost}</b>.</p>
${local ? '<p class="warn">This sends access to an app on your computer. Continue only if you just started connecting from it.</p>' : ""}
<form method="post">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <input type="hidden" name="returnTo" value="${escape(new URL(httpRequest.url).pathname + new URL(httpRequest.url).search)}">
  ${session ? `${groupChoices()}<p>Signed in as <b>${escape(session.email)}</b>.</p>` : "<p>Sign in with Google to authorize this app.</p>"}
  <div class="row">
    <button name="decision" value="deny" formnovalidate>Deny</button>
    ${session ? '<button name="decision" value="approve">Allow</button>' : '<button formaction="/login/google" value="approve">Continue with Google</button>'}
  </div>
  ${session ? '<p><button formaction="/logout">Sign out</button></p><p><a href="/clients">Manage approved apps</a></p>' : ""}
</form>
</html>`
}

/** One checkbox per group that has connectors, all checked: full access unless narrowed. */
function groupChoices() {
  const tools = (group: ScopeGroup) =>
    CONNECTORS.filter((connector) => connector.group === group)
      .map(toolPattern)
      .join(", ")
  const choices = ALL_GROUPS.filter(tools).map(
    (group) => `<label><input type="checkbox" name="group" value="${group}" checked>
    <span><b>${escape(SCOPE_GROUPS[group].name)}</b> <small>${escape(tools(group))}</small><br>
    <small>${escape(SCOPE_GROUPS[group].description)}</small></span></label>`
  )
  return `<fieldset><legend>Allow this app to use</legend>
  ${choices.join("\n  ")}
</fieldset>`
}
