import { Client, InMemoryTransport } from "@modelcontextprotocol/client"
import {
  McpServer,
  UrlElicitationRequiredError,
  createMcpHandler
} from "@modelcontextprotocol/server"
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { z } from "zod"
import { connect } from "../../connect"
import { registerUpstream } from "./proxy"

vi.mock("../../auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../auth")>()),
  getSession: vi.fn<() => Promise<{ email: string }>>(async () => ({
    email: "pondorasti@gmail.com"
  }))
}))

const origin = "https://mcp.example.com"
const clientId = `${origin}/connect/luma/client-metadata.json`
const callback = `${origin}/connect/luma/callback`
// Mirrors what https://mcp.luma.com and https://api.luma.com publish.
const resourceMetadata = {
  resource: "https://mcp.luma.com",
  authorization_servers: ["https://api.luma.com"],
  bearer_methods_supported: ["header"]
}
const serverMetadata = {
  issuer: "https://api.luma.com",
  authorization_endpoint: "https://luma.com/oauth/consent?credential_type=personal",
  token_endpoint: "https://api.luma.com/oauth/token",
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["client_secret_basic", "none", "private_key_jwt"],
  code_challenge_methods_supported: ["S256"],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true
}

const store = new Map<string, string>()
let env: Env
let request: ReturnType<typeof vi.fn<typeof fetch>>
let tokenRequests: URLSearchParams[]
let upstreamAuth: (string | null)[]
let initializeCapabilities: unknown
let validToken: string

const luma = createMcpHandler(() => {
  const server = new McpServer({ name: "luma", version: "1.0.0" })
  server.registerTool(
    "get_event",
    {
      title: "Get event",
      description: "Get an event you manage",
      inputSchema: z.object({ event_id: z.string() }),
      annotations: { readOnlyHint: true }
    },
    async ({ event_id }) => ({ content: [{ type: "text", text: `event ${event_id}` }] })
  )
  server.registerTool(
    "add_ticket_type",
    { description: "Add a paid ticket type", inputSchema: z.object({ event_id: z.string() }) },
    async () => {
      throw new UrlElicitationRequiredError([
        {
          mode: "url",
          elicitationId: "stripe",
          message: "Connect Stripe to sell tickets",
          url: "https://luma.com/stripe/connect"
        }
      ])
    }
  )
  return server
})

beforeEach(() => {
  store.clear()
  tokenRequests = []
  upstreamAuth = []
  initializeCapabilities = undefined
  validToken = "luma-access"
  env = {
    PUBLIC_ORIGIN: origin,
    OAUTH_KV: {
      get: vi.fn<(name: string, type?: string) => Promise<unknown>>(async (name, type) => {
        const value = store.get(name)
        return value === undefined ? null : type === "json" ? JSON.parse(value) : value
      }),
      put: vi.fn<(name: string, value: string) => Promise<void>>(async (name, value) => {
        store.set(name, value)
      }),
      delete: vi.fn<(name: string) => Promise<void>>(async (name) => {
        store.delete(name)
      })
    }
  } as unknown as Env
  request = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const req = new Request(input, init)
    const url = req.url.replace(/\/$/, "")
    if (url === "https://mcp.luma.com/.well-known/oauth-protected-resource") {
      return Response.json(resourceMetadata)
    }
    if (url === "https://api.luma.com/.well-known/oauth-authorization-server") {
      return Response.json(serverMetadata)
    }
    if (url === "https://api.luma.com/oauth/token") {
      const body = new URLSearchParams(await req.text())
      tokenRequests.push(body)
      if (req.headers.has("Authorization")) return new Response(null, { status: 401 })
      validToken = body.get("grant_type") === "refresh_token" ? "luma-refreshed" : "luma-access"
      return Response.json({
        access_token: validToken,
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: `refresh-${tokenRequests.length}`
      })
    }
    if (url === "https://mcp.luma.com") {
      upstreamAuth.push(req.headers.get("Authorization"))
      if (req.headers.get("Authorization") !== `Bearer ${validToken}`) {
        return Response.json(
          { jsonrpc: "2.0", error: { code: -32000, message: "Unauthorized" }, id: null },
          {
            status: 401,
            headers: {
              "WWW-Authenticate": `Bearer resource_metadata="https://mcp.luma.com/.well-known/oauth-protected-resource"`
            }
          }
        )
      }
      if (req.method === "POST") {
        const message = await req.clone().json<{ method?: string; params?: any }>()
        if (message.method === "initialize") initializeCapabilities = message.params.capabilities
      }
      return luma.fetch(req)
    }
    return new Response("Not found", { status: 404 })
  })
  vi.stubGlobal("fetch", request)
})

afterEach(() => vi.unstubAllGlobals())

const post = (path: string) =>
  new Request(origin + path, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
    body: ""
  })

/** POST /connect/luma, then Luma's redirect back to the callback. */
async function link() {
  const started = await connect(post("/connect/luma"), env)
  expect(started?.status).toBe(302)
  const consent = new URL(started!.headers.get("Location")!)
  const state = consent.searchParams.get("state")!
  const finished = await connect(
    new Request(`${callback}?code=luma-code&state=${state}&iss=https://api.luma.com`),
    env
  )
  return { consent, state, finished }
}

async function gateway() {
  const server = new McpServer({ name: "gateway", version: "1.0.0" })
  await registerUpstream(server, env, "luma")
  const client = new Client({ name: "test", version: "1.0.0" })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return client
}

test("the Luma client ID is a public metadata document allowing only the gateway's callback", async () => {
  const response = await connect(new Request(clientId), env)
  expect(response?.status).toBe(200)
  expect(response?.headers.get("Content-Type")).toContain("application/json")
  expect(await response?.json()).toEqual({
    client_id: clientId,
    client_name: "alexandru.so MCP gateway",
    client_uri: origin,
    redirect_uris: [callback],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none"
  })
  expect((await connect(post("/connect/luma/client-metadata.json"), env))?.status).toBe(405)
  expect(
    (await connect(new Request(`${origin}/connect/yc/client-metadata.json`), env))?.status
  ).toBe(404)
})

test("connecting Luma uses the metadata URL as client_id instead of registering", async () => {
  const response = await connect(post("/connect/luma"), env)
  const consent = new URL(response!.headers.get("Location")!)
  expect(consent.origin + consent.pathname).toBe("https://luma.com/oauth/consent")
  expect(Object.fromEntries(consent.searchParams)).toMatchObject({
    credential_type: "personal",
    response_type: "code",
    client_id: clientId,
    redirect_uri: callback,
    code_challenge_method: "S256",
    resource: "https://mcp.luma.com",
    state: store.get("upstream:luma:state")
  })
  expect(JSON.parse(store.get("upstream:luma:client")!)).toMatchObject({ client_id: clientId })
  expect(request.mock.calls.every(([, init]) => (init?.method ?? "GET") === "GET")).toBe(true)
})

test("the callback exchanges the code as a public client and stores refreshable tokens", async () => {
  const { finished, state } = await link()
  expect(finished?.status).toBe(200)
  expect(await finished?.text()).toContain("luma_*")
  expect(Object.fromEntries(tokenRequests[0])).toMatchObject({
    grant_type: "authorization_code",
    code: "luma-code",
    client_id: clientId,
    redirect_uri: callback,
    resource: "https://mcp.luma.com"
  })
  expect(tokenRequests[0].get("code_verifier")).toHaveLength(43)
  expect(tokenRequests[0].has("client_secret")).toBe(false)
  expect(JSON.parse(store.get("upstream:luma:tokens")!)).toMatchObject({
    access_token: "luma-access",
    refresh_token: "refresh-1"
  })
  const replay = await connect(new Request(`${callback}?code=luma-code&state=${state}`), env)
  expect(replay?.status).toBe(400)
})

test("Luma tools are proxied as luma_* with upstream metadata and the stored token", async () => {
  await link()
  const client = await gateway()
  const { tools } = await client.listTools()
  expect(tools.map((tool) => tool.name)).toEqual(["luma_get_event", "luma_add_ticket_type"])
  expect(tools[0]).toMatchObject({
    title: "Luma: Get event",
    description: "Get an event you manage",
    annotations: { readOnlyHint: true }
  })
  const result = await client.callTool({ name: "luma_get_event", arguments: { event_id: "evt-1" } })
  expect(result).toMatchObject({ content: [{ type: "text", text: "event evt-1" }] })
  expect(upstreamAuth.at(-1)).toBe("Bearer luma-access")
  // Not advertised: the stateless gateway can't relay a prompt back to the person.
  expect(initializeCapabilities).toEqual({})
})

test("an expired Luma access token is refreshed and saved before the call is retried", async () => {
  await link()
  const client = await gateway()
  validToken = "rotated-elsewhere"
  const result = await client.callTool({ name: "luma_get_event", arguments: { event_id: "evt-2" } })
  expect(result).toMatchObject({ content: [{ text: "event evt-2" }] })
  expect(Object.fromEntries(tokenRequests.at(-1)!)).toMatchObject({
    grant_type: "refresh_token",
    refresh_token: "refresh-1",
    client_id: clientId
  })
  expect(JSON.parse(store.get("upstream:luma:tokens")!)).toMatchObject({
    access_token: "luma-refreshed",
    refresh_token: "refresh-2"
  })
})

test("a URL elicitation from Luma comes back as a link the person can open", async () => {
  await link()
  const client = await gateway()
  const result = await client.callTool({
    name: "luma_add_ticket_type",
    arguments: { event_id: "evt-1" }
  })
  expect(result).toMatchObject({
    isError: true,
    content: [
      {
        type: "text",
        text: expect.stringContaining(
          "Connect Stripe to sell tickets: https://luma.com/stripe/connect"
        )
      }
    ]
  })
})

test("a lapsed Luma sign-in asks for /connect/luma instead of failing opaquely", async () => {
  await link()
  const client = await gateway()
  validToken = "revoked"
  store.set("upstream:luma:tokens", JSON.stringify({ access_token: "stale", token_type: "Bearer" }))
  const result = await client.callTool({ name: "luma_get_event", arguments: { event_id: "evt-3" } })
  expect(result).toMatchObject({
    isError: true,
    content: [{ text: `Luma sign-in expired. Reconnect at ${origin}/connect/luma` }]
  })
})
