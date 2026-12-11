import { env, waitUntil } from "cloudflare:workers"
import { HEALTH_FRESH_SECONDS, TIME_ZONE } from "../config"

/**
 * What the health server's `MacroHealth` entrypoint returns
 * (`MacroHealthLog` in apps/mcp/src/connectors/health/macro.ts): only what this site shows.
 */
export interface HealthLog {
  timeZone: string
  /** Each day's morning weight, oldest first. */
  weighIns: { date: string; time: string; kg: number }[]
  /** Whole kcal for each finished day, oldest first. */
  energy: { date: string; resting_kcal: number; active_kcal: number }[]
  /** Steps per day, oldest first, today's so far included. */
  steps: { date: string; steps: number }[]
}

/** Workers' own cache; the DOM types this app also loads don't know `caches.default`. */
const cache = () => (caches as unknown as { default: Cache }).default

interface MacroHealth {
  log(range: { from: string; to: string }): Promise<HealthLog>
}

/**
 * Apple Health from `from` to `to`, over the `HEALTH` service binding. A read is reused for
 * `HEALTH_FRESH_SECONDS` from the data center's cache, since summing a few months of minute
 * samples takes the server a few hundred milliseconds. Null when the server can't be read, so
 * the dashboard still renders from `content/`.
 */
export async function readHealth(from: string, to: string): Promise<HealthLog | null> {
  // Only ever read here: the Worker answers every request to its domain itself.
  const key = new Request(`${env.PUBLIC_ORIGIN}/.health/${from}/${to}`)
  try {
    const hit = await cache().match(key)
    if (hit) return (await hit.json()) as HealthLog
    const log = await (env.HEALTH as unknown as MacroHealth).log({ from, to })
    if (log.timeZone !== TIME_ZONE) {
      throw new Error(`days are in ${log.timeZone}, not ${TIME_ZONE}`)
    }
    const fresh = Response.json(log, {
      headers: { "Cache-Control": `max-age=${HEALTH_FRESH_SECONDS}` }
    })
    waitUntil(cache().put(key, fresh))
    return log
  } catch (error) {
    console.error("Couldn't read the health server:", error)
    return null
  }
}
