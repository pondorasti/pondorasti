import type { OAuthResourceContext } from "@cloudflare/workers-oauth-provider"
import { env } from "cloudflare:workers"
import {
  McpServer,
  createMcpHandler,
  localhostAllowedOrigins,
  originValidationResponse
} from "@modelcontextprotocol/server"
import { verifyRelayState } from "./connectors/google/mcp-proxy"
import { type ScopeGroup, grantedGroups, isScopeGroup } from "./connectors/groups"
import { connectorsFor } from "./connectors/registry"
import { registerConnectors } from "./connectors/shared/register"

/** The groups mcpApi read from the grant, passed to the server factory with the request. */
const groupsOf = (extra: Record<string, unknown> | undefined): ScopeGroup[] =>
  Array.isArray(extra?.groups) ? extra.groups.filter(isScopeGroup) : []

const handler = createMcpHandler(
  async ({ authInfo }) => {
    const server = new McpServer(
      { name: "alexandru-mcp", version: "0.1.0" },
      // Approval rounds relayed from Google's Workspace servers (connectors/google/mcp-proxy.ts).
      { requestState: verifyRelayState(env) }
    )
    await registerConnectors(server, env, connectorsFor(groupsOf(authInfo?.extra)))
    return server
  },
  { onerror: (error) => console.error("MCP request failed", error) }
)

/**
 * Stateless: a fresh McpServer per request, behind the OAuth provider's token check,
 * with only the connectors in the groups the client was granted (see authorize.ts).
 * Current-protocol clients and 2025-era clients (legacy: "stateless", the default)
 * are both served. Browser pages on other origins are refused, even with a token.
 */
export const mcpApi = {
  async fetch(request: Request, _env: Env, ctx: ExecutionContext) {
    if (new URL(request.url).pathname !== "/mcp") return new Response("Not found", { status: 404 })
    const rejected = originValidationResponse(request, localhostAllowedOrigins())
    if (rejected) return rejected
    // OAuthProvider sets both after checking the token; `props` is the grant's (authorize.ts).
    const { auth } = ctx as OAuthResourceContext<unknown>
    return handler.fetch(request, {
      authInfo: {
        token: auth.token,
        clientId: auth.clientId ?? "",
        scopes: auth.scope,
        extra: { groups: grantedGroups(ctx.props) }
      }
    })
  }
}
