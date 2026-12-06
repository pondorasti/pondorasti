/**
 * Test support: a gateway wired to fake Google Workspace MCP servers over real
 * Streamable HTTP, so tests run the same protocol paths production does. The fakes
 * register Google's recorded tool schemas (the fixtures/*-mcp-tools.fixture.json files, from
 * tools/list on 2026-12-03), so arguments the gateway adapts are validated against
 * what Google actually accepts.
 */
import {
  Client,
  StreamableHTTPClientTransport,
  type ElicitRequest,
  type ElicitResult,
  type Tool
} from "@modelcontextprotocol/client"
import {
  type CallToolResult,
  type InputRequiredResult,
  type JsonSchemaType,
  McpServer,
  type ServerContext,
  createMcpHandler,
  fromJsonSchema,
  inputRequired
} from "@modelcontextprotocol/server"
import { vi } from "vite-plus/test"
import calendarTools from "./fixtures/calendar-mcp-tools.fixture.json"
import { registerCalendar } from "./calendar"
import { registerGmail } from "./gmail"
import gmailTools from "./fixtures/gmail-mcp-tools.fixture.json"
import { verifyRelayState } from "./mcp-proxy"
import { TEST_CREDENTIALS_KEY, fakeCredentials } from "../../credentials/fake-namespace"

export const GOOGLE_STATE = "google-opaque-state"
export const APPROVAL_MESSAGE = 'This agent wants to read **"Launch plan"** from an external user.'

export type Behavior = (args: Record<string, unknown>, ctx: ServerContext) => Outcome
type Outcome = CallToolResult | InputRequiredResult
export type UpstreamCall = {
  server: "gmail" | "calendar"
  name: string
  args: Record<string, unknown>
  inputResponses?: Record<string, unknown>
  requestState?: unknown
}

export const ok = (data: Record<string, unknown> = {}): CallToolResult => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
  structuredContent: data
})

/** Google's approval round as observed on 2026-12-03: one form, then the real answer. */
export const needsApproval =
  (answer: () => Outcome): Behavior =>
  (_args, ctx) => {
    const response = ctx.mcpReq.inputResponses?.approval_choice as ElicitResult | undefined
    if (!response) {
      return inputRequired({
        inputRequests: {
          approval_choice: inputRequired.elicit({
            message: APPROVAL_MESSAGE,
            requestedSchema: {
              type: "object",
              properties: {
                approval_choice: {
                  type: "string",
                  title: "Allow mcp.alexandru.so to use get_thread?",
                  enum: ["ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ONCE"]
                }
              },
              required: ["approval_choice"]
            }
          })
        },
        requestState: GOOGLE_STATE
      })
    }
    if (ctx.mcpReq.requestState() !== GOOGLE_STATE) throw new Error("lost Google's state")
    if (response.action !== "accept" || response.content?.approval_choice === "DENY_ONCE") {
      return {
        isError: true,
        content: [
          { type: "text", text: "Action canceled. The user declined the confirmation request." }
        ]
      }
    }
    return answer()
  }

function fakeServer(
  server: UpstreamCall["server"],
  tools: Tool[],
  behaviors: Record<string, Behavior>,
  calls: UpstreamCall[]
) {
  return createMcpHandler(async () => {
    const fake = new McpServer({ name: `fake-${server}`, version: "1.0.0" })
    for (const tool of tools) {
      fake.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: fromJsonSchema(tool.inputSchema as JsonSchemaType),
          annotations: tool.annotations
        },
        async (args: unknown, ctx: ServerContext): Promise<Outcome> => {
          const input = args as Record<string, unknown>
          calls.push({
            server,
            name: tool.name,
            args: input,
            inputResponses: ctx.mcpReq.inputResponses,
            requestState: ctx.mcpReq.requestState()
          })
          return (behaviors[tool.name] ?? (() => ok()))(input, ctx)
        }
      )
    }
    return fake
  })
}

export function memoryKv(seed: Record<string, unknown> = {}) {
  const store = new Map(
    Object.entries(seed).map(([key, value]) => [
      key,
      typeof value === "string" ? value : JSON.stringify(value)
    ])
  )
  return {
    store,
    get: async (key: string, type?: string) => {
      const value = store.get(key)
      return value === undefined ? null : type === "json" ? JSON.parse(value) : value
    },
    put: async (key: string, value: string) => void store.set(key, value),
    delete: async (key: string) => void store.delete(key)
  }
}

export type Rest = (request: Request) => Promise<Response> | Response

/**
 * Starts the fakes and a gateway, and routes global fetch between them. `rest`
 * answers Calendar REST calls (www.googleapis.com) for the gap-filling tools.
 */
export function startGateway(options: {
  gmail?: Record<string, Behavior>
  calendar?: Record<string, Behavior>
  rest?: Rest
  cacheTools?: boolean
}) {
  const calls: UpstreamCall[] = []
  const kv = memoryKv({
    "google:tokens": {
      refresh_token: "refresh",
      access_token: "google-access-token",
      expires_at: Date.now() + 3_600_000,
      scope: ""
    },
    ...(options.cacheTools !== false && {
      "workspace:gmail:tools": { at: Date.now(), tools: gmailTools },
      "workspace:calendar:tools": { at: Date.now(), tools: calendarTools }
    })
  })
  const credentials = fakeCredentials(() => env)
  // google:tokens is where tokens lived before the credential store, which moves them in.
  const env = {
    OAUTH_KV: kv,
    CREDENTIALS: credentials.namespace,
    CREDENTIALS_KEY: TEST_CREDENTIALS_KEY,
    PUBLIC_ORIGIN: "https://mcp.test",
    GOOGLE_CLIENT_ID: "client-id",
    GOOGLE_CLIENT_SECRET: "client-secret-for-tests"
  } as unknown as Env
  const gmail = fakeServer("gmail", gmailTools as unknown as Tool[], options.gmail ?? {}, calls)
  const calendar = fakeServer(
    "calendar",
    calendarTools as unknown as Tool[],
    options.calendar ?? {},
    calls
  )
  const gateway = createMcpHandler(async () => {
    const server = new McpServer(
      { name: "gateway", version: "1.0.0" },
      { requestState: verifyRelayState(env) }
    )
    await registerGmail(server, env)
    await registerCalendar(server, env)
    return server
  })
  const upstream = { gmail: true, calendar: true }
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const request = new Request(input, init)
    const { host } = new URL(request.url)
    if (host === "gateway.test") return gateway.fetch(request)
    if (host === "gmailmcp.googleapis.com") {
      if (!upstream.gmail) throw new TypeError("fetch failed")
      expectGoogleToken(request)
      return gmail.fetch(request)
    }
    if (host === "calendarmcp.googleapis.com") {
      expectGoogleToken(request)
      return calendar.fetch(request)
    }
    if (host === "www.googleapis.com" && options.rest) return options.rest(request)
    throw new Error(`unexpected request to ${request.url}`)
  })
  vi.stubGlobal("fetch", fetch)
  return { calls, kv, env, fetch, upstream }
}

function expectGoogleToken(request: Request) {
  if (request.headers.get("authorization") !== "Bearer google-access-token") {
    throw new Error("Workspace request without the Google token")
  }
}

/**
 * An MCP client of the gateway that supports form elicitation and answers forms with
 * `answer`. It speaks 2026-07-28 unless `modern: false` makes it a 2025-era client.
 */
export async function connectClient(
  options: { modern?: boolean; answer?: (request: ElicitRequest["params"]) => ElicitResult } = {}
) {
  const prompts: ElicitRequest["params"][] = []
  const client = new Client(
    { name: "test-client", version: "1.0.0" },
    {
      capabilities: { elicitation: { form: {} } },
      ...(options.modern !== false && { versionNegotiation: { mode: { pin: "2026-07-28" } } })
    }
  )
  client.setRequestHandler("elicitation/create", async (request) => {
    prompts.push(request.params)
    return options.answer?.(request.params) ?? { action: "decline" }
  })
  await client.connect(new StreamableHTTPClientTransport(new URL("https://gateway.test/mcp")))
  return { client, prompts }
}

export const allowOnce = (): ElicitResult => ({
  action: "accept",
  content: { approval_choice: "ALLOW_ONCE" }
})

export const text = (result: unknown) =>
  ((result as CallToolResult).content[0] as { text: string } | undefined)?.text ?? ""
