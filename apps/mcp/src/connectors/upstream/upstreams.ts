export type Upstream = {
  name: string
  url: string
  /**
   * Identify the gateway with a Client ID Metadata Document instead of dynamic client
   * registration: the client_id is the URL of the document served at
   * /connect/<id>/client-metadata.json, which the upstream fetches during sign-in.
   */
  clientIdMetadataDocument?: true
  /** The gateway's name for an upstream tool, after `<id>_`; defaults to the tool's own name. */
  toolName?: (name: string) => string
}

/**
 * Remote MCP servers the gateway signs into once (via /connect/<id>) and proxies as
 * <id>_<tool>. Their OAuth client registration and tokens live, encrypted, in the
 * `upstream:<id>` credential store (src/credentials/store.ts).
 */
export const UPSTREAMS = {
  yc: { name: "YC", url: "https://api.ycombinator.com/v1/mcp" },
  robinhood: { name: "Robinhood", url: "https://agent.robinhood.com/mcp/trading" },
  // Luma has no dynamic client registration and issues no client IDs; CIMD only.
  luma: { name: "Luma", url: "https://mcp.luma.com", clientIdMetadataDocument: true },
  // Notion's hosted MCP, when signed in at /connect/notion; otherwise the integration-token
  // tools in connectors/notion serve notion_* (see registry.ts). Its tools are named
  // `notion-create-pages`; they become notion_create_pages rather than notion_notion-create-pages.
  notion: {
    name: "Notion",
    url: "https://mcp.notion.com/mcp",
    clientIdMetadataDocument: true,
    toolName: (name: string) => name.replace(/^notion-/, "").replaceAll("-", "_")
  }
} as const satisfies Record<string, Upstream>

export type UpstreamId = keyof typeof UPSTREAMS

export const isUpstreamId = (id: string): id is UpstreamId => Object.hasOwn(UPSTREAMS, id)

export const redirectUrl = (env: Env, id: UpstreamId) =>
  `${env.PUBLIC_ORIGIN}/connect/${id}/callback`

/** Set only for CIMD upstreams; auth() then uses it as the client_id instead of registering. */
export function clientMetadataUrl(env: Env, id: UpstreamId) {
  const upstream: Upstream = UPSTREAMS[id]
  if (!upstream.clientIdMetadataDocument) return undefined
  return `${env.PUBLIC_ORIGIN}/connect/${id}/client-metadata.json`
}

export const clientMetadata = (env: Env, id: UpstreamId) => ({
  client_name: "alexandru.so MCP gateway",
  client_uri: env.PUBLIC_ORIGIN,
  redirect_uris: [redirectUrl(env, id)],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none"
})

/**
 * The document a CIMD upstream fetches to resolve our client_id: a public client
 * (PKCE, no secret) whose only redirect URI is /connect/<id>/callback.
 */
export function clientMetadataDocument(id: UpstreamId, env: Env) {
  const clientId = clientMetadataUrl(env, id)
  if (!clientId) return undefined
  return { client_id: clientId, ...clientMetadata(env, id) }
}

export const reconnectMessage = (env: Env, id: UpstreamId) =>
  `${UPSTREAMS[id].name} sign-in expired. Reconnect at ${env.PUBLIC_ORIGIN}/connect/${id}`

/** Where an upstream's tool list is cached in OAUTH_KV (not a secret). */
export const toolsKey = (id: UpstreamId) => `upstream:${id}:tools`
