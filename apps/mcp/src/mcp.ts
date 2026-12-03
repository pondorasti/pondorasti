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
import { registerHevy } from "./connectors/hevy/hevy"
import { registerNotion } from "./connectors/notion/notion"
import { UPSTREAMS, type UpstreamId, registerUpstream } from "./connectors/upstream/proxy"
import { verifyRelayState } from "./connectors/google/mcp-proxy"

type Register = (server: McpServer, env: Env) => void | Promise<void>

/**
 * Gmail and Calendar share one Google sign-in (/connect/google); without it, no tools.
 * Each proxies Google's Workspace MCP server; if one can't be reached and has no cached
 * tool list, the other still registers.
 */
const registerGoogle: Register = async (server, env) => {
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
 * Services the gateway calls directly, with hand-written tools under their own prefix.
 * Remote MCP servers it proxies (YC, Robinhood and Luma) are listed in UPSTREAMS instead.
 */
const connectors: Register[] = [registerHevy, registerGoogle, registerNotion]

const handler = createMcpHandler(
  async () => {
    const server = new McpServer(
      { name: "alexandru-mcp", version: "0.1.0" },
      // Approval rounds relayed from Google's Workspace servers (connectors/google/mcp-proxy.ts).
      { requestState: verifyRelayState(env) }
    )
    await Promise.all(connectors.map(async (register) => register(server, env)))
    const upstreams = Object.keys(UPSTREAMS) as UpstreamId[]
    await Promise.all(upstreams.map((id) => registerUpstream(server, env, id)))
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
