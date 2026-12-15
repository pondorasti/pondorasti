import { escape, html, page } from "../../login"
import type { ConnectHandlers } from "../shared/connector"
import { upstreamConnect } from "../upstream/connect"
import { upstreamStore } from "../upstream/proxy"

const INTEGRATION =
  '<a href="https://app.notion.com/developers/connections">Notion connections</a>, choose ' +
  "<b>mcp.alexandru.so</b>, then <b>Content access → Edit access</b>"

/**
 * /connect/notion chooses where notion_* tools come from. Signed in, they are Notion's
 * hosted MCP (everything the Notion account can see, every hosted tool). Disconnected,
 * they are the integration-token tools (only the pages shared with the integration).
 */
export const notionConnect: ConnectHandlers = {
  ...upstreamConnect("notion"),
  async page({ env, session }) {
    const status = await upstreamStore(env, "notion").upstreamStatus("notion")
    const hosted = status !== "disconnected"
    const source = hosted
      ? `<p><b>notion_*</b> tools come from <b>Notion's hosted MCP</b>${status === "expired" ? ", whose sign-in expired: reconnect, or disconnect to fall back to the integration" : ""}. It can reach every page your Notion account can see.</p>`
      : `<p><b>notion_*</b> tools come from the <b>internal integration</b>, which only reaches the pages shared with it (${INTEGRATION}).</p>`
    return html(
      page(
        "Notion",
        `<p>Signed in as <b>${escape(session.email)}</b>.</p>
${source}
<form method="post"><div class="row"><button value="approve">${hosted ? "Reconnect" : "Use"} Notion's hosted MCP</button></div></form>
${
  hosted
    ? `<form method="post" action="/connect/notion/disconnect"><p>Disconnecting forgets the hosted sign-in and goes back to the integration.</p><div class="row"><button value="disconnect">Disconnect hosted MCP</button></div></form>`
    : "<p>Signing in gives the gateway access to everything your Notion account can see, and all of Notion's hosted tools.</p>"
}`
      )
    )
  }
}
