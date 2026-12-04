import { html, page } from "../../login"
import type { ConnectHandlers } from "../shared/connector"

/** Notion uses an internal integration token, so /connect/notion only explains page access. */
export const notionConnect: ConnectHandlers = {
  public: () =>
    html(
      page(
        "Notion page access",
        `<p>Notion uses the gateway's internal integration.</p>
<p>Open <a href="https://app.notion.com/developers/connections">Notion connections</a>,
choose <b>mcp.alexandru.so</b>, then <b>Content access → Edit access</b> to choose pages.
Sharing a parent page includes its child pages.</p>`
      )
    )
}
