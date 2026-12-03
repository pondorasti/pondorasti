import type { McpServer } from "@modelcontextprotocol/server"

/** One source of tools; every tool it registers is named `<prefix>_<name>`. */
export type Connector = {
  name: string
  prefixes: readonly string[]
  register: (server: McpServer, env: Env) => void | Promise<void>
}

/** `a_` and `b_` overlap when one starts the other, e.g. `google` and `google_drive`. */
const overlaps = (a: string, b: string) =>
  `${a}_`.startsWith(`${b}_`) || `${b}_`.startsWith(`${a}_`)

/**
 * Registers every connector's tools so that one failing can't take down the others:
 * each runs on its own (a throw or rejection only loses that connector's tools), each
 * tool is registered on its own (a schema the SDK can't convert, or a duplicate name,
 * only loses that tool), and a connector can only register names under its own
 * prefixes. A connector whose prefix overlaps an earlier one's is skipped entirely.
 */
export async function registerConnectors(
  server: McpServer,
  env: Env,
  connectors: readonly Connector[]
) {
  const claimed: { prefix: string; owner: string }[] = []
  const accepted = connectors.filter((connector) => {
    const clash = claimed.find(({ prefix }) =>
      connector.prefixes.some((own) => overlaps(own, prefix))
    )
    if (clash) {
      console.error(
        `${connector.name} skipped: its tool prefix overlaps ${clash.owner}'s "${clash.prefix}_"`
      )
      return false
    }
    claimed.push(...connector.prefixes.map((prefix) => ({ prefix, owner: connector.name })))
    return true
  })

  const results = await Promise.allSettled(
    accepted.map(async (connector) => connector.register(guarded(server, connector), env))
  )
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(`${accepted[index].name} tools unavailable`, result.reason)
    }
  })
}

/** The server as one connector sees it: registerTool never throws and checks the prefix. */
function guarded(server: McpServer, connector: Connector): McpServer {
  const registerTool = (name: string, ...rest: unknown[]) => {
    if (!connector.prefixes.some((prefix) => name.startsWith(`${prefix}_`))) {
      console.error(
        `${connector.name}: skipped tool ${name}, outside its ${connector.prefixes.join("_*, ")}_*`
      )
      return undefined
    }
    try {
      return (server.registerTool as (...args: unknown[]) => unknown)(name, ...rest)
    } catch (error) {
      console.error(`${connector.name}: skipped tool ${name}`, error)
      return undefined
    }
  }
  return new Proxy(server, {
    get(target, property) {
      if (property === "registerTool") return registerTool
      const value: unknown = Reflect.get(target, property, target)
      return typeof value === "function" ? value.bind(target) : value
    }
  })
}
