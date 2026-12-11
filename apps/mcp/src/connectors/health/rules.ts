/**
 * Macro's rules for morning weights and finished days, as its earlier iCloud sync script
 * applied them to apps/macro/content/weigh-ins.csv and energy.csv. macro.alexandru.so now
 * reads both through `MacroHealth` (macro.ts), and the `health_*` tools apply the same rules.
 */

/** A morning reading is one taken before noon, local time. */
export const MORNING_BEFORE = "12:00"
/** A reading within five minutes of the one before it is a re-weigh and replaces it. */
export const REWEIGH_SECONDS = 5 * 60
/** A day with less resting energy than this is a partial day (the watch was off). */
export const MIN_RESTING_KCAL = 1500
/** ...and so is one with less active energy than this. */
export const MIN_ACTIVE_KCAL = 100

export type Reading = { ts: number; time: string; kg: number }

/**
 * The day's morning weight: of the readings before noon, after collapsing re-weighs, the
 * first. Readings are minute buckets from HAE; kg is rounded to two decimals.
 */
export function morningReading(readings: readonly Reading[]): Reading | null {
  const kept: Reading[] = []
  const seen = new Set<string>()
  for (const reading of [...readings].sort((a, b) => a.ts - b.ts)) {
    if (reading.time >= MORNING_BEFORE) continue
    const kg = Math.round(reading.kg * 100) / 100
    const id = `${reading.ts}:${kg}`
    if (seen.has(id)) continue
    seen.add(id)
    const last = kept[kept.length - 1]
    if (last && reading.ts - last.ts <= REWEIGH_SECONDS) kept[kept.length - 1] = { ...reading, kg }
    else kept.push({ ...reading, kg })
  }
  return kept[0] ?? null
}

export type EnergyDay = {
  date: string
  resting_kcal: number
  active_kcal: number
  complete: boolean
  reason?: string
}

/** Whole-kcal totals for a day, and whether macro should log it yet. */
export function energyDay(date: string, resting: number, active: number, today: string): EnergyDay {
  const day = { date, resting_kcal: Math.round(resting), active_kcal: Math.round(active) }
  if (date >= today) return { ...day, complete: false, reason: "not over yet" }
  if (resting < MIN_RESTING_KCAL) {
    return {
      ...day,
      complete: false,
      reason: `resting under ${MIN_RESTING_KCAL} kcal: partial day`
    }
  }
  if (active < MIN_ACTIVE_KCAL) {
    return { ...day, complete: false, reason: `active under ${MIN_ACTIVE_KCAL} kcal: partial day` }
  }
  return { ...day, complete: true }
}
