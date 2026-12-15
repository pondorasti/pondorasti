import type { McpServer } from "@modelcontextprotocol/server"
import { googleConnect, googleConnectionStatus } from "./google/connect"
import { registerGoogle } from "./google/google"
import type { ScopeGroup } from "./groups"
import { registerHealth } from "./health/health"
import { INGEST_PATH, ingest } from "./health/ingest"
import { registerHevy } from "./hevy/hevy"
import { notionConnect } from "./notion/connect"
import { registerNotion } from "./notion/notion"
import type { ConnectorEntry } from "./shared/connector"
import { upstreamConnect } from "./upstream/connect"
import { registerUpstream, upstreamStore } from "./upstream/proxy"
import { UPSTREAMS, type UpstreamId } from "./upstream/upstreams"

/** API-key connectors work once their secret is set. */
const configured = async (secret: string | undefined) =>
  secret ? ("connected" as const) : ("not configured" as const)

/** Each proxied MCP server is its own connector, with its own consent-page group. */
const upstream = (id: UpstreamId): ConnectorEntry => {
  const group: ScopeGroup = id
  return {
    id,
    name: UPSTREAMS[id].name,
    prefixes: [id],
    group,
    register: async (server, env) => {
      await registerUpstream(server, env, id)
    },
    connect: upstreamConnect(id),
    status: (env) => upstreamStore(env, id).upstreamStatus(id)
  }
}

/**
 * Notion's hosted MCP when it is signed in at /connect/notion; otherwise, or when its
 * tools can't be listed, the integration-token tools, so Notion never just disappears.
 */
async function registerNotionTools(server: McpServer, env: Env) {
  const hosted = await registerUpstream(server, env, "notion").catch((error: unknown) => {
    console.error("Notion's hosted MCP unavailable, using the integration", error)
    return "none" as const
  })
  if (hosted !== "tools") registerNotion(server, env)
}

/**
 * Every source of tools, in registration order. Adding a connector is one entry here:
 * the MCP server registers its tools when the client was granted its group, /connect/<id>
 * serves its `connect` pages (and login can return there), and the consent page lists it
 * under its group. See ConnectorEntry for the fields.
 */
export const CONNECTORS: readonly ConnectorEntry[] = [
  {
    id: "hevy",
    name: "Hevy",
    prefixes: ["hevy"],
    group: "health",
    register: registerHevy,
    status: (env) => configured(env.HEVY_API_KEY)
  },
  {
    id: "google",
    name: "Google",
    prefixes: ["gmail", "calendar"],
    group: "google",
    register: registerGoogle,
    connect: googleConnect,
    status: googleConnectionStatus
  },
  {
    id: "notion",
    name: "Notion",
    prefixes: ["notion"],
    group: "notion",
    register: registerNotionTools,
    connect: notionConnect,
    status: async (env) => {
      const hosted = await upstreamStore(env, "notion").upstreamStatus("notion")
      return hosted === "disconnected" ? configured(env.NOTION_TOKEN) : hosted
    }
  },
  {
    id: "health",
    name: "Apple Health",
    prefixes: ["health"],
    group: "health",
    register: registerHealth,
    status: (env) => configured(env.HAE_INGEST_TOKEN),
    // Health Auto Export uploads authenticate with their own bearer token, not OAuth.
    routes: async (request, env) =>
      new URL(request.url).pathname === INGEST_PATH ? ingest(request, env) : undefined
  },
  ...(Object.keys(UPSTREAMS) as UpstreamId[]).filter((id) => id !== "notion").map(upstream)
]

export const findConnector = (id: string) => CONNECTORS.find((connector) => connector.id === id)

/** The connectors a client granted `groups` may use. */
export const connectorsFor = (groups: readonly ScopeGroup[]) =>
  CONNECTORS.filter((connector) => groups.includes(connector.group))

/** Every /connect/<id> page; signing in from one returns there. */
export const CONNECT_PAGES = CONNECTORS.filter((connector) => connector.connect).map(
  (connector) => `/connect/${connector.id}`
)

/** How a connector's tools are named, for pages: "gmail_* and calendar_*". */
export const toolPattern = (connector: Pick<ConnectorEntry, "prefixes">) =>
  connector.prefixes.map((prefix) => `${prefix}_*`).join(" and ")
