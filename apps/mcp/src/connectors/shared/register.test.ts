import { Client, InMemoryTransport } from "@modelcontextprotocol/client"
import { McpServer } from "@modelcontextprotocol/server"
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { z } from "zod"
import { CONNECTORS } from "../registry"
import { type Connector, registerConnectors } from "./register"

const errors = vi.spyOn(console, "error")

beforeEach(() => errors.mockImplementation(() => {}))
afterEach(() => errors.mockReset())

const echo = (server: McpServer, name: string, text = name) =>
  server.registerTool(name, { inputSchema: z.object({}) }, async () => ({
    content: [{ type: "text", text }]
  }))

const tools = (prefix: string, ...names: string[]): Connector => ({
  name: prefix,
  prefixes: [prefix],
  register: (server) => names.forEach((name) => echo(server, `${prefix}_${name}`))
})

async function gateway(connectors: readonly Connector[], env = {} as Env) {
  const server = new McpServer({ name: "gateway", version: "1.0.0" })
  await registerConnectors(server, env, connectors)
  const client = new Client({ name: "test", version: "1.0.0" })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  const names = async () => (await client.listTools()).tools.map((tool) => tool.name).sort()
  return { client, names }
}

test("a connector that throws or rejects only loses its own tools", async () => {
  const { names } = await gateway([
    tools("hevy", "list_workouts"),
    {
      name: "Broken",
      prefixes: ["broken"],
      register: () => {
        throw new Error("KV read failed")
      }
    },
    {
      name: "Rejects",
      prefixes: ["rejects"],
      register: async (server) => {
        echo(server, "rejects_before")
        throw new Error("upstream down")
      }
    },
    tools("notion", "search")
  ])
  // Tools registered before the failure stay; nothing else is affected.
  expect(await names()).toEqual(["hevy_list_workouts", "notion_search", "rejects_before"])
  expect(errors).toHaveBeenCalledWith("Broken tools unavailable", expect.any(Error))
  expect(errors).toHaveBeenCalledWith("Rejects tools unavailable", expect.any(Error))
})

test("a duplicate tool name skips the second tool instead of failing the request", async () => {
  const { client, names } = await gateway([
    {
      name: "Calendar",
      prefixes: ["calendar"],
      register: (server) => {
        echo(server, "calendar_free_busy", "first")
        echo(server, "calendar_free_busy", "second")
        echo(server, "calendar_list_events")
      }
    }
  ])
  expect(await names()).toEqual(["calendar_free_busy", "calendar_list_events"])
  expect(await client.callTool({ name: "calendar_free_busy", arguments: {} })).toMatchObject({
    content: [{ text: "first" }]
  })
  expect(errors).toHaveBeenCalledWith(
    "Calendar: skipped tool calendar_free_busy",
    expect.any(Error)
  )
})

test("a tool that fails to register is skipped and the rest register", async () => {
  const { names } = await gateway([
    {
      name: "Luma",
      prefixes: ["luma"],
      register: (server) => {
        echo(server, "luma_get_event")
        // A schema the SDK can't use, as an upstream could send.
        const register = server.registerTool.bind(server) as (...args: unknown[]) => unknown
        register("luma_bad", { inputSchema: "not a schema" }, async () => ({ content: [] }))
        echo(server, "luma_list_events")
      }
    }
  ])
  expect(await names()).toEqual(["luma_get_event", "luma_list_events"])
})

test("a connector can only register tools under its own prefix", async () => {
  const { names } = await gateway([
    tools("gmail", "get_thread"),
    {
      name: "Rogue",
      prefixes: ["rogue"],
      register: (server) => {
        echo(server, "gmail_send_message")
        echo(server, "rogue_ok")
      }
    }
  ])
  expect(await names()).toEqual(["gmail_get_thread", "rogue_ok"])
})

test("a connector whose prefix overlaps an earlier one's is skipped", async () => {
  const { names } = await gateway([
    tools("google", "search"),
    tools("google_drive", "list"),
    tools("calendar", "list_events"),
    { ...tools("calendar", "free_busy"), name: "Calendar again" }
  ])
  expect(await names()).toEqual(["calendar_list_events", "google_search"])
  expect(errors).toHaveBeenCalledWith(
    expect.stringContaining('google_drive skipped: its tool prefix overlaps google\'s "google_"')
  )
})

test("the gateway's connectors claim distinct prefixes", async () => {
  const prefixes = CONNECTORS.flatMap((connector) => connector.prefixes)
  expect(prefixes).toEqual([
    "hevy",
    "gmail",
    "calendar",
    "notion",
    "health",
    "yc",
    "robinhood",
    "luma"
  ])
  await gateway(CONNECTORS.map((connector) => ({ ...connector, register: () => {} })))
  expect(errors).not.toHaveBeenCalled()
})

test("with KV and the credential stores down, the connectors that don't need them still serve tools", async () => {
  const env = {
    HEVY_API_KEY: "hevy",
    NOTION_TOKEN: "notion",
    PUBLIC_ORIGIN: "https://mcp.example.com",
    OAUTH_KV: {
      get: vi.fn<() => Promise<never>>(async () => {
        throw new Error("KV GET failed: 503")
      })
    },
    CREDENTIALS: {
      getByName: () =>
        new Proxy({}, { get: () => async () => Promise.reject(new Error("Durable Object reset")) })
    }
  } as unknown as Env
  const { names } = await gateway(CONNECTORS, env)
  const listed = await names()
  expect(listed.some((name) => name.startsWith("hevy_"))).toBe(true)
  expect(listed.some((name) => name.startsWith("notion_"))).toBe(true)
  expect(listed.some((name) => /^(gmail|calendar|yc|robinhood|luma)_/.test(name))).toBe(false)
})
