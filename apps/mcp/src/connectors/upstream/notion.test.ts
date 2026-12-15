import { Client, InMemoryTransport } from "@modelcontextprotocol/client"
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server"
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { z } from "zod"
import { connect } from "../../connect"
import { TEST_CREDENTIALS_KEY, fakeCredentials } from "../../credentials/fake-namespace"
import { findConnector } from "../registry"

vi.mock("../../auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../auth")>()),
  getSession: vi.fn<() => Promise<{ email: string }>>(async () => ({ email: "owner@example.com" }))
}))

const origin = "https://mcp.example.com"
// Mirrors what https://mcp.notion.com publishes (checked 2026-12-15).
const resourceMetadata = {
  resource: "https://mcp.notion.com/mcp",
  authorization_servers: ["https://mcp.notion.com"],
  scopes_supported: ["default"],
  bearer_methods_supported: ["header"]
}
const serverMetadata = {
  issuer: "https://mcp.notion.com",
  authorization_endpoint: "https://mcp.notion.com/authorize",
  token_endpoint: "https://mcp.notion.com/token",
  registration_endpoint: "https://mcp.notion.com/register",
  response_types_supported: ["code"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: ["client_secret_basic", "none"],
  code_challenge_methods_supported: ["S256"],
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true
}

/** Notion's hosted MCP, with two of its tools under their real names. */
const hosted = createMcpHandler(() => {
  const server = new McpServer({ name: "notion", version: "1.0.0" })
  server.registerTool(
    "notion-search",
    { description: "Search Notion", inputSchema: z.object({ query: z.string() }) },
    async ({ query }) => ({ content: [{ type: "text", text: `hosted results for ${query}` }] })
  )
  server.registerTool(
    "notion-create-pages",
    { description: "Create pages", inputSchema: z.object({ pages: z.array(z.unknown()) }) },
    async () => ({ content: [{ type: "text", text: "created" }] })
  )
  return server
})

const kv = new Map<string, string>()
let env: Env
let request: ReturnType<typeof vi.fn<typeof fetch>>

beforeEach(() => {
  kv.clear()
  env = {
    PUBLIC_ORIGIN: origin,
    CREDENTIALS_KEY: TEST_CREDENTIALS_KEY,
    OAUTH_KV: {
      get: async (name: string, type?: string) => {
        const value = kv.get(name)
        return value === undefined ? null : type === "json" ? JSON.parse(value) : value
      },
      put: async (name: string, value: string) => void kv.set(name, value),
      delete: async (name: string) => void kv.delete(name)
    }
  } as unknown as Env
  env.CREDENTIALS = fakeCredentials(() => env).namespace
  request = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
    const req = new Request(input, init)
    const url = req.url.replace(/\/$/, "")
    if (url === "https://mcp.notion.com/.well-known/oauth-protected-resource/mcp") {
      return Response.json(resourceMetadata)
    }
    if (url === "https://mcp.notion.com/.well-known/oauth-authorization-server") {
      return Response.json(serverMetadata)
    }
    if (url === "https://mcp.notion.com/token") {
      return Response.json({
        access_token: "notion-access",
        token_type: "Bearer",
        expires_in: 3600,
        refresh_token: "notion-refresh"
      })
    }
    if (url === "https://mcp.notion.com/mcp") {
      if (req.headers.get("Authorization") !== "Bearer notion-access") {
        return new Response(null, {
          status: 401,
          headers: {
            "WWW-Authenticate": `Bearer resource_metadata="https://mcp.notion.com/.well-known/oauth-protected-resource/mcp"`
          }
        })
      }
      return hosted.fetch(req)
    }
    return new Response("Not found", { status: 404 })
  })
  vi.stubGlobal("fetch", request)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const notion = findConnector("notion")!

const post = (path: string) =>
  new Request(origin + path, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/x-www-form-urlencoded" },
    body: ""
  })

/** The notion_* tools a fresh gateway request would list, and a client to call them. */
async function gateway() {
  const server = new McpServer({ name: "gateway", version: "1.0.0" })
  await notion.register(server, env)
  const client = new Client({ name: "test", version: "1.0.0" })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  const names = (await client.listTools()).tools.map((tool) => tool.name).sort()
  return { client, names }
}

async function link() {
  const started = await connect(post("/connect/notion"), env)
  expect(started?.status).toBe(302)
  const consent = new URL(started!.headers.get("Location")!)
  const state = consent.searchParams.get("state")!
  const finished = await connect(
    new Request(
      `${origin}/connect/notion/callback?code=notion-code&state=${state}&iss=https://mcp.notion.com`
    ),
    env
  )
  expect(finished?.status).toBe(200)
  return consent
}

test("until Notion is connected there are no notion_* tools, and the page offers sign-in", async () => {
  expect((await gateway()).names).toEqual([])
  expect(await notion.status?.(env)).toBe("disconnected")
  const page = await (await connect(new Request(`${origin}/connect/notion`), env))!.text()
  expect(page).toContain("Continue to Notion")
  expect(page).not.toContain("/connect/notion/disconnect")
})

test("signing in serves the hosted tools, renamed without Notion's own prefix", async () => {
  const consent = await link()
  expect(consent.origin + consent.pathname).toBe("https://mcp.notion.com/authorize")
  expect(consent.searchParams.get("client_id")).toBe(
    `${origin}/connect/notion/client-metadata.json`
  )

  const { client, names } = await gateway()
  expect(names).toEqual(["notion_create_pages", "notion_search"])
  const result = await client.callTool({ name: "notion_search", arguments: { query: "plans" } })
  expect(result.content).toEqual([{ type: "text", text: "hosted results for plans" }])
})

test("disconnecting forgets the sign-in and its tools", async () => {
  await link()
  const page = await (await connect(new Request(`${origin}/connect/notion`), env))!.text()
  expect(page).toContain('action="/connect/notion/disconnect"')

  const done = await connect(post("/connect/notion/disconnect"), env)
  expect(done?.status).toBe(200)
  expect((await gateway()).names).toEqual([])
  expect(await notion.status?.(env)).toBe("disconnected")
})

test("disconnect only answers a same-origin POST", async () => {
  await link()
  const get = await connect(new Request(`${origin}/connect/notion/disconnect`), env)
  expect(get?.status).toBe(405)
  const foreign = await connect(
    new Request(`${origin}/connect/notion/disconnect`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        "Content-Type": "application/x-www-form-urlencoded"
      }
    }),
    env
  )
  expect(foreign?.status).toBe(403)
  expect((await gateway()).names).toContain("notion_create_pages")
})
