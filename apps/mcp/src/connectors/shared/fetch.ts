/** How long any outbound call may take, headers and body included. */
export const FETCH_TIMEOUT_MS = 30_000

/**
 * fetch for every call the gateway makes to another service: it gives up after 30
 * seconds, so one slow service can't hold a request open, and it doesn't follow
 * redirects unless the caller asks, so credentials never reach another host. The MCP
 * SDK takes it as a transport's `fetch` and as auth()'s `fetchFn`; it follows
 * same-origin redirects itself.
 */
export async function timedFetch(input: RequestInfo | URL, init?: RequestInit) {
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  const own = init?.signal ?? (input instanceof Request ? input.signal : undefined)
  try {
    return await fetch(input, {
      redirect: "manual",
      ...init,
      signal: own ? AbortSignal.any([own, timeout]) : timeout
    })
  } catch (error) {
    if (!timeout.aborted || own?.aborted) throw error
    throw new Error(`${host(input)} did not respond within ${FETCH_TIMEOUT_MS / 1000} seconds.`, {
      cause: error
    })
  }
}

function host(input: RequestInfo | URL) {
  return new URL(input instanceof Request ? input.url : input).host
}
