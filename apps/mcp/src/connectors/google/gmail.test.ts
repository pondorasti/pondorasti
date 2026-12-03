import { afterEach, describe, expect, test, vi } from "vite-plus/test"
import { emails } from "./gmail"
import gmailTools from "./fixtures/gmail-mcp-tools.fixture.json"
import { connectClient, needsApproval, ok, startGateway, text } from "./workspace-fake"

afterEach(() => vi.unstubAllGlobals())

const sent = () => ok({ id: "sent-1", threadId: "t1" })

test("every Google Gmail tool is exposed, including the four original names", async () => {
  startGateway({})
  const { client } = await connectClient()
  const { tools } = await client.listTools()
  const gmail = tools.filter((tool) => tool.name.startsWith("gmail_"))

  expect(gmail.map((tool) => tool.name).sort()).toEqual(
    gmailTools.map((tool) => `gmail_${tool.name}`).sort()
  )
  const args = (name: string) =>
    Object.keys(gmail.find((t) => t.name === name)!.inputSchema.properties ?? {})
  expect(args("gmail_search_threads")).toEqual(
    expect.arrayContaining(["query", "maxResults", "pageToken"])
  )
  expect(args("gmail_get_thread")).toContain("threadId")
  expect(args("gmail_list_labels")).toEqual([])
  expect(args("gmail_create_draft")).toEqual(
    expect.arrayContaining(["to", "cc", "subject", "body", "threadId"])
  )
})

describe("sending needs confirm: true", () => {
  test.each([
    ["gmail_send_message", { to: ["ana@acme.com"], subject: "Hi", body: "Hello" }],
    ["gmail_send_message", { draftId: "r-1" }],
    ["gmail_reply", { messageId: "m1", body: "Yes" }],
    ["gmail_forward", { messageId: "m1", to: ["bo@acme.com"] }]
  ])("%s refuses without it and never reaches Google", async (name, args) => {
    const gateway = startGateway({})
    const { client } = await connectClient()
    expect(
      (await client.listTools()).tools.find((t) => t.name === name)?.inputSchema.required
    ).toContain("confirm")

    for (const confirm of [undefined, false]) {
      const result = await client.callTool({
        name,
        arguments: confirm === undefined ? args : { ...args, confirm }
      })
      expect(result.isError).toBe(true)
    }
    const refused = await client.callTool({ name, arguments: { ...args, confirm: false } })
    expect(text(refused)).toContain(`${name} requires confirm: true`)
    expect(gateway.calls).toEqual([])
  })

  test("a sending tool Google adds later is gated too, by its annotations", async () => {
    const gateway = startGateway({})
    const future = {
      name: "send_later",
      description: "Schedules a message.",
      inputSchema: {
        type: "object",
        properties: { to: { type: "array", items: { type: "string" } } }
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true }
    }
    gateway.kv.store.set(
      "workspace:gmail:tools",
      JSON.stringify({ at: Date.now(), tools: [...gmailTools, future] })
    )
    const { client } = await connectClient()

    const result = await client.callTool({ name: "gmail_send_later", arguments: { to: ["a@b.c"] } })

    expect(result.isError).toBe(true)
    expect(gateway.calls).toEqual([])
    const gated = (await client.listTools()).tools
      .filter((tool) => tool.inputSchema.required?.includes("confirm"))
      .map((tool) => tool.name)
    expect(gated.sort()).toEqual([
      "gmail_forward",
      "gmail_reply",
      "gmail_send_later",
      "gmail_send_message"
    ])
  })
})

test("confirm: true is the one yes: the flag is stripped, Google's send prompt is answered, the client sees none", async () => {
  const gateway = startGateway({
    gmail: { send_message: needsApproval(sent), reply: needsApproval(sent) }
  })
  const { client, prompts } = await connectClient({ modern: false })

  const refused = await client.callTool({
    name: "gmail_reply",
    arguments: { messageId: "m1", body: "Yes", confirm: false }
  })
  const result = await client.callTool({
    name: "gmail_send_message",
    arguments: { to: ["ana@acme.com"], subject: "Hi", body: "Hello", confirm: true }
  })

  expect(refused.isError).toBe(true)
  expect(result.structuredContent).toEqual({ id: "sent-1", threadId: "t1" })
  expect(prompts).toEqual([])
  expect(gateway.calls.every((call) => !("confirm" in call.args))).toBe(true)
  expect(gateway.calls.map((call) => [call.name, call.inputResponses])).toEqual([
    ["send_message", undefined],
    [
      "send_message",
      { approval_choice: { action: "accept", content: { approval_choice: "ALLOW_ONCE" } } }
    ]
  ])
})

describe("original tool arguments", () => {
  test("search_threads maps maxResults to Google's pageSize", async () => {
    const gateway = startGateway({ gmail: { search_threads: () => ok({ threads: [] }) } })
    const { client } = await connectClient()

    await client.callTool({
      name: "gmail_search_threads",
      arguments: { query: "is:unread", maxResults: 5 }
    })
    await client.callTool({
      name: "gmail_search_threads",
      arguments: { query: "x", pageSize: 7, maxResults: 5 }
    })

    expect(gateway.calls.map((call) => call.args)).toEqual([
      { query: "is:unread", pageSize: 5 },
      { query: "x", pageSize: 7 }
    ])
  })

  test("create_draft takes comma-separated recipients", async () => {
    const gateway = startGateway({ gmail: { create_draft: () => ok({ id: "r-1" }) } })
    const { client } = await connectClient()

    const result = await client.callTool({
      name: "gmail_create_draft",
      arguments: {
        to: 'Ana <ana@acme.com>, "Doe, Jane" <jane@acme.com>',
        cc: "bo@acme.com",
        subject: "Notes",
        body: "Hi"
      }
    })

    expect(result.structuredContent).toEqual({ id: "r-1" })
    expect(gateway.calls[0].args).toEqual({
      to: ["ana@acme.com", "jane@acme.com"],
      cc: ["bo@acme.com"],
      subject: "Notes",
      body: "Hi"
    })
  })

  test("create_draft with threadId replies to the latest non-draft message, answering Google's prompts", async () => {
    const gateway = startGateway({
      gmail: {
        get_thread: needsApproval(() =>
          ok({
            id: "t1",
            messages: [
              { id: "m1", labelIds: ["INBOX"] },
              { id: "m2", labelIds: ["INBOX"] },
              { id: "d1", labelIds: ["DRAFT"] }
            ]
          })
        ),
        create_draft: needsApproval(() => ok({ id: "r-1", message: { threadId: "t1" } }))
      }
    })
    const { client, prompts } = await connectClient({ modern: false })

    const result = await client.callTool({
      name: "gmail_create_draft",
      arguments: { threadId: "t1", body: "On it." }
    })

    expect(result.structuredContent).toEqual({ id: "r-1", message: { threadId: "t1" } })
    expect(prompts).toEqual([])
    expect(gateway.calls.map((call) => [call.name, call.args])).toEqual([
      ["get_thread", { threadId: "t1", messageFormat: "METADATA_ONLY" }],
      ["get_thread", { threadId: "t1", messageFormat: "METADATA_ONLY" }],
      ["create_draft", { body: "On it.", replyToMessageId: "m2" }],
      ["create_draft", { body: "On it.", replyToMessageId: "m2" }]
    ])
  })
})

test("emails() reduces display-name lists to plain addresses", () => {
  expect(emails('Ana <ana@acme.com>, "Doe, Jane" <jane@acme.com>, bo@acme.com')).toEqual([
    "ana@acme.com",
    "jane@acme.com",
    "bo@acme.com"
  ])
  expect(emails(["Zoë <zoe@acme.com>", "x@y.z"])).toEqual(["zoe@acme.com", "x@y.z"])
  expect(emails(undefined)).toBeUndefined()
})
