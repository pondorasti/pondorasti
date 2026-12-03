import { env } from "cloudflare:workers"
import {
  McpServer,
  createMcpHandler,
  localhostAllowedOrigins,
  originValidationResponse
} from "@modelcontextprotocol/server"
import { registerCalendar } from "./connectors/google/calendar"
import { registerGmail } from "./connectors/google/gmail"
import { isGoogleConnected } from "./connectors/google/auth"
import { registerHealth } from "./connectors/health/health"
import { registerHevy } from "./connectors/hevy/hevy"
import { registerNotion } from "./connectors/notion/notion"
import { UPSTREAMS, type UpstreamId, registerUpstream } from "./connectors/upstream/proxy"
import { verifyRelayState } from "./connectors/google/mcp-proxy"
import { type Connector, registerConnectors } from "./connectors/shared/register"

/**
 * Gmail and Calendar share one Google sign-in (/connect/google); without it, no tools.
 * Each proxies Google's Workspace MCP server; if one can't be reached and has no cached
 * tool list, the other still registers.
 */
const registerGoogle: Connector["register"] = async (server, env) => {
  if (!(await isGoogleConnected(env))) return
  const results = await Promise.allSettled([
    registerGmail(server, env),
    registerCalendar(server, env)
  ])
  for (const result of results) {
    if (result.status === "rejected") console.error("Google tools unavailable", result.reason)
  }
}

/**
 * Services the gateway calls directly, with hand-written tools under their own prefix,
 * then the remote MCP servers it proxies (UPSTREAMS: YC, Robinhood and Luma).
 */
export const CONNECTORS: Connector[] = [
  { name: "Hevy", prefixes: ["hevy"], register: registerHevy },
  { name: "Google", prefixes: ["gmail", "calendar"], register: registerGoogle },
  { name: "Notion", prefixes: ["notion"], register: registerNotion },
  { name: "Apple Health", prefixes: ["health"], register: registerHealth },
  ...(Object.keys(UPSTREAMS) as UpstreamId[]).map((id) => ({
    name: UPSTREAMS[id].name,
    prefixes: [id],
    register: (server: McpServer, env: Env) => registerUpstream(server, env, id)
  }))
]

const handler = createMcpHandler(
  async () => {
    const server = new McpServer(
      { name: "alexandru-mcp", version: "0.1.0" },
      // Approval rounds relayed from Google's Workspace servers (connectors/google/mcp-proxy.ts).
      { requestState: verifyRelayState(env) }
    )
    await registerConnectors(server, env, CONNECTORS)
    return server
  },
  { onerror: (error) => console.error("MCP request failed", error) }
)

/**
 * Stateless: a fresh McpServer per request, behind the OAuth provider's token check.
 * Current-protocol clients and 2025-era clients (legacy: "stateless", the default)
 * are both served. Browser pages on other origins are refused, even with a token.
 */
export const mcpApi = {
  async fetch(request: Request) {
    if (new URL(request.url).pathname !== "/mcp") return new Response("Not found", { status: 404 })
    const rejected = originValidationResponse(request, localhostAllowedOrigins())
    if (rejected) return rejected
    return handler.fetch(request)
  }
}
