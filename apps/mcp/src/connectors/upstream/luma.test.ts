import { Client, InMemoryTransport } from "@modelcontextprotocol/client"
import {
  McpServer,
  UrlElicitationRequiredError,
  createMcpHandler
} from "@modelcontextprotocol/server"
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test"
import { z } from "zod"
import { connect } from "../../connect"
import { settled } from "../../../tests/workers"
import { TEST_CREDENTIALS_KEY, fakeCredentials } from "../../credentials/fake-namespace"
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
let credentials: ReturnType<typeof fakeCredentials>
let request: ReturnType<typeof vi.fn<typeof fetch>>
let tokenRequests: URLSearchParams[]
let upstreamAuth: (string | null)[]
let initializeCapabilities: unknown
let validToken: string
let kvPut: ReturnType<typeof vi.fn<(name: string, value: string) => Promise<void>>>
/** Luma rotates refresh tokens: only the latest one works, a reused one gets invalid_grant. */
let liveRefresh: string | undefined
/** Runs before the token endpoint answers; may delay it or return a different response. */
let beforeTokenResponse: (body: URLSearchParams, response: Response) => Promise<Response | void>
/** Hosts whose requests never answer (until the timeout aborts them). */
let hanging: Set<string>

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
  liveRefresh = undefined
  beforeTokenResponse = async () => {}
  hanging = new Set()
  credentials = fakeCredentials(() => env)
  env = {
    PUBLIC_ORIGIN: origin,
    CREDENTIALS_KEY: TEST_CREDENTIALS_KEY,
    CREDENTIALS: credentials.namespace,
    OAUTH_KV: {
      get: vi.fn<(name: string, type?: string) => Promise<unknown>>(async (name, type) => {
        const value = store.get(name)
        return value === undefined ? null : type === "json" ? JSON.parse(value) : value
      }),
      put: (kvPut = vi.fn<(name: string, value: string) => Promise<void>>(async (name, value) => {
        store.set(name, value)
      })),
      delete: vi.fn<(name: string) => Promise<void>>(async (name) => {
        store.delete(name)
      })
    }
  } as unknown as Env
  request = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const req = new Request(input, init)
    const url = req.url.replace(/\/$/, "")
    if (hanging.has(new URL(url).host)) return hang(init?.signal ?? req.signal)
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
      const refresh = body.get("grant_type") === "refresh_token"
      let response
      if (refresh && body.get("refresh_token") !== liveRefresh) {
        response = Response.json(
          { error: "invalid_grant", error_description: "Refresh token is invalid" },
          { status: 400 }
        )
      } else {
        validToken = refresh ? `luma-refreshed-${tokenRequests.length}` : "luma-access"
        liveRefresh = `refresh-${tokenRequests.length}`
        response = Response.json({
          access_token: validToken,
          token_type: "Bearer",
          expires_in: 3600,
          refresh_token: liveRefresh
        })
      }
      return (await beforeTokenResponse(body, response)) ?? response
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

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A request that only ends when its signal aborts, like a server that never answers. */
const hang = (signal?: AbortSignal | null) =>
  new Promise<Response>((_, reject) => {
    if (signal?.aborted) reject(signal.reason)
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true })
  })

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

type Working = {
  client?: { client_id: string }
  tokens?: { access_token: string; refresh_token?: string }
  dead?: true
}
/** The working sign-in, decrypted from Luma's credential store. */
const working = () => credentials.peek<Working>("upstream:luma", "working")
const pending = (name: string) => credentials.peek("upstream:luma", `pending:${name}`)
/** Sign-in-in-progress fields, as stored (sealed). */
const pendingEntries = () =>
  [...credentials.storage("upstream:luma").data].filter(([key]) => key.startsWith("vault:pending:"))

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
    state: await pending("state")
  })
  // Kept aside until the callback succeeds.
  expect(await pending("client")).toMatchObject({ client_id: clientId })
  expect(await working()).toBeUndefined()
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
  expect(await working()).toMatchObject({
    client: { client_id: clientId },
    tokens: { access_token: "luma-access", refresh_token: "refresh-1" }
  })
  expect(pendingEntries()).toEqual([])
  // Nothing about the sign-in is left in KV.
  expect([...store.keys()].filter((key) => key.startsWith("upstream:luma:"))).toEqual([])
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
  expect((await working())?.tokens).toMatchObject({
    access_token: "luma-refreshed-2",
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
  await credentials.seed("upstream:luma", "working", {
    ...(await working()),
    tokens: { access_token: "stale", token_type: "Bearer" }
  })
  const result = await client.callTool({ name: "luma_get_event", arguments: { event_id: "evt-3" } })
  expect(result).toMatchObject({
    isError: true,
    content: [{ text: `Luma sign-in expired. Reconnect at ${origin}/connect/luma` }]
  })
})

const tokens = async () => (await working())!.tokens!
const call = (client: Client, event_id = "evt-1") =>
  client.callTool({ name: "luma_get_event", arguments: { event_id } })
const names = async (client: Client) => (await client.listTools()).tools.map((tool) => tool.name)
const reconnectText = `Luma sign-in expired. Reconnect at ${origin}/connect/luma`

describe("concurrent refreshes", () => {
  const refreshes = () => tokenRequests.filter((body) => body.get("grant_type") === "refresh_token")
  /** Both calls were refused with the expired token, so both are asking for a refresh. */
  const bothRefused = () => upstreamAuth.filter((auth) => auth === "Bearer luma-access").length >= 2

  test("two calls with an expired token share one refresh, so the rotated token is spent once", async () => {
    await link()
    const [a, b] = [await gateway(), await gateway()]
    const cachedTools = store.get("upstream:luma:tools")
    validToken = "expired"
    // Luma's answer waits until the second call is queued behind the first's refresh.
    beforeTokenResponse = async (body) => {
      if (body.get("grant_type") === "refresh_token") await until(bothRefused)
    }

    const results = await Promise.all([call(a, "evt-a"), call(b, "evt-b")])
    expect(results).toMatchObject([
      { content: [{ text: "event evt-a" }] },
      { content: [{ text: "event evt-b" }] }
    ])
    // The second call found the token already replaced and retried with it.
    expect(refreshes()).toHaveLength(1)
    expect(refreshes()[0].get("refresh_token")).toBe("refresh-1")
    expect((await tokens()).refresh_token).toBe(liveRefresh)
    expect((await working())?.dead).toBeUndefined()
    expect(store.get("upstream:luma:tools")).toBe(cachedTools)
    expect(await names(await gateway())).toEqual(["luma_get_event", "luma_add_ticket_type"])
  })

  test("calls queued behind a refused refresh get the reconnect link without trying again", async () => {
    await link()
    const [a, b] = [await gateway(), await gateway()]
    validToken = "expired"
    liveRefresh = "revoked"
    beforeTokenResponse = async (body) => {
      if (body.get("grant_type") === "refresh_token") await until(bothRefused)
    }
    const results = await Promise.all([call(a, "evt-a"), call(b, "evt-b")])
    expect(results).toMatchObject([
      { isError: true, content: [{ text: reconnectText }] },
      { isError: true, content: [{ text: reconnectText }] }
    ])
    expect(refreshes()).toHaveLength(1)
  })

  test("a revoked sign-in leaves one tool that returns the reconnect link, until reconnecting", async () => {
    await link()
    const client = await gateway()
    validToken = "expired"
    liveRefresh = "revoked"
    expect(await call(client)).toMatchObject({ isError: true, content: [{ text: reconnectText }] })
    // Marked, not deleted; and the failed fallback didn't start a sign-in.
    expect((await tokens()).refresh_token).toBe("refresh-1")
    expect((await working())?.dead).toBe(true)
    expect(pendingEntries()).toEqual([])

    const expired = await gateway()
    const { tools } = await expired.listTools()
    expect(tools.map((tool) => tool.name)).toEqual(["luma_reconnect"])
    expect(tools[0].description).toContain("luma_*")
    expect(await expired.callTool({ name: "luma_reconnect", arguments: {} })).toMatchObject({
      isError: true,
      content: [{ text: reconnectText }]
    })

    await link()
    expect((await working())?.dead).toBeUndefined()
    const reconnected = await gateway()
    expect(await names(reconnected)).toEqual(["luma_get_event", "luma_add_ticket_type"])
    expect(await call(reconnected)).toMatchObject({ content: [{ text: "event evt-1" }] })
  })

  test("a tool call that falls back to a new sign-in doesn't break a /connect in progress", async () => {
    await link()
    const client = await gateway()
    const started = await connect(post("/connect/luma"), env)
    const state = new URL(started!.headers.get("Location")!).searchParams.get("state")!
    const before = pendingEntries()
    expect(before.length).toBeGreaterThan(0)

    validToken = "expired"
    liveRefresh = "revoked"
    expect(await call(client)).toMatchObject({ content: [{ text: reconnectText }] })
    expect(pendingEntries()).toEqual(before)

    const finished = await connect(
      new Request(`${callback}?code=luma-code&state=${state}&iss=https://api.luma.com`),
      env
    )
    expect(finished?.status).toBe(200)
    expect(await call(await gateway())).toMatchObject({ content: [{ text: "event evt-1" }] })
  })
})

describe("reconnecting", () => {
  /** Links Luma, then checks the working sign-in survives `attempt` untouched. */
  async function keepsWorkingTokens(attempt: () => Promise<Response | undefined>) {
    await link()
    const before = await working()
    const response = await attempt()
    expect(await working()).toEqual(before)
    expect(before?.client).toBeDefined()
    expect(await call(await gateway())).toMatchObject({ content: [{ text: "event evt-1" }] })
    return response
  }

  /** POST /connect/luma, then the callback `params` (state filled in). */
  const callbackWith = (params: string) => async () => {
    const started = await connect(post("/connect/luma"), env)
    const state = new URL(started!.headers.get("Location")!).searchParams.get("state")!
    return connect(new Request(`${callback}?state=${state}&${params}`), env)
  }

  test("starting a sign-in doesn't touch the working one", async () => {
    // An abandoned consent page: started, never finished.
    const response = await keepsWorkingTokens(() => connect(post("/connect/luma"), env))
    expect(response?.status).toBe(302)
    expect(await pending("verifier")).toEqual(expect.any(String))
  })

  test("discovery failing shows an error page and keeps the working sign-in", async () => {
    const response = await keepsWorkingTokens(async () => {
      request.mockImplementationOnce(async () => new Response("down", { status: 503 }))
      return connect(post("/connect/luma"), env)
    })
    expect(response?.status).toBe(502)
    expect(await response?.text()).toMatch(
      /^Luma sign-in could not be started: .+ The existing Luma connection is unchanged\.$/
    )
  })

  test("a declined consent keeps the working sign-in", async () => {
    const response = await keepsWorkingTokens(callbackWith("error=access_denied"))
    expect(response?.status).toBe(400)
    expect(await response?.text()).toContain("unchanged")
  })

  test("a failed code exchange shows an error page and keeps the working sign-in", async () => {
    const response = await keepsWorkingTokens(async () => {
      beforeTokenResponse = async (body) => {
        if (body.get("grant_type") === "authorization_code") {
          return Response.json({ error: "invalid_grant" }, { status: 400 })
        }
      }
      return callbackWith("code=luma-code&iss=https://api.luma.com")()
    })
    expect(response?.status).toBe(502)
    expect(await response?.text()).toMatch(/^Luma sign-in could not be completed: .+unchanged\.$/)
  })

  test("the authorization server is recorded with the verifier and checked on the callback", async () => {
    await connect(post("/connect/luma"), env)
    expect(await pending("discovery")).toMatchObject({
      authorizationServerUrl: "https://api.luma.com",
      authorizationServerMetadata: { issuer: "https://api.luma.com" }
    })
    const storage = credentials.storage("upstream:luma")
    for (const name of ["state", "verifier", "discovery"]) {
      const entry = storage.data.get(`vault:pending:${name}`) as { expiresAt: number }
      expect(entry.expiresAt - Date.now()).toBeGreaterThan(590_000)
      expect(entry.expiresAt - Date.now()).toBeLessThanOrEqual(600_000)
    }
  })

  test.each([
    ["the callback names another issuer", "code=luma-code&iss=https://evil.example"],
    ["the recorded server expired", "code=luma-code&iss=https://api.luma.com&drop=discovery"]
  ])("a callback is refused when %s, keeping the working sign-in", async (_, params) => {
    const response = await keepsWorkingTokens(async () => {
      const started = await connect(post("/connect/luma"), env)
      const state = new URL(started!.headers.get("Location")!).searchParams.get("state")!
      if (params.includes("drop=discovery")) {
        await credentials.storage("upstream:luma").delete("vault:pending:discovery")
      }
      return connect(new Request(`${callback}?state=${state}&${params}`), env)
    })
    expect(response?.status).toBe(502)
    expect(
      tokenRequests.filter((body) => body.get("grant_type") === "authorization_code")
    ).toHaveLength(1)
  })
})

describe("tool list cache", () => {
  test("a stale list is served at once and refreshed after the response", async () => {
    await link()
    const old = [{ name: "get_event", inputSchema: { type: "object" } }]
    store.set("upstream:luma:tools", JSON.stringify(old))
    const listings = () => upstreamAuth.length
    const before = listings()
    expect(await names(await gateway())).toEqual(["luma_get_event"])
    await settled()
    expect(listings()).toBeGreaterThan(before)
    const cached = JSON.parse(store.get("upstream:luma:tools")!)
    expect(Date.now() - cached.at).toBeLessThan(5_000)
    expect(await names(await gateway())).toEqual(["luma_get_event", "luma_add_ticket_type"])
  })

  test("a failing upstream is asked once a minute, not on every request", async () => {
    await link()
    store.delete("upstream:luma:tools")
    hanging.add("mcp.luma.com")
    const timer = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation(() => AbortSignal.abort(timeoutError()))
    vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await names(await gateway())).toEqual([])
    expect(kvPut).toHaveBeenCalledWith(
      "upstream:luma:tools:failed",
      expect.stringContaining("mcp.luma.com did not respond"),
      { expirationTtl: 60 }
    )
    const asked = request.mock.calls.length
    expect(await names(await gateway())).toEqual([])
    expect(request.mock.calls.length).toBe(asked)

    store.delete("upstream:luma:tools:failed")
    hanging.clear()
    timer.mockRestore()
    expect(await names(await gateway())).toEqual(["luma_get_event", "luma_add_ticket_type"])
  })
})

describe("timeouts", () => {
  beforeEach(() => {
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => AbortSignal.abort(timeoutError()))
  })

  test("a Luma call that never answers fails with a timeout instead of hanging", async () => {
    await link()
    const client = await gateway()
    hanging.add("mcp.luma.com")
    const result = await call(client)
    expect(result).toMatchObject({ isError: true })
    expect(JSON.stringify(result.content)).toContain(
      "mcp.luma.com did not respond within 30 seconds"
    )
  })

  test("a sign-in whose discovery never answers ends in an error page", async () => {
    hanging.add("api.luma.com")
    const response = await connect(post("/connect/luma"), env)
    expect(response?.status).toBe(502)
    expect(await response?.text()).toContain("api.luma.com did not respond within 30 seconds")
  })
})

/** Resolves once `condition` holds, checking between other work. */
async function until(condition: () => boolean) {
  while (!condition()) await new Promise((resolve) => setTimeout(resolve, 1))
}

/** What AbortSignal.timeout() aborts with; tests fire it at once instead of after 30s. */
function timeoutError() {
  return new DOMException("The operation was aborted due to timeout", "TimeoutError")
}
