import { WorkerEntrypoint } from "cloudflare:workers"
import { z } from "zod"
import { ENERGY_METRICS, dailySums, weightDays } from "./days"
import { energyDay } from "./rules"
import { addDays, today } from "./zone"

/**
 * What macro.alexandru.so reads from Apple Health, and nothing more: the site is public, so
 * it gets the numbers it shows (morning weights, finished days' energy, daily steps) and not
 * the readings, samples or anything else behind them.
 */
export interface MacroHealthLog {
  /** The time zone the days and times are local to. */
  timeZone: string
  /** Each day's morning weight (`rules.ts`), oldest first. Days without one are left out. */
  weighIns: { date: string; time: string; kg: number }[]
  /** Whole kcal for each complete day (`rules.ts`), oldest first; today never is. */
  energy: { date: string; resting_kcal: number; active_kcal: number }[]
  /** Steps per day, oldest first, today's so far included. Days with none are left out. */
  steps: { date: string; steps: number }[]
}

/** Longest range one call reads, so a bad caller can't scan the whole table at once. */
export const MAX_DAYS = 400

const Range = z.object({ from: z.iso.date(), to: z.iso.date() })

function checkRange(range: unknown) {
  const { from, to } = Range.parse(range)
  if (to < from) throw new Error(`"to" (${to}) is before "from" (${from}).`)
  if (addDays(from, MAX_DAYS - 1) < to) throw new Error(`At most ${MAX_DAYS} days per call.`)
  return { from, to }
}

export async function macroLog(
  db: D1Database,
  timeZone: string,
  from: string,
  to: string
): Promise<MacroHealthLog> {
  const [weights, sums] = await Promise.all([
    weightDays(db, timeZone, from, to),
    dailySums(db, timeZone, from, to, [...ENERGY_METRICS, "step_count"])
  ])
  const now = today(timeZone)
  return {
    timeZone,
    weighIns: weights.flatMap(({ date, morning }) => (morning ? [{ date, ...morning }] : [])),
    energy: sums.flatMap(({ date, sums }) => {
      if (sums.basal_energy_burned === undefined && sums.active_energy === undefined) return []
      const day = energyDay(date, sums.basal_energy_burned ?? 0, sums.active_energy ?? 0, now)
      return day.complete
        ? [{ date, resting_kcal: day.resting_kcal, active_kcal: day.active_kcal }]
        : []
    }),
    steps: sums.flatMap(({ date, sums }) =>
      sums.step_count === undefined ? [] : [{ date, steps: Math.round(sums.step_count) }]
    )
  }
}

/**
 * macro's read path, reached only through a service binding from the `alexandru-macro`
 * Worker (`services` in its wrangler.jsonc): a named entrypoint has no public URL, so it
 * needs no token. Any Worker in the account could bind to it; none but macro does.
 */
export class MacroHealth extends WorkerEntrypoint<Env> {
  async log(range: { from: string; to: string }): Promise<MacroHealthLog> {
    const { from, to } = checkRange(range)
    const zone = this.env.HEALTH_TIME_ZONE || "America/Los_Angeles"
    return macroLog(this.env.HEALTH_DB, zone, from, to)
  }
}
