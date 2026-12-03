import { UPSTREAMS } from "./connectors/upstream/proxy"

/**
 * Every /connect/<id> page (see connect.ts): Google, Notion and each proxied upstream.
 * Signing in from one of them returns there, so a new upstream is covered automatically.
 */
export const CONNECT_PAGES = ["google", "notion", ...Object.keys(UPSTREAMS)].map(
  (id) => `/connect/${id}`
)
