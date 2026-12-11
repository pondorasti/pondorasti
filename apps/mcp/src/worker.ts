import { OAuthProvider } from "@cloudflare/workers-oauth-provider"
import { authorize } from "./authorize"
import { finishLogin, logout, startLogin } from "./auth"
import { clients } from "./clients"
import { connect } from "./connect"
import { type IngestMessage, consumeIngest } from "./connectors/health/ingest"
import { CONNECTORS } from "./connectors/registry"
import { privacy } from "./privacy"
import { mcpApi } from "./mcp"
import { SCOPE } from "./oauth"

export { CredentialStore } from "./credentials/store"
// macro.alexandru.so's read-only view of Apple Health, over a service binding.
export { MacroHealth } from "./connectors/health/macro"

let provider: OAuthProvider<Env> | undefined

/** Built on first request because the resource URL depends on PUBLIC_ORIGIN (localhost in dev). */
function createProvider(origin: string) {
  return new OAuthProvider<Env>({
    apiRoute: "/mcp",
    apiHandler: mcpApi,
    defaultHandler: {
      async fetch(request, env, ctx) {
        const { pathname } = new URL(request.url)
        if (pathname === "/authorize") return authorize(request, env)
        if (pathname === "/clients") return clients(request, env)
        if (pathname === "/login/google") return startLogin(request, env)
        if (pathname === "/login/google/callback") return finishLogin(request, env)
        if (pathname === "/logout") return logout(request, env)
        const connected = await connect(request, env)
        if (connected) return connected
        // Connector endpoints that authenticate themselves, e.g. Apple Health's ingest.
        for (const connector of CONNECTORS) {
          const routed = await connector.routes?.(request, env, ctx)
          if (routed) return routed
        }
        if (pathname === "/privacy") return privacy()
        if (pathname === "/") return new Response(`MCP gateway. Connect to ${origin}/mcp\n`)
        return new Response("Not found", { status: 404 })
      }
    },
    authorizeEndpoint: "/authorize",
    tokenEndpoint: "/oauth/token",
    clientRegistrationEndpoint: "/oauth/register",
    clientIdMetadataDocumentEnabled: true,
    scopesSupported: [SCOPE],
    resourceMetadata: {
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      scopes_supported: [SCOPE],
      resource_name: "alexandru.so MCP gateway"
    },
    // A client stays signed in while it keeps refreshing at least once a month.
    // Approved clients are listed, and can be revoked, at /clients.
    refreshTokenTTL: 365 * 24 * 60 * 60,
    refreshTokenIdleTTL: 30 * 24 * 60 * 60
  })
}

export default {
  fetch(request, env, ctx) {
    provider ??= createProvider(env.PUBLIC_ORIGIN)
    return provider.fetch(request, env, ctx)
  },
  queue: (batch, env) => consumeIngest(batch, env)
} satisfies ExportedHandler<Env, IngestMessage>
