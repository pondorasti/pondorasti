import {
  Client,
  InsufficientScopeError,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  withInputRequired,
  type CallToolResult,
  type Tool
} from "@modelcontextprotocol/client"
import {
  createRequestStateCodec,
  fromJsonSchema,
  type InputRequiredResult,
  type JsonSchemaType,
  type McpServer,
  type RequestStateCodec,
  type ServerContext
} from "@modelcontextprotocol/server"
import { z } from "zod"
import { GoogleReconnectError, googleAccessToken } from "./google"
import { toolError } from "./result"

/**
 * Google's hosted Workspace MCP servers. Google's policy is that AI agents reach
 * Workspace data through these (or the Workspace CLI) rather than the REST APIs, with
 * enforcement from 2027-02-01. They use the same Google sign-in as google.ts; the OAuth
 * client must have "Use this client for an AI-powered agent" set in the Cloud console.
 *
 * Gmail asks the user before an agent reads mail from outside senders, and before it
 * sends: the server answers `tools/call` with an `input_required` approval form
 * (MCP 2026-07-28). The gateway never answers those itself. It relays the form to the
 * MCP client talking to it and forwards the user's answer, so only clients on the
 * 2026-07-28 protocol with form elicitation can approve. Older clients get an error
 * that says what Google wanted approved.
 */
export const WORKSPACE = {
  gmail: { name: "Gmail", url: "https://gmailmcp.googleapis.com/mcp/v1" },
  calendar: { name: "Calendar", url: "https://calendarmcp.googleapis.com/mcp/v1" }
} as const

export type WorkspaceId = keyof typeof WORKSPACE

/** Google's tool lists change rarely; refresh hourly, keep the last good copy forever. */
const TOOLS_MAX_AGE = 60 * 60 * 1000
/** Long enough for the user to read an approval form and answer it. */
const STATE_TTL_SECONDS = 15 * 60
const PROTOCOL = "2026-07-28"
const CAPABILITIES_KEY = "io.modelcontextprotocol/clientCapabilities"

type Outcome = CallToolResult | InputRequiredResult
type CachedTools = { at: number; tools: Tool[] }

/** What travels through the client between approval rounds. Signed, not encrypted. */
export type RelayState = {
  /** Gateway tool name and a hash of its arguments: a state only resumes the same call. */
  tool: string
  args: string
  /** Which upstream call inside the tool is waiting, for tools that make several. */
  stage: string
  /** Google's own opaque requestState, echoed back to Google verbatim. */
  google?: string
  /** Values a multi-step tool already worked out before it had to stop and ask. */
  carry: Record<string, unknown>
}

async function connect(env: Env, id: WorkspaceId) {
  const client = new Client(
    { name: "mcp.alexandru.so", version: "0.1.0" },
    {
      capabilities: { elicitation: { form: {} } },
      versionNegotiation: { mode: { pin: PROTOCOL } },
      // Manual mode: approval forms come back to the gateway instead of being answered.
      inputRequired: { autoFulfill: false }
    }
  )
  const token = await googleAccessToken(env)
  await client.connect(
    new StreamableHTTPClientTransport(new URL(WORKSPACE[id].url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } }
    })
  )
  return client
}

/** Google's tool list for one server, cached in KV; a stale copy beats losing the tools. */
export async function workspaceTools(env: Env, id: WorkspaceId): Promise<Tool[]> {
  const key = `workspace:${id}:tools`
  const cached = await env.OAUTH_KV.get<CachedTools>(key, "json")
  if (cached && Date.now() - cached.at < TOOLS_MAX_AGE) return cached.tools
  try {
    const client = await connect(env, id)
    try {
      const { tools } = await client.listTools()
      await env.OAUTH_KV.put(key, JSON.stringify({ at: Date.now(), tools } satisfies CachedTools))
      return tools
    } finally {
      await client.close()
    }
  } catch (error) {
    if (!cached) throw error
    console.error(`workspace ${id}: refreshing tools failed, using the cached list`, error)
    return cached.tools
  }
}

let codec: { secret: string; codec: Promise<RequestStateCodec<RelayState>> } | undefined

/**
 * HMAC codec for RelayState. Its key is derived from the Google client secret, so it
 * needs no extra configuration and every Worker isolate agrees on it.
 */
export function relayCodec(env: Env) {
  if (codec?.secret !== env.GOOGLE_CLIENT_SECRET) {
    const secret = env.GOOGLE_CLIENT_SECRET
    codec = {
      secret,
      codec: crypto.subtle
        .digest("SHA-256", new TextEncoder().encode(`mcp.alexandru.so relay state\0${secret}`))
        .then((digest) =>
          createRequestStateCodec<RelayState>({
            key: new Uint8Array(digest),
            ttlSeconds: STATE_TTL_SECONDS,
            bind: (ctx) => ctx.mcpReq.method
          })
        )
    }
  }
  return codec.codec
}

/** McpServer option that verifies RelayState before any tool handler sees it. */
export const verifyRelayState = (env: Env) => ({
  verify: async (state: string, ctx: ServerContext) => (await relayCodec(env)).verify(state, ctx)
})

/**
 * One gateway tool call's conversation with a Workspace server. Each upstream call has
 * a stage name; when Google needs the user's approval, the stage, Google's state and
 * anything in `carry` are sealed into the result the client echoes back on retry.
 */
export class Relay {
  readonly carry: Record<string, unknown>
  private resume?: { stage: string; google?: string; responses: Record<string, unknown> }

  private constructor(
    private readonly env: Env,
    private readonly ctx: ServerContext,
    private readonly id: WorkspaceId,
    private readonly tool: string,
    private readonly args: string
  ) {
    const state = ctx.mcpReq.requestState<RelayState | string>()
    if (state === undefined) {
      this.carry = {}
      return
    }
    if (typeof state !== "object" || state.tool !== tool || state.args !== args) {
      throw new Error("This approval belongs to a different request. Call the tool again.")
    }
    this.carry = { ...state.carry }
    this.resume = {
      stage: state.stage,
      google: state.google,
      responses: ctx.mcpReq.inputResponses ?? {}
    }
  }

  static async open(env: Env, ctx: ServerContext, id: WorkspaceId, tool: string, args: unknown) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(canonicalJson(args))
    )
    const hash = btoa(String.fromCharCode(...new Uint8Array(digest)))
    return new Relay(env, ctx, id, tool, hash)
  }

  /** Calls a Workspace tool; `pending` is what to return when Google wants approval. */
  async call(
    stage: string,
    name: string,
    args: Record<string, unknown>
  ): Promise<{ result: CallToolResult } | { pending: Outcome }> {
    const resume = this.resume?.stage === stage ? this.resume : undefined
    if (resume) this.resume = undefined
    const client = await connect(this.env, this.id)
    let answer: Record<string, unknown>
    try {
      answer = await client.request(
        {
          method: "tools/call",
          params: {
            name,
            arguments: args,
            ...(resume && { inputResponses: resume.responses, requestState: resume.google })
          }
        },
        withInputRequired(z.looseObject({})),
        { allowInputRequired: true }
      )
    } finally {
      await client.close()
    }
    if (answer.resultType !== "input_required") return { result: answer as CallToolResult }

    const asked = answer as unknown as InputRequiredResult
    if (!clientCanApprove(this.ctx)) return { pending: cannotApprove(asked) }
    const state: RelayState = {
      tool: this.tool,
      args: this.args,
      stage,
      google: asked.requestState,
      carry: this.carry
    }
    return {
      pending: {
        resultType: "input_required",
        ...(asked.inputRequests && { inputRequests: asked.inputRequests }),
        requestState: await (await relayCodec(this.env)).mint(state, this.ctx)
      }
    }
  }

  /** A single upstream call whose result, or approval request, is the tool's answer. */
  async forward(name: string, args: Record<string, unknown>): Promise<Outcome> {
    const outcome = await this.call(name, name, args)
    return "pending" in outcome ? outcome.pending : outcome.result
  }
}

export type WorkspaceToolOptions = {
  inputSchema?: Tool["inputSchema"]
  description?: string
  handle?: (args: Record<string, unknown>, relay: Relay) => Promise<Outcome>
}

/**
 * Registers a Workspace tool as `<id>_<name>` with Google's schema and annotations.
 * Options let a tool accept extra arguments (aliases for older gateway tools) or check
 * something before anything reaches Google.
 */
export function registerWorkspaceTool(
  server: McpServer,
  env: Env,
  id: WorkspaceId,
  tool: Tool,
  options: WorkspaceToolOptions = {}
) {
  const name = `${id}_${tool.name}`
  const handle = options.handle ?? ((args, relay) => relay.forward(tool.name, args))
  server.registerTool(
    name,
    {
      title: tool.title ? `${WORKSPACE[id].name}: ${tool.title}` : undefined,
      description: options.description ?? tool.description,
      inputSchema: fromJsonSchema((options.inputSchema ?? tool.inputSchema) as JsonSchemaType),
      annotations: tool.annotations
    },
    async (args: unknown, ctx: ServerContext): Promise<Outcome> => {
      try {
        const input = (args ?? {}) as Record<string, unknown>
        return await handle(input, await Relay.open(env, ctx, id, name, input))
      } catch (error) {
        return toolError(workspaceError(env, error))
      }
    }
  )
}

/** Google's schema with extra properties; `optional` drops names from `required`. */
export function extendSchema(
  schema: Tool["inputSchema"],
  properties: Record<string, object>,
  { required = [], optional = [] }: { required?: string[]; optional?: string[] } = {}
): Tool["inputSchema"] {
  const kept = (schema.required ?? []).filter((name) => !optional.includes(name))
  return {
    ...schema,
    properties: { ...schema.properties, ...properties } as Tool["inputSchema"]["properties"],
    required: [...kept, ...required]
  }
}

/** Throws the text of an upstream error result, for multi-step tools. */
export function structured(result: CallToolResult) {
  if (result.isError) {
    const text = result.content.find((block) => block.type === "text")
    throw new Error(text?.type === "text" ? text.text : "The Workspace call failed.")
  }
  return (result.structuredContent ?? {}) as Record<string, unknown>
}

function clientCanApprove(ctx: ServerContext) {
  const envelope = ctx.mcpReq.envelope as Record<string, { elicitation?: unknown }> | undefined
  return envelope?.[CAPABILITIES_KEY]?.elicitation !== undefined
}

function cannotApprove(asked: InputRequiredResult): CallToolResult {
  const prompts = Object.values(asked.inputRequests ?? {})
    .map((request) =>
      request.method === "elicitation/create" ? `"${request.params.message}"` : undefined
    )
    .filter(Boolean)
  return toolError(
    `Google needs the user's approval for this${prompts.length ? ` (${prompts.join("; ")})` : ""}, ` +
      "but this MCP client can't show approval forms through mcp.alexandru.so. That needs a " +
      `client on MCP protocol ${PROTOCOL} with form elicitation.`
  )
}

function workspaceError(env: Env, error: unknown) {
  if (error instanceof GoogleReconnectError) return error
  if (error instanceof InsufficientScopeError) {
    return new GoogleReconnectError(env, "is missing a permission this tool needs")
  }
  if (error instanceof UnauthorizedError) return new GoogleReconnectError(env, "was rejected")
  return error
}

/** JSON with object keys sorted, so equal arguments hash equally. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .map(
        (key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`
      )
      .join(",")}}`
  }
  return JSON.stringify(value)
}
