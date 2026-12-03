import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client"
import { beforeEach, describe, expect, test } from "vite-plus/test"
import { env as moduleEnv } from "../tests/workers"
import { GROUPS_BEFORE_SCOPES, grantedGroups } from "./connectors/groups"
import { CONNECTORS, CONNECT_PAGES, connectorsFor, findConnector } from "./connectors/registry"
import { TEST_CREDENTIALS_KEY, fakeCredentials } from "./credentials/fake-namespace"
import { mcpApi } from "./mcp"

beforeEach(() => {
  const kv = new Map<string, string>()
  // src/mcp.ts reads its bindings from cloudflare:workers. Hevy and Notion register
  // without network calls; Google and the upstreams have no credentials, so none.
  const env: Record<string, unknown> = {
    PUBLIC_ORIGIN: "https://mcp.example.com",
    HEVY_API_KEY: "hevy",
    NOTION_TOKEN: "notion",
    GOOGLE_CLIENT_SECRET: "google-secret",
    CREDENTIALS_KEY: TEST_CREDENTIALS_KEY,
    OAUTH_KV: {
      get: async (key: string) => kv.get(key) ?? null,
      put: async (key: string, value: string) => void kv.set(key, value),
      delete: async (key: string) => void kv.delete(key)
    }
  }
  env.CREDENTIALS = fakeCredentials(() => env as unknown as Env).namespace
  Object.assign(moduleEnv, env)
})

/** tools/list through /mcp for a token whose grant has `props`, as OAuthProvider calls it. */
async function toolsFor(props: unknown) {
  const ctx = {
    props,
    auth: { token: "token", audience: "", scope: ["mcp"], clientId: "client" },
    waitUntil() {},
    passThroughOnException() {}
  } as unknown as ExecutionContext
  const client = new Client({ name: "test", version: "1.0.0" })
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://mcp.example.com/mcp"), {
      fetch: (input, init) => mcpApi.fetch(new Request(input, init), {} as Env, ctx)
    })
  )
  try {
    const { tools } = await client.listTools()
    return [...new Set(tools.map((tool) => tool.name.split("_")[0]))]
  } finally {
    await client.close()
  }
}

describe("tools follow the groups the client was granted", () => {
  test("a client granted only health and fitness gets only those tools", async () => {
    expect(await toolsFor({ userId: "alexandru", groups: ["health"] })).toEqual(["hevy"])
  })

  test("a client granted Notion doesn't get health tools", async () => {
    expect(await toolsFor({ userId: "alexandru", groups: ["notion"] })).toEqual(["notion"])
  })

  test("a client approved before groups existed keeps the groups that existed then", async () => {
    expect(await toolsFor({ userId: "alexandru" })).toEqual(["hevy", "notion"])
    expect(grantedGroups({ userId: "alexandru" })).toEqual(GROUPS_BEFORE_SCOPES)
  })

  test("unknown or malformed groups grant nothing", async () => {
    expect(await toolsFor({ userId: "alexandru", groups: ["bank", "hevy"] })).toEqual([])
    expect(await toolsFor({ userId: "alexandru", groups: "health" })).toEqual([])
    expect(await toolsFor(undefined)).toEqual([])
  })
})

describe("connector registry", () => {
  test("each connector belongs to one group; groups gather their connectors", () => {
    expect(connectorsFor(["google", "robinhood"]).map((connector) => connector.id)).toEqual([
      "google",
      "robinhood"
    ])
    expect(connectorsFor([])).toEqual([])
    expect(new Set(CONNECTORS.map((connector) => connector.id)).size).toBe(CONNECTORS.length)
  })

  test("connectors that link an account get a /connect page login can return to", () => {
    expect(CONNECT_PAGES).toEqual([
      "/connect/google",
      "/connect/notion",
      "/connect/yc",
      "/connect/robinhood",
      "/connect/luma"
    ])
    expect(findConnector("hevy")?.connect).toBeUndefined()
  })

  test("Apple Health's ingest endpoint is served from its registry entry", async () => {
    const health = findConnector("health")!
    expect(health.group).toBe("health")
    const env = { HAE_INGEST_TOKEN: "secret" } as Env
    const ctx = {} as ExecutionContext
    const post = (path: string) =>
      new Request(`https://mcp.example.com${path}`, { method: "POST", body: "{}" })
    expect((await health.routes!(post("/health/ingest"), env, ctx))?.status).toBe(401)
    expect(await health.routes!(post("/health/other"), env, ctx)).toBeUndefined()
  })
})
