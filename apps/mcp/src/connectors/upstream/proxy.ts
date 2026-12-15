import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  UrlElicitationRequiredError,
  extractWWWAuthenticateParams,
  type AuthProvider
} from "@modelcontextprotocol/client"
import {
  fromJsonSchema,
  type JsonSchemaType,
  type McpServer,
  type Tool
} from "@modelcontextprotocol/server"
import { credentialStore } from "../../credentials/client"
import { timedFetch } from "../shared/fetch"
import { type ToolResult, toolError } from "../shared/result"
import { cachedTools } from "../shared/tool-cache"
import { needsReconnect } from "./credential"
import { UPSTREAMS, type Upstream, type UpstreamId, reconnectMessage, toolsKey } from "./upstreams"

export const upstreamStore = (env: Env, id: UpstreamId) => credentialStore(env, `upstream:${id}`)

/**
 * How a tool call authenticates: the access token comes from the credential store
 * (fetched once per connection), and a 401 asks the store to refresh. The store runs
 * refreshes one at a time, and skips one if the token was already replaced, so
 * concurrent calls never spend a rotating refresh token twice. The refresh token
 * itself never leaves the store.
 */
export function liveAuth(env: Env, id: UpstreamId): AuthProvider {
  let token: Promise<string | undefined> | undefined
  let sent: string | undefined
  return {
    async token() {
      token ??= upstreamStore(env, id).upstreamToken(id)
      sent = await token
      return sent
    },
    async onUnauthorized({ response }) {
      const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(response)
      const outcome = await upstreamStore(env, id).upstreamRefresh(id, sent, {
        resourceMetadataUrl: resourceMetadataUrl?.href,
        scope
      })
      token = undefined
      if (outcome.status === "reconnect") throw new UnauthorizedError(reconnectMessage(env, id))
      if (outcome.status === "error") throw new Error(outcome.message)
    }
  }
}

async function connect(env: Env, id: UpstreamId) {
  // No elicitation capability: each gateway request is stateless and short-lived, so a
  // prompt from the upstream can't be relayed to the person and answered mid-call.
  // Spec-compliant upstreams therefore take their non-interactive path; a URL
  // elicitation (-32042) is returned to the model as a link to open (see below).
  const client = new Client({ name: "alexandru-mcp", version: "0.1.0" })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(UPSTREAMS[id].url), {
      authProvider: liveAuth(env, id),
      fetch: timedFetch
    })
  )
  return client
}

async function listTools(env: Env, id: UpstreamId) {
  const client = await connect(env, id)
  try {
    return (await client.listTools()).tools
  } finally {
    await client.close()
  }
}

/**
 * Registers an upstream's tools under `<id>_`. The tool list is cached in KV (see
 * cachedTools) so tools/list rarely opens an upstream session; tool calls always go
 * live. An upstream that was never connected contributes no tools; one whose sign-in
 * expired contributes a single `<id>_reconnect` tool that returns the link.
 */
export async function registerUpstream(
  server: McpServer,
  env: Env,
  id: UpstreamId
): Promise<"tools" | "reconnect" | "none"> {
  const status = await upstreamStore(env, id).upstreamStatus(id)
  if (status === "disconnected") return "none"
  if (status === "expired") {
    registerReconnect(server, env, id)
    return "reconnect"
  }

  let tools: Tool[]
  try {
    tools = await cachedTools(env.OAUTH_KV, toolsKey(id), () => listTools(env, id))
  } catch (error) {
    console.error(`upstream ${id}: listing tools failed`, error)
    if (!needsReconnect(error)) return "none"
    registerReconnect(server, env, id)
    return "reconnect"
  }

  const upstream: Upstream = UPSTREAMS[id]
  for (const tool of tools) {
    server.registerTool(
      `${id}_${upstream.toolName?.(tool.name) ?? tool.name}`,
      {
        title: tool.title ? `${UPSTREAMS[id].name}: ${tool.title}` : undefined,
        description: tool.description,
        inputSchema: fromJsonSchema(tool.inputSchema as JsonSchemaType),
        annotations: tool.annotations
      },
      async (args: unknown): Promise<ToolResult> => {
        try {
          const client = await connect(env, id)
          try {
            return (await client.callTool({
              name: tool.name,
              arguments: args as Record<string, unknown>
            })) as ToolResult
          } finally {
            await client.close()
          }
        } catch (error) {
          if (needsReconnect(error)) return toolError(reconnectMessage(env, id))
          if (error instanceof UrlElicitationRequiredError) {
            return toolError(urlElicitationMessage(UPSTREAMS[id].name, error))
          }
          return toolError(error)
        }
      }
    )
  }
  return "tools"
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
