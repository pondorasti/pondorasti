import { waitUntil } from "cloudflare:workers"
import type { Tool } from "@modelcontextprotocol/client"

/** Upstream tool lists change rarely: refresh after an hour, keep the last good copy. */
export const TOOLS_MAX_AGE = 60 * 60 * 1000
/** A failed listing is not retried for this long (KV's shortest expiry). */
export const FAILURE_TTL = 60

/** Tools are stored with when they were listed; an older bare array counts as stale. */
type Entry = { at: number; tools: Tool[] }

/**
 * An upstream's tool list, cached in KV under `key`. Only a cold cache waits for the
 * upstream: a stale copy is returned at once and refreshed after the response
 * (stale-while-revalidate). A failure is remembered under `<key>:failed` for a minute
 * so a broken upstream isn't asked again on every request; with nothing cached, that
 * means this throws until the minute is up.
 */
export async function cachedTools(
  kv: KVNamespace,
  key: string,
  list: () => Promise<Tool[]>
): Promise<Tool[]> {
  const stored = await kv.get<Entry | Tool[]>(key, "json")
  const cached = Array.isArray(stored) ? { at: 0, tools: stored } : stored
  if (cached && Date.now() - cached.at < TOOLS_MAX_AGE) return cached.tools

  const failed = await kv.get(`${key}:failed`)
  if (!cached) {
    if (failed !== null) throw new Error(`Listing tools failed less than a minute ago: ${failed}`)
    return refresh(kv, key, list)
  }
  if (failed === null) {
    waitUntil(
      refresh(kv, key, list).catch((error) =>
        console.error(`${key}: refreshing tools failed, kept the cached list`, error)
      )
    )
  }
  return cached.tools
}

async function refresh(kv: KVNamespace, key: string, list: () => Promise<Tool[]>) {
  try {
    const tools = await list()
    await kv.put(key, JSON.stringify({ at: Date.now(), tools } satisfies Entry))
    return tools
  } catch (error) {
    const reason = (error instanceof Error ? error.message : String(error)).slice(0, 300)
    await kv.put(`${key}:failed`, reason, { expirationTtl: FAILURE_TTL })
    throw error
  }
}

/** Forgets a tool list and any recorded failure, e.g. after signing in to another account. */
export async function forgetTools(kv: KVNamespace, key: string) {
  await Promise.all([kv.delete(key), kv.delete(`${key}:failed`)])
}
