import type { McpServer } from "@modelcontextprotocol/server"
import { isGoogleConnected } from "./auth"
import { registerCalendar } from "./calendar"
import { registerGmail } from "./gmail"

/**
 * Gmail and Calendar share one Google sign-in (/connect/google); without it, no tools.
 * Each proxies Google's Workspace MCP server; if one can't be reached and has no cached
 * tool list, the other still registers.
 */
export async function registerGoogle(server: McpServer, env: Env) {
  if (!(await isGoogleConnected(env))) return
  const results = await Promise.allSettled([
    registerGmail(server, env),
    registerCalendar(server, env)
  ])
  for (const result of results) {
    if (result.status === "rejected") console.error("Google tools unavailable", result.reason)
  }
}
