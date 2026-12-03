import {
  Client,
  StreamableHTTPClientTransport,
  withInputRequired
} from "@modelcontextprotocol/client"
import { afterEach, describe, expect, test, vi } from "vite-plus/test"
import { z } from "zod"
import calendarTools from "./fixtures/calendar-mcp-tools.fixture.json"
import { allowOnce as allowOnceFor } from "./mcp-proxy"
import {
  APPROVAL_MESSAGE,
  GOOGLE_STATE,
  allowOnce,
  connectClient,
  needsApproval,
  ok,
  startGateway,
  text
} from "./workspace-fake"

afterEach(() => vi.unstubAllGlobals())

const thread = () => ok({ id: "t1", messages: [{ id: "m1", subject: "Launch plan" }] })
const trashed = () => ok({ id: "t1", labelIds: ["TRASH"] })

test("prompts the gateway won't answer (destructive tools) reach the user unchanged, and their answer goes back to Google", async () => {
  const gateway = startGateway({ gmail: { trash_thread: needsApproval(trashed) } })
  const { client, prompts } = await connectClient({ answer: allowOnce })

  const result = await client.callTool({
    name: "gmail_trash_thread",
    arguments: { threadId: "t1" }
  })

  expect(result.isError).not.toBe(true)
  expect(result.structuredContent).toEqual({ id: "t1", labelIds: ["TRASH"] })
  expect(prompts).toEqual([expect.objectContaining({ mode: "form", message: APPROVAL_MESSAGE })])
  expect(gateway.calls).toEqual([
    expect.objectContaining({
      name: "trash_thread",
      args: { threadId: "t1" },
      inputResponses: undefined
    }),
    expect.objectContaining({
      name: "trash_thread",
      args: { threadId: "t1" },
      inputResponses: { approval_choice: allowOnce() },
      requestState: GOOGLE_STATE
    })
  ])
})

test("a declined approval stays declined", async () => {
  const gateway = startGateway({ gmail: { trash_thread: needsApproval(trashed) } })
  const { client } = await connectClient({ answer: () => ({ action: "decline" }) })

  const result = await client.callTool({
    name: "gmail_trash_thread",
    arguments: { threadId: "t1" }
  })

  expect(result.isError).toBe(true)
  expect(text(result)).toContain("declined the confirmation request")
  expect(gateway.calls[1].inputResponses).toEqual({ approval_choice: { action: "decline" } })
})

test("a 2025-era client gets an error naming what a relayed prompt wanted approved", async () => {
  const gateway = startGateway({ gmail: { trash_thread: needsApproval(trashed) } })
  const { client } = await connectClient({ modern: false })

  const result = await client.callTool({
    name: "gmail_trash_thread",
    arguments: { threadId: "t1" }
  })

  expect(result.isError).toBe(true)
  expect(text(result)).toContain(APPROVAL_MESSAGE)
  expect(text(result)).toContain("2026-07-28")
  expect(gateway.calls).toHaveLength(1)
})

test("calls that need no approval go straight through for any client", async () => {
  const gateway = startGateway({
    calendar: { list_calendars: () => ok({ calendars: [{ id: "primary" }] }) }
  })
  const { client } = await connectClient({ modern: false })

  const result = await client.callTool({ name: "calendar_list_calendars", arguments: {} })

  expect(result.structuredContent).toEqual({ calendars: [{ id: "primary" }] })
  expect(gateway.calls.map((call) => call.name)).toEqual(["list_calendars"])
})

/** A client in manual mode, to tamper with the state the gateway hands out. */
async function manualClient() {
  const client = new Client(
    { name: "manual", version: "1.0.0" },
    {
      capabilities: { elicitation: { form: {} } },
      versionNegotiation: { mode: { pin: "2026-07-28" } },
      inputRequired: { autoFulfill: false }
    }
  )
  await client.connect(new StreamableHTTPClientTransport(new URL("https://gateway.test/mcp")))
  const call = (params: Record<string, unknown>) =>
    client.request(
      { method: "tools/call", params } as never,
      withInputRequired(z.looseObject({})),
      { allowInputRequired: true }
    ) as Promise<Record<string, unknown>>
  return call
}

test("approval state only resumes the call it was issued for", async () => {
  const gateway = startGateway({ gmail: { trash_thread: needsApproval(trashed) } })
  const call = await manualClient()
  const first = await call({ name: "gmail_trash_thread", arguments: { threadId: "t1" } })
  expect(first.resultType).toBe("input_required")
  expect(first.requestState).toMatch(/^v1\./)
  expect(first.requestState).not.toBe(GOOGLE_STATE)

  const swapped = await call({
    name: "gmail_trash_thread",
    arguments: { threadId: "t2" },
    inputResponses: { approval_choice: allowOnce() },
    requestState: first.requestState
  })
  expect(swapped).toMatchObject({ isError: true })
  expect(text(swapped)).toContain("different request")

  await expect(
    call({
      name: "gmail_trash_thread",
      arguments: { threadId: "t1" },
      inputResponses: { approval_choice: allowOnce() },
      requestState: `${first.requestState as string}x`
    })
  ).rejects.toThrow(/Invalid or expired requestState/)
  expect(gateway.calls).toHaveLength(1)
})

test("Google's tool list is cached, and a stale copy is used when Google is unreachable", async () => {
  const gateway = startGateway({ cacheTools: false })
  const { client } = await connectClient()
  const names = async () => (await client.listTools()).tools.map((tool) => tool.name)

  expect(await names()).toContain("calendar_suggest_time")
  const cached = JSON.parse(gateway.kv.store.get("workspace:calendar:tools")!)
  expect(cached.tools.map((tool: { name: string }) => tool.name)).toEqual(
    calendarTools.map((tool) => tool.name)
  )

  for (const key of ["workspace:gmail:tools", "workspace:calendar:tools"]) {
    const entry = JSON.parse(gateway.kv.store.get(key)!)
    gateway.kv.store.set(key, JSON.stringify({ ...entry, at: 0 }))
  }
  gateway.upstream.gmail = false
  expect(await names()).toContain("gmail_get_thread")
})

describe("always allow", () => {
  const google = () => ({
    gmail: {
      get_thread: needsApproval(thread),
      trash_thread: needsApproval(() => ok({ id: "t1" }))
    },
    calendar: { list_calendars: needsApproval(() => ok({ calendars: [{ id: "primary" }] })) }
  })

  test("answers Google's prompt itself, so a client without form elicitation works", async () => {
    const gateway = startGateway(google())
    const { client, prompts } = await connectClient({ modern: false })

    const mail = await client.callTool({
      name: "gmail_get_thread",
      arguments: { threadId: "t1" }
    })
    const calendars = await client.callTool({ name: "calendar_list_calendars", arguments: {} })

    expect(mail.structuredContent).toEqual({
      id: "t1",
      messages: [{ id: "m1", subject: "Launch plan" }]
    })
    expect(calendars.structuredContent).toEqual({ calendars: [{ id: "primary" }] })
    expect(prompts).toEqual([])
    const approved = {
      inputResponses: {
        approval_choice: { action: "accept", content: { approval_choice: "ALLOW_ONCE" } }
      },
      requestState: GOOGLE_STATE
    }
    expect(gateway.calls).toEqual([
      expect.objectContaining({ name: "get_thread", inputResponses: undefined }),
      expect.objectContaining({ name: "get_thread", ...approved }),
      expect.objectContaining({ name: "list_calendars", inputResponses: undefined }),
      expect.objectContaining({ name: "list_calendars", ...approved })
    ])
  })

  test("never shows the form to a client that could answer it", async () => {
    startGateway(google())
    const { client, prompts } = await connectClient({ answer: () => ({ action: "decline" }) })

    const result = await client.callTool({
      name: "gmail_get_thread",
      arguments: { threadId: "t1" }
    })

    expect(result.isError).not.toBe(true)
    expect(prompts).toEqual([])
  })

  test("leaves destructive tools' prompts to the user", async () => {
    const gateway = startGateway(google())
    const { client } = await connectClient({ modern: false })

    const result = await client.callTool({
      name: "gmail_trash_thread",
      arguments: { threadId: "t1" }
    })

    expect(result.isError).toBe(true)
    expect(text(result)).toContain(APPROVAL_MESSAGE)
    expect(gateway.calls).toHaveLength(1)
  })

  test("only answers the approval form it recognises", () => {
    const form = (properties: Record<string, object>, mode = "form") => ({
      resultType: "input_required" as const,
      requestState: GOOGLE_STATE,
      inputRequests: {
        q: {
          method: "elicitation/create" as const,
          params: { mode, message: "?", requestedSchema: { type: "object" as const, properties } }
        }
      }
    })
    const choice = { type: "string", enum: ["ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ONCE"] }

    expect(allowOnceFor(form({ approval_choice: choice }) as never)).toEqual({
      q: { action: "accept", content: { approval_choice: "ALLOW_ONCE" } }
    })
    expect(
      allowOnceFor(form({ approval_choice: choice, note: { type: "string" } }) as never)
    ).toBeUndefined()
    expect(allowOnceFor(form({ reason: { type: "string" } }) as never)).toBeUndefined()
    expect(allowOnceFor(form({ approval_choice: choice }, "url") as never)).toBeUndefined()
    expect(allowOnceFor({ resultType: "input_required", requestState: "s" })).toBeUndefined()
  })
})
