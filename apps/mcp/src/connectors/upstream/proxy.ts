import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  UrlElicitationRequiredError,
  auth,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens
} from "@modelcontextprotocol/client"
import {
  fromJsonSchema,
  type JsonSchemaType,
  type McpServer,
  type Tool
} from "@modelcontextprotocol/server"
import { type ToolResult, toolError } from "../shared/result"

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

const TOOLS_TTL = 60 * 60
const FLOW_TTL = 10 * 60

/** OAuthClientProvider backed by KV, one credential set per upstream. */
export class KvOAuthProvider implements OAuthClientProvider {
  /** Set by auth() when the user has to sign in; /connect redirects there. */
  authorizationUrl: URL | undefined

  constructor(
    private readonly id: UpstreamId,
    private readonly env: Env
  ) {}

  private key(name: string) {
    return `upstream:${this.id}:${name}`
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
    await this.env.OAUTH_KV.put(this.key("state"), state, { expirationTtl: FLOW_TTL })
    return state
  }

  /** Single use: the stored state is deleted whether or not it matches. */
  async consumeState(given: string) {
    const stored = await this.env.OAUTH_KV.get(this.key("state"))
    await this.env.OAUTH_KV.delete(this.key("state"))
    return stored !== null && stored === given
  }

  clientInformation() {
    return this.env.OAUTH_KV.get<StoredOAuthClientInformation>(this.key("client"), "json").then(
      (value) => value ?? undefined
    )
  }

  async saveClientInformation(info: StoredOAuthClientInformation) {
    await this.env.OAUTH_KV.put(this.key("client"), JSON.stringify(info))
  }

  tokens() {
    return this.env.OAUTH_KV.get<StoredOAuthTokens>(this.key("tokens"), "json").then(
      (value) => value ?? undefined
    )
  }

  async saveTokens(tokens: StoredOAuthTokens) {
    await this.env.OAUTH_KV.put(this.key("tokens"), JSON.stringify(tokens))
    await this.env.OAUTH_KV.delete(this.key("tools"))
  }

  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url
  }

  async saveCodeVerifier(verifier: string) {
    await this.env.OAUTH_KV.put(this.key("verifier"), verifier, { expirationTtl: FLOW_TTL })
  }

  async codeVerifier() {
    const verifier = await this.env.OAUTH_KV.get(this.key("verifier"))
    if (!verifier) throw new Error("Sign-in expired. Start again.")
    return verifier
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    const names = {
      all: ["client", "tokens", "verifier", "tools"],
      client: ["client"],
      tokens: ["tokens", "tools"],
      verifier: ["verifier"],
      discovery: []
    }[scope]
    await Promise.all(names.map((name) => this.env.OAUTH_KV.delete(this.key(name))))
  }

  async cachedTools() {
    return (await this.env.OAUTH_KV.get<Tool[]>(this.key("tools"), "json")) ?? undefined
  }

  async cacheTools(tools: Tool[]) {
    await this.env.OAUTH_KV.put(this.key("tools"), JSON.stringify(tools), {
      expirationTtl: TOOLS_TTL
    })
  }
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
    iss: callback?.iss
  })
}

async function connect(id: UpstreamId, provider: KvOAuthProvider) {
  // No elicitation capability: each gateway request is stateless and short-lived, so a
  // prompt from the upstream can't be relayed to the person and answered mid-call.
  // Spec-compliant upstreams therefore take their non-interactive path; a URL
  // elicitation (-32042) is returned to the model as a link to open (see below).
  const client = new Client({ name: "alexandru-mcp", version: "0.1.0" })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(UPSTREAMS[id].url), { authProvider: provider })
  )
  return client
}

/**
 * Registers an upstream's tools under `<id>_`. The tool list is cached in KV for an
 * hour so tools/list doesn't open an upstream session; tool calls always go live.
 * An upstream that was never connected, or whose sign-in lapsed, contributes no tools.
 */
export async function registerUpstream(server: McpServer, env: Env, id: UpstreamId) {
  const provider = new KvOAuthProvider(id, env)
  if (!(await provider.tokens())) return

  let tools = await provider.cachedTools()
  if (!tools) {
    try {
      const client = await connect(id, provider)
      tools = (await client.listTools()).tools
      await client.close()
      await provider.cacheTools(tools)
    } catch (error) {
      console.error(`upstream ${id}: listing tools failed`, error)
      return
    }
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
          if (error instanceof UnauthorizedError) {
            return toolError(
              `${UPSTREAMS[id].name} sign-in expired. Reconnect at ${env.PUBLIC_ORIGIN}/connect/${id}`
            )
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

/** The upstream needs the person in a browser (e.g. to confirm or pay); hand them the link. */
function urlElicitationMessage(name: string, error: UrlElicitationRequiredError) {
  const steps = error.elicitations.map((step) => `- ${step.message}: ${step.url}`)
  return [
    `${name} needs you to finish this in a browser. Open the link, then retry the tool:`,
    ...steps
  ].join("\n")
}
