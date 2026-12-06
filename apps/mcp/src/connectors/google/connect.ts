import { html, page, text } from "../../login"
import type { ConnectHandlers, ConnectorStatus } from "../shared/connector"
import { finishGoogleSignIn, isGoogleConnected, startGoogleSignIn } from "./auth"

/** /connect/google: one sign-in for the gmail_* and calendar_* tools. */
export const googleConnect: ConnectHandlers = {
  async start({ env }) {
    return Response.redirect((await startGoogleSignIn(env)).href, 302)
  },
  async callback({ env, url }) {
    try {
      await finishGoogleSignIn(env, url.searchParams)
    } catch (error) {
      return text(`${error instanceof Error ? error.message : String(error)} Start again.`, 400)
    }
    return html(
      page(
        "Google connected",
        "<p>Its tools now show up as <b>gmail_*</b> and <b>calendar_*</b>.</p>"
      )
    )
  }
}

export async function googleConnectionStatus(env: Env): Promise<ConnectorStatus> {
  return (await isGoogleConnected(env)) ? "connected" : "disconnected"
}
