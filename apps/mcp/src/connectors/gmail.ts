import type { Tool } from "@modelcontextprotocol/client"
import type { McpServer } from "@modelcontextprotocol/server"
import { toolError } from "./result"
import {
  type Relay,
  type WorkspaceToolOptions,
  extendSchema,
  registerWorkspaceTool,
  structured,
  workspaceTools
} from "./workspace"

/**
 * Google tools that send mail. The gateway adds its own approval flag in front of them,
 * and in front of any tool Google marks as a write that reaches outside the mailbox
 * (open-world): today that's exactly these three, so a new sending tool is gated too.
 */
export const SENDING_TOOLS = ["send_message", "reply", "forward"]

const sends = (tool: Tool) =>
  SENDING_TOOLS.includes(tool.name) ||
  (tool.annotations?.openWorldHint === true && tool.annotations.readOnlyHint !== true)

const CONFIRM =
  "Set true only after showing the user the exact recipients, subject and body (or the " +
  "draft being sent) and getting their explicit approval to send."

/**
 * Gmail through Google's Gmail MCP server: every Google tool as `gmail_<name>`, with
 * Google's arguments. Google also asks the user before reading outside mail and before
 * sending; see workspace.ts.
 *
 * The gateway's first four Gmail tools share names with Google's and keep accepting
 * their old arguments: gmail_search_threads (`maxResults`), gmail_get_thread,
 * gmail_list_labels, and gmail_create_draft (comma-separated recipients, `threadId`).
 */
export async function registerGmail(server: McpServer, env: Env) {
  for (const tool of await workspaceTools(env, "gmail")) {
    registerWorkspaceTool(server, env, "gmail", tool, gmailOptions(tool))
  }
}

function gmailOptions(tool: Tool): WorkspaceToolOptions | undefined {
  if (sends(tool)) return requireConfirm(tool)
  if (tool.name === "search_threads") return searchThreads(tool)
  if (tool.name === "create_draft") return createDraft(tool)
  return undefined
}

function requireConfirm(tool: Tool): WorkspaceToolOptions {
  return {
    description:
      `${tool.description ?? ""}\n\nRequires the user's explicit approval: confirm must be ` +
      "true. Prefer gmail_create_draft unless the user asked to send.",
    inputSchema: extendSchema(
      tool.inputSchema,
      { confirm: { type: "boolean", description: CONFIRM } },
      { required: ["confirm"] }
    ),
    handle: async ({ confirm, ...args }, relay) => {
      if (confirm !== true) {
        return toolError(
          `gmail_${tool.name} requires confirm: true. Show the user the exact recipients, ` +
            "subject and body, and get their explicit approval first."
        )
      }
      return relay.forward(tool.name, args)
    }
  }
}

function searchThreads(tool: Tool): WorkspaceToolOptions {
  return {
    inputSchema: extendSchema(tool.inputSchema, {
      maxResults: { type: "integer", minimum: 1, maximum: 50, description: "Same as pageSize." }
    }),
    handle: ({ maxResults, ...args }, relay) =>
      relay.forward("search_threads", { ...args, pageSize: args.pageSize ?? maxResults })
  }
}

function createDraft(tool: Tool): WorkspaceToolOptions {
  const recipients = (name: string) => ({
    description:
      `${(tool.inputSchema.properties?.[name] as { description?: string })?.description ?? ""} ` +
      "A comma-separated string such as `Ana <ana@example.com>, bo@example.com` also works.",
    anyOf: [{ type: "array", items: { type: "string" } }, { type: "string" }]
  })
  return {
    inputSchema: extendSchema(tool.inputSchema, {
      to: recipients("to"),
      cc: recipients("cc"),
      bcc: recipients("bcc"),
      threadId: {
        type: "string",
        description: "Reply to this thread's latest message (instead of replyToMessageId)."
      }
    }),
    handle: async ({ threadId, to, cc, bcc, ...args }, relay) => {
      const draft: Record<string, unknown> = {
        ...args,
        to: emails(to),
        cc: emails(cc),
        bcc: emails(bcc)
      }
      if (typeof threadId === "string" && draft.replyToMessageId === undefined) {
        const latest = await latestMessage(relay, threadId)
        if (typeof latest !== "string") return latest
        draft.replyToMessageId = latest
      }
      return relay.forward("create_draft", draft)
    }
  }
}

/** The thread's last message that isn't a draft, or the approval Google needs first. */
async function latestMessage(relay: Relay, threadId: string) {
  if (typeof relay.carry.replyToMessageId === "string") return relay.carry.replyToMessageId
  const outcome = await relay.call("thread", "get_thread", {
    threadId,
    messageFormat: "METADATA_ONLY"
  })
  if ("pending" in outcome) return outcome.pending
  const { messages = [] } = structured(outcome.result) as {
    messages?: { id: string; labelIds?: string[] }[]
  }
  const latest =
    messages.filter((message) => !message.labelIds?.includes("DRAFT")).at(-1) ?? messages.at(-1)
  if (!latest) throw new Error(`Thread ${threadId} has no message to reply to.`)
  relay.carry.replyToMessageId = latest.id
  return latest.id
}

/** Google takes plain addresses; older callers send `Name <a@b>, c@d` strings. */
export function emails(value: unknown): string[] | undefined {
  if (value === undefined) return undefined
  const parts = Array.isArray(value)
    ? value.filter((part): part is string => typeof part === "string")
    : typeof value === "string"
      ? (value.match(/(?:"[^"]*"|<[^>]*>|[^,])+/g) ?? [])
      : []
  return parts
    .map((part) => /<([^>]+)>/.exec(part)?.[1] ?? part)
    .map((address) => address.trim())
    .filter(Boolean)
}
