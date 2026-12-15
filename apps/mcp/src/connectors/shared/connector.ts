import type { Session } from "../../auth"
import type { ScopeGroup } from "../groups"
import type { Connector } from "./register"

export type ConnectorStatus = "connected" | "expired" | "disconnected" | "not configured"

/** What a /connect/<id> handler gets once the owner's Google session is checked. */
export type ConnectContext = { request: Request; url: URL; env: Env; session: Session }

/**
 * The /connect/<id> pages for a connector that links an account (see src/connect.ts).
 * The shell checks the method, the form's origin and the owner's session first;
 * without a session it shows a sign-in form and refuses POSTs and callbacks.
 */
export type ConnectHandlers = {
  /** GET /connect/<id>. Defaults to a form that starts the sign-in, showing `status`. */
  page?: (context: ConnectContext) => Response | Promise<Response>
  /** POST /connect/<id>: start the sign-in, usually a redirect to the provider. */
  start?: (context: ConnectContext) => Response | Promise<Response>
  /** POST /connect/<id>/disconnect: forget the sign-in, so its tools go away. */
  disconnect?: (context: ConnectContext) => Response | Promise<Response>
  /** GET /connect/<id>/callback: finish the sign-in. */
  callback?: (context: ConnectContext) => Response | Promise<Response>
  /** Answers every /connect/<id> path to anyone, with no session: static instructions. */
  public?: (request: Request, env: Env) => Response
  /** GET /connect/<id>/client-metadata.json, public: a Client ID Metadata Document. */
  clientMetadata?: (env: Env) => object | undefined
  /**
   * POST /connect/<id>/import, public: move credentials a local helper wrote to KV into
   * the encrypted store now (see scripts/connect-robinhood.mjs). Harmless to call.
   */
  import?: (env: Env) => Promise<{ status: ConnectorStatus }>
}

/**
 * One entry in the connector registry (src/connectors/registry.ts): everything the
 * gateway needs to know about a source of tools.
 */
export type ConnectorEntry = Connector & {
  /** URL-safe and unique: /connect/<id>. */
  id: string
  /** The consent-page checkbox that grants this connector's tools. */
  group: ScopeGroup
  /** Account linking, for connectors that sign in to something. */
  connect?: ConnectHandlers
  /** Whether its tools can be served; shown on /connect pages. */
  status?: (env: Env) => Promise<ConnectorStatus>
  /**
   * Other HTTP endpoints the connector serves (e.g. a data ingest webhook), outside
   * /mcp and /connect. Return undefined for paths that aren't its own. The connector
   * authenticates these requests itself.
   */
  routes?: (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response | undefined>
  // A write policy (which tools change things outside the gateway, and what they need
  // before running, e.g. confirm: true) goes here once there is one shared rule.
}
