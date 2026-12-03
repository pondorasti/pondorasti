import {
  Client,
  OAuthError,
  OAuthErrorCode,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  UrlElicitationRequiredError,
  auth,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens
} from "@modelcontextprotocol/client"
import {
  fromJsonSchema,
  type JsonSchemaType,
  type McpServer,
  type Tool
} from "@modelcontextprotocol/server"
import { timedFetch } from "../shared/fetch"
import { type ToolResult, toolError } from "../shared/result"
import { cachedTools, forgetTools } from "../shared/tool-cache"

type Upstream = {
  name: string
  url: string
  /**
   * Identify the gateway with a Client ID Metadata Document instead of dynamic client
   * registration: the client_id is the URL of the document served at
   * /connect/<id>/client-metadata.json, which the upstream fetches during sign-in.
   */
  clientIdMetadataDocument?: true
}

/**
 * Remote MCP servers the gateway signs into once (via /connect/<id>) and proxies as
 * <id>_<tool>. Their OAuth client registration and tokens live in OAUTH_KV.
 */
export const UPSTREAMS = {
  yc: { name: "YC", url: "https://api.ycombinator.com/v1/mcp" },
  robinhood: { name: "Robinhood", url: "https://agent.robinhood.com/mcp/trading" },
  // Luma has no dynamic client registration and issues no client IDs; CIMD only.
  luma: { name: "Luma", url: "https://mcp.luma.com", clientIdMetadataDocument: true }
} as const satisfies Record<string, Upstream>

export type UpstreamId = keyof typeof UPSTREAMS

export const isUpstreamId = (id: string): id is UpstreamId => Object.hasOwn(UPSTREAMS, id)

const FLOW_TTL = 10 * 60

/**
 * Tool calls and tools/list run in "live" mode: they read and refresh the working
 * credentials and can never start a sign-in. /connect runs in "flow" mode: everything
 * a new sign-in produces (state, PKCE verifier, discovery, client registration) waits
 * under `upstream:<id>:pending:*` for 10 minutes, and only a successful callback swaps
 * it in, so an abandoned or failed reconnect leaves the working tokens alone.
 */
type Mode = "live" | "flow"

/** OAuthClientProvider backed by KV, one credential set per upstream. */
export class KvOAuthProvider implements OAuthClientProvider {
  /** Set by auth() when the user has to sign in; /connect redirects there. */
  authorizationUrl: URL | undefined
  /** The tokens auth() last read, so the ones a failed refresh used. */
  private lastRead: StoredOAuthTokens | undefined
  /** Credential this request found dead; auth() is then told there are no tokens. */
  private dead: string | undefined
  /** Live mode keeps discovery for this request only. */
  private discovery: OAuthDiscoveryState | undefined

  constructor(
    private readonly id: UpstreamId,
    private readonly env: Env,
    private readonly mode: Mode = "live"
  ) {}

  key(name: string) {
    return `upstream:${this.id}:${name}`
  }

  private pending(name: string) {
    return this.key(`pending:${name}`)
  }

  private get kv() {
    return this.env.OAUTH_KV
  }

  get redirectUrl() {
    return `${this.env.PUBLIC_ORIGIN}/connect/${this.id}/callback`
  }

  /** Set only for CIMD upstreams; auth() then uses it as the client_id instead of registering. */
  get clientMetadataUrl() {
    const upstream: Upstream = UPSTREAMS[this.id]
    if (!upstream.clientIdMetadataDocument) return undefined
    return `${this.env.PUBLIC_ORIGIN}/connect/${this.id}/client-metadata.json`
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "alexandru.so MCP gateway",
      client_uri: this.env.PUBLIC_ORIGIN,
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none"
    }
  }

  async state() {
    const state = crypto.randomUUID()
    // A tool call that falls back to a new sign-in can't finish it; keep /connect's.
    if (this.mode === "flow") {
      await this.kv.put(this.pending("state"), state, { expirationTtl: FLOW_TTL })
    }
    return state
  }

  /** Single use: the stored state is deleted whether or not it matches. */
  async consumeState(given: string) {
    const stored = await this.kv.get(this.pending("state"))
    await this.kv.delete(this.pending("state"))
    return stored !== null && stored === given
  }

  async clientInformation() {
    const read = (key: string) => this.kv.get<StoredOAuthClientInformation>(key, "json")
    const pending = this.mode === "flow" ? await read(this.pending("client")) : null
    return pending ?? (await read(this.key("client"))) ?? undefined
  }

  async saveClientInformation(info: StoredOAuthClientInformation) {
    if (this.mode === "flow") {
      await this.kv.put(this.pending("client"), JSON.stringify(info), {
        expirationTtl: FLOW_TTL
      })
    } else {
      await this.kv.put(this.key("client"), JSON.stringify(info))
    }
  }

  /** A sign-in never reuses the working tokens: it always ends at the consent page. */
  async tokens() {
    if (this.mode === "flow") return undefined
    const tokens = await this.storedTokens()
    this.lastRead = tokens
    if (tokens && this.dead === credential(tokens)) return undefined
    return tokens
  }

  private async storedTokens() {
    return (await this.kv.get<StoredOAuthTokens>(this.key("tokens"), "json")) ?? undefined
  }

  /** In flow mode this is the successful callback: the new sign-in replaces the old one. */
  async saveTokens(tokens: StoredOAuthTokens) {
    if (this.mode === "live") {
      await this.kv.put(this.key("tokens"), JSON.stringify(tokens))
      return
    }
    const client = await this.kv.get(this.pending("client"))
    if (client !== null) await this.kv.put(this.key("client"), client)
    await this.kv.put(this.key("tokens"), JSON.stringify(tokens))
    await Promise.all([
      this.kv.delete(this.key("expired")),
      forgetTools(this.kv, this.key("tools")),
      ...["client", "verifier", "discovery"].map((name) => this.kv.delete(this.pending(name)))
    ])
  }

  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url
  }

  async saveCodeVerifier(verifier: string) {
    if (this.mode !== "flow") return
    await this.kv.put(this.pending("verifier"), verifier, { expirationTtl: FLOW_TTL })
  }

  async codeVerifier() {
    const verifier = this.mode === "flow" ? await this.kv.get(this.pending("verifier")) : null
    if (!verifier) throw new Error("Sign-in expired. Start again.")
    return verifier
  }

  /**
   * Which authorization server the sign-in started with, so the callback can be checked
   * against it (SEP-2352). Kept next to the verifier, with the same expiry.
   */
  async saveDiscoveryState(state: OAuthDiscoveryState) {
    if (this.mode === "live") {
      this.discovery = state
      return
    }
    await this.kv.put(this.pending("discovery"), JSON.stringify(state), {
      expirationTtl: FLOW_TTL
    })
  }

  async discoveryState() {
    if (this.mode === "live") return this.discovery
    return (await this.kv.get<OAuthDiscoveryState>(this.pending("discovery"), "json")) ?? undefined
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (this.mode === "flow") {
      const names = {
        all: ["client", "verifier", "discovery"],
        client: ["client"],
        tokens: [],
        verifier: ["verifier"],
        discovery: ["discovery"]
      }[scope]
      await Promise.all(names.map((name) => this.kv.delete(this.pending(name))))
      return
    }
    if (scope === "discovery") this.discovery = undefined
    if (scope === "client" || scope === "all") await this.kv.delete(this.key("client"))
    if (scope === "tokens" || scope === "all") await this.expireTokens()
  }

  /**
   * auth() calls this after a refresh fails with invalid_grant. Another request may
   * have rotated the refresh token meanwhile (or this data centre read a stale copy),
   * so the tokens are only marked dead if KV still holds the ones that failed;
   * otherwise auth() retries once with the newer ones. Nothing is deleted: the marker
   * names the dead credential, so tokens written since (by a refresh elsewhere or a
   * reconnect) are live again as soon as KV shows them.
   */
  async expireTokens() {
    const failed = this.lastRead
    const current = await this.storedTokens()
    if (!current) return
    if (failed && credential(failed) !== credential(current)) return
    this.dead = credential(current)
    await this.kv.put(this.key("expired"), await fingerprint(this.dead))
  }

  /** Whether tools can be listed, or the sign-in has to be redone at /connect/<id>. */
  async status(): Promise<"disconnected" | "expired" | "connected"> {
    const [tokens, expired] = await Promise.all([
      this.storedTokens(),
      this.kv.get(this.key("expired"))
    ])
    if (!tokens) return "disconnected"
    if (expired !== null && expired === (await fingerprint(credential(tokens)))) return "expired"
    return "connected"
  }
}

const credential = (tokens: StoredOAuthTokens) => tokens.refresh_token ?? tokens.access_token

async function fingerprint(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
}

/**
 * The document a CIMD upstream fetches to resolve our client_id: a public client
 * (PKCE, no secret) whose only redirect URI is /connect/<id>/callback.
 */
export function clientMetadataDocument(id: UpstreamId, env: Env) {
  const provider = new KvOAuthProvider(id, env)
  const clientId = provider.clientMetadataUrl
  if (!clientId) return undefined
  return { client_id: clientId, ...provider.clientMetadata }
}

/** Starts or finishes the upstream sign-in; see src/connect.ts. */
export function authorizeUpstream(
  id: UpstreamId,
  provider: KvOAuthProvider,
  callback?: { code: string; iss?: string }
) {
  return auth(provider, {
    serverUrl: UPSTREAMS[id].url,
    authorizationCode: callback?.code,
    iss: callback?.iss,
    fetchFn: timedFetch
  })
}

async function connect(id: UpstreamId, provider: KvOAuthProvider) {
  // No elicitation capability: each gateway request is stateless and short-lived, so a
  // prompt from the upstream can't be relayed to the person and answered mid-call.
  // Spec-compliant upstreams therefore take their non-interactive path; a URL
  // elicitation (-32042) is returned to the model as a link to open (see below).
  const client = new Client({ name: "alexandru-mcp", version: "0.1.0" })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(UPSTREAMS[id].url), {
      authProvider: provider,
      fetch: timedFetch
    })
  )
  return client
}

async function listTools(id: UpstreamId, provider: KvOAuthProvider) {
  const client = await connect(id, provider)
  try {
    return (await client.listTools()).tools
  } finally {
    await client.close()
  }
}

/** The sign-in is gone (expired, revoked or rotated away) rather than briefly failing. */
function needsReconnect(error: unknown) {
  return (
    error instanceof UnauthorizedError ||
    (error instanceof OAuthError &&
      [
        OAuthErrorCode.InvalidGrant,
        OAuthErrorCode.InvalidClient,
        OAuthErrorCode.UnauthorizedClient
      ].includes(error.code as OAuthErrorCode))
  )
}

const reconnectMessage = (env: Env, id: UpstreamId) =>
  `${UPSTREAMS[id].name} sign-in expired. Reconnect at ${env.PUBLIC_ORIGIN}/connect/${id}`

/**
 * Registers an upstream's tools under `<id>_`. The tool list is cached in KV (see
 * cachedTools) so tools/list rarely opens an upstream session; tool calls always go
 * live. An upstream that was never connected contributes no tools; one whose sign-in
 * expired contributes a single `<id>_reconnect` tool that returns the link.
 */
export async function registerUpstream(server: McpServer, env: Env, id: UpstreamId) {
  const provider = new KvOAuthProvider(id, env)
  const status = await provider.status()
  if (status === "disconnected") return
  if (status === "expired") return registerReconnect(server, env, id)

  let tools: Tool[]
  try {
    tools = await cachedTools(env.OAUTH_KV, provider.key("tools"), () => listTools(id, provider))
  } catch (error) {
    console.error(`upstream ${id}: listing tools failed`, error)
    if (needsReconnect(error)) registerReconnect(server, env, id)
    return
  }

  for (const tool of tools) {
    server.registerTool(
      `${id}_${tool.name}`,
      {
        title: tool.title ? `${UPSTREAMS[id].name}: ${tool.title}` : undefined,
        description: tool.description,
        inputSchema: fromJsonSchema(tool.inputSchema as JsonSchemaType),
        annotations: tool.annotations
      },
      async (args: unknown): Promise<ToolResult> => {
        try {
          const client = await connect(id, provider)
          try {
            return (await client.callTool({
              name: tool.name,
              arguments: args as Record<string, unknown>
            })) as ToolResult
          } finally {
            await client.close()
          }
        } catch (error) {
          if (needsReconnect(error)) {
            // auth()'s own retry can fail too; mark the tokens if they are still current.
            if (error instanceof OAuthError) await provider.expireTokens()
            return toolError(reconnectMessage(env, id))
          }
          if (error instanceof UrlElicitationRequiredError) {
            return toolError(urlElicitationMessage(UPSTREAMS[id].name, error))
          }
          return toolError(error)
        }
      }
    )
  }
}

/** Stands in for an upstream's tools while its sign-in needs redoing. */
function registerReconnect(server: McpServer, env: Env, id: UpstreamId) {
  const { name } = UPSTREAMS[id]
  server.registerTool(
    `${id}_reconnect`,
    {
      title: `${name}: Reconnect`,
      description:
        `${name}'s sign-in expired, so its ${id}_* tools are unavailable until the user ` +
        "reconnects it. Call this for the link to give them.",
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    async (): Promise<ToolResult> => toolError(reconnectMessage(env, id))
  )
}

/** The upstream needs the person in a browser (e.g. to confirm or pay); hand them the link. */
function urlElicitationMessage(name: string, error: UrlElicitationRequiredError) {
  const steps = error.elicitations.map((step) => `- ${step.message}: ${step.url}`)
  return [
    `${name} needs you to finish this in a browser. Open the link, then retry the tool:`,
    ...steps
  ].join("\n")
}
