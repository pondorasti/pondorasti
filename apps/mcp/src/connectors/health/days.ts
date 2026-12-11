import { type Reading, morningReading } from "./rules"
import { dayRange, localParts, localSql } from "./zone"

/**
 * Per-day reads shared by the `health_*` tools and macro's entrypoint (`macro.ts`), so the
 * site and the tools apply the same rules to the same rows.
 */

/** Apple Watch resting and active energy, which macro sums into each day's burn. */
export const ENERGY_METRICS = ["basal_energy_burned", "active_energy"] as const

/** Every weight reading in a local date range, grouped by day, with the day's morning weight. */
export async function weightDays(db: D1Database, zone: string, from: string, to: string) {
  const { start, end, segs } = dayRange(zone, from, to)
  const { results } = await db
    .prepare(
      "SELECT ts, qty FROM metric_samples WHERE metric = 'weight_body_mass' AND ts >= ? AND ts < ? AND qty IS NOT NULL ORDER BY ts"
    )
    .bind(start, end)
    .all<{ ts: number; qty: number }>()
  const byDay = new Map<string, Reading[]>()
  for (const row of results) {
    const ts = Number(row.ts)
    const local = localParts(segs, ts)
    const list = byDay.get(local.date) ?? []
    byDay.set(local.date, list)
    list.push({ ts, time: local.time, kg: Number(row.qty) })
  }
  return [...byDay].map(([date, readings]) => {
    const morning = morningReading(readings)
    return { date, morning: morning && { time: morning.time, kg: morning.kg }, readings }
  })
}

/**
 * Each local day's total of cumulative metrics (energy, steps), in one query, oldest first.
 * A metric with no samples on a day is absent from that day; days with none are left out.
 */
export async function dailySums<M extends string>(
  db: D1Database,
  zone: string,
  from: string,
  to: string,
  metrics: readonly M[]
): Promise<{ date: string; sums: Partial<Record<M, number>> }[]> {
  const { start, end, segs } = dayRange(zone, from, to)
  const { results } = await db
    .prepare(
      `SELECT date(${localSql("ts", segs)}, 'unixepoch') AS day, metric, sum(qty) AS total
       FROM metric_samples WHERE metric IN (${metrics.map(() => "?").join(", ")}) AND ts >= ? AND ts < ?
       GROUP BY day, metric ORDER BY day`
    )
    .bind(...metrics, start, end)
    .all<{ day: string; metric: M; total: number | null }>()
  const days = new Map<string, Partial<Record<M, number>>>()
  for (const row of results) {
    const sums: Partial<Record<M, number>> = days.get(row.day) ?? {}
    days.set(row.day, sums)
    sums[row.metric] = Number(row.total ?? 0)
  }
  return [...days].map(([date, sums]) => ({ date, sums }))
}
