/**
 * Turns a Health Auto Export (HAE) JSON payload into rows for D1. HAE's format:
 * https://help.healthyapps.dev/en/health-auto-export/export-format
 *
 * Units are normalized as they come in (lb → kg, mi → km, kJ → kcal, °F → °C...), so
 * changing HAE's unit settings can't mix units in stored history.
 */

export type MetricRow = {
  metric: string
  ts: number
  tz: number
  unit: string
  qty: number | null
  min: number | null
  avg: number | null
  max: number | null
  extra: string | null
  source: string | null
}

export type SleepSegment = {
  start: number
  end: number
  tz: number
  stage: string
  source: string
  hours: number | null
}

export type SeriesRow = {
  series: string
  ts: number
  unit: string | null
  qty: number | null
  min: number | null
  avg: number | null
  max: number | null
  source: string | null
}

export type Workout = {
  id: string
  name: string
  start: number
  end: number
  tz: number
  duration_s: number | null
  location: string | null
  source: string | null
  active_kcal: number | null
  total_kcal: number | null
  distance_km: number | null
  elevation_up_m: number | null
  elevation_down_m: number | null
  min_hr: number | null
  avg_hr: number | null
  max_hr: number | null
  details: Record<string, unknown>
  series: SeriesRow[]
  route: Record<string, unknown>[] | null
}

export type EventKind =
  | "symptom"
  | "state_of_mind"
  | "medication"
  | "ecg"
  | "heart_rate_notification"
  | "cycle_tracking"

export type HealthEvent = {
  /** An EventKind, or the payload's own key for data types HAE adds later. */
  kind: string
  key: string
  start: number
  end: number | null
  tz: number | null
  name: string | null
  value: string | null
  data: Record<string, unknown>
  /** Kept in R2 instead of D1: ECG voltage measurements. */
  blob: unknown[] | null
}

export type Parsed = {
  metrics: MetricRow[]
  sleep: SleepSegment[]
  workouts: Workout[]
  events: HealthEvent[]
  /** Entries that couldn't be read (not an object, or no usable timestamp). */
  skipped: number
  /** Data types this parser doesn't know; their entries are still kept as events. */
  unknownTypes: string[]
}

/** The payload's `data` keys holding events, and the kind each is stored as. */
export const EVENT_TYPES: Record<string, EventKind> = {
  symptoms: "symptom",
  stateOfMind: "state_of_mind",
  medications: "medication",
  ecg: "ecg",
  heartRateNotifications: "heart_rate_notification",
  cycleTracking: "cycle_tracking"
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const str = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null

/** Unit conversions applied at ingest: [stored unit, factor or function]. */
const CONVERSIONS: Record<string, [string, (value: number) => number]> = {
  lb: ["kg", (v) => v * 0.45359237],
  lbs: ["kg", (v) => v * 0.45359237],
  st: ["kg", (v) => v * 6.35029318],
  mi: ["km", (v) => v * 1.609344],
  yd: ["m", (v) => v * 0.9144],
  ft: ["m", (v) => v * 0.3048],
  in: ["cm", (v) => v * 2.54],
  kJ: ["kcal", (v) => v / 4.184],
  degF: ["degC", (v) => ((v - 32) * 5) / 9],
  "mi/hr": ["km/hr", (v) => v * 1.609344],
  "mi/h": ["km/hr", (v) => v * 1.609344],
  fl_oz_us: ["mL", (v) => v * 29.5735295625],
  "fl oz": ["mL", (v) => v * 29.5735295625]
}

export function normalizeUnit(unit: unknown): { unit: string; convert: (v: number) => number } {
  const raw = typeof unit === "string" ? unit : ""
  const conversion = CONVERSIONS[raw]
  return conversion
    ? { unit: conversion[0], convert: conversion[1] }
    : { unit: raw, convert: (v) => v }
}

const convertOrNull = (value: unknown, convert: (v: number) => number) => {
  const n = num(value)
  return n === null ? null : convert(n)
}

/** A `{qty, units}` quantity converted to the target unit family's canonical unit. */
function quantity(value: unknown): { qty: number; unit: string } | null {
  if (!isObject(value)) return null
  const qty = num(value.qty)
  if (qty === null) return null
  const { unit, convert } = normalizeUnit(value.units)
  return { qty: convert(qty), unit }
}

function toKm(value: unknown): number | null {
  const q = quantity(value)
  if (!q) return null
  if (q.unit === "km") return q.qty
  if (q.unit === "m") return q.qty / 1000
  if (q.unit === "cm") return q.qty / 100_000
  return q.qty
}

function toMeters(value: unknown): number | null {
  const q = quantity(value)
  if (!q) return null
  if (q.unit === "km") return q.qty * 1000
  if (q.unit === "cm") return q.qty / 100
  return q.qty
}

function toKcal(value: unknown): number | null {
  return quantity(value)?.qty ?? null
}

const HAE_DATE =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?\s*(?:([+-])(\d{2}):?(\d{2})|Z)?$/

/**
 * HAE's `yyyy-MM-dd HH:mm:ss Z`, ISO 8601 (State of Mind) or Unix seconds (ECG voltages,
 * notification heart rates). Returns Unix seconds and the UTC offset in minutes.
 */
export function parseTime(value: unknown): { ts: number; tz: number } | null {
  if (typeof value === "number" && Number.isFinite(value)) return { ts: Math.round(value), tz: 0 }
  if (typeof value !== "string") return null
  const match = HAE_DATE.exec(value.trim())
  if (match) {
    const [, y, mo, d, h, mi, s, sign, oh, om] = match
    const tz = sign ? (sign === "-" ? -1 : 1) * (Number(oh) * 60 + Number(om)) : 0
    const local = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) / 1000
    return { ts: local - tz * 60, tz }
  }
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? null : { ts: Math.round(parsed / 1000), tz: 0 }
}

function sourceName(value: unknown): string | null {
  if (typeof value === "string") return value || null
  if (isObject(value)) return str(value.name) ?? str(value.identifier)
  return null
}

function omit(object: Json, keys: readonly string[]): Json {
  const out: Json = {}
  for (const [key, value] of Object.entries(object)) if (!keys.includes(key)) out[key] = value
  return out
}

/** JSON with sorted keys, so equal entries hash and compare equal. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    isObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v
  )
}

export async function hashKey(...parts: unknown[]): Promise<string> {
  const bytes = new TextEncoder().encode(canonical(parts))
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  return Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("")
}

const POINT_KEYS = ["date", "qty", "source", "Min", "Avg", "Max"] as const

function metricRows(metric: Json, parsed: Parsed) {
  const name = str(metric.name)
  if (!name || !Array.isArray(metric.data)) {
    parsed.skipped++
    return
  }
  const { unit, convert } = normalizeUnit(metric.units)
  for (const point of metric.data) {
    if (!isObject(point)) {
      parsed.skipped++
      continue
    }
    // Sleep with Summarize Data off: one stage segment per entry.
    if (name === "sleep_analysis" && typeof point.value === "string" && !("totalSleep" in point)) {
      const start = parseTime(point.startDate ?? point.start)
      const end = parseTime(point.endDate ?? point.end)
      if (!start || !end) {
        parsed.skipped++
        continue
      }
      parsed.sleep.push({
        start: start.ts,
        end: end.ts,
        tz: start.tz,
        stage: point.value,
        source: sourceName(point.source) ?? "",
        hours: num(point.qty)
      })
      continue
    }
    const time = parseTime(point.date ?? point.start ?? point.startDate)
    if (!time) {
      parsed.skipped++
      continue
    }
    const rest = omit(point, POINT_KEYS)
    const qty =
      name === "sleep_analysis" && "totalSleep" in point
        ? num(point.totalSleep)
        : convertOrNull(point.qty, convert)
    parsed.metrics.push({
      metric: name,
      ts: time.ts,
      tz: time.tz,
      unit,
      qty,
      min: convertOrNull(point.Min, convert),
      avg: convertOrNull(point.Avg, convert),
      max: convertOrNull(point.Max, convert),
      extra: Object.keys(rest).length ? canonical(rest) : null,
      source: sourceName(point.source)
    })
  }
}

/** Fields of a workout that are per-sample arrays (`{date, qty | Min/Avg/Max}` items). */
function isSeries(value: unknown): value is Json[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item) =>
        isObject(item) && "date" in item && ("qty" in item || "Avg" in item || "Max" in item)
    )
  )
}

const WORKOUT_KEYS = ["id", "name", "start", "end", "duration", "location", "source", "route"]

async function workout(entry: Json, parsed: Parsed) {
  const name = str(entry.name)
  const start = parseTime(entry.start)
  const end = parseTime(entry.end)
  if (!name || !start || !end) {
    parsed.skipped++
    return
  }
  const series: SeriesRow[] = []
  const details: Json = {}
  for (const [key, value] of Object.entries(entry)) {
    if (WORKOUT_KEYS.includes(key)) continue
    if (isSeries(value)) {
      for (const item of value) {
        const time = parseTime(item.date)
        if (!time) continue
        const { unit, convert } = normalizeUnit(item.units)
        series.push({
          series: key,
          ts: time.ts,
          unit: unit || null,
          qty: convertOrNull(item.qty, convert),
          min: convertOrNull(item.Min, convert),
          avg: convertOrNull(item.Avg, convert),
          max: convertOrNull(item.Max, convert),
          source: sourceName(item.source)
        })
      }
    } else {
      details[key] = value
    }
  }
  const heartRate = isObject(entry.heartRate) ? entry.heartRate : {}
  // Version 1 sends activeEnergy as the workout total rather than a series.
  const activeTotal =
    entry.activeEnergyBurned ?? (isObject(entry.activeEnergy) ? entry.activeEnergy : null)
  const route = Array.isArray(entry.route) ? entry.route.filter(isObject) : null
  const location =
    str(entry.location) ??
    (typeof entry.isIndoor === "boolean" ? (entry.isIndoor ? "Indoor" : "Outdoor") : null)
  parsed.workouts.push({
    id: str(entry.id) ?? `v1-${await hashKey(name, entry.start)}`,
    name,
    start: start.ts,
    end: end.ts,
    tz: start.tz,
    duration_s: num(entry.duration) ?? end.ts - start.ts,
    location,
    source: sourceName(entry.source),
    active_kcal: toKcal(activeTotal),
    total_kcal: toKcal(entry.totalEnergy),
    distance_km: toKm(entry.distance),
    elevation_up_m: toMeters(entry.elevationUp),
    elevation_down_m: toMeters(entry.elevationDown),
    min_hr: quantity(heartRate.min)?.qty ?? null,
    avg_hr: quantity(heartRate.avg)?.qty ?? quantity(entry.avgHeartRate)?.qty ?? null,
    max_hr: quantity(heartRate.max)?.qty ?? quantity(entry.maxHeartRate)?.qty ?? null,
    details,
    series,
    route: route && route.length ? route : null
  })
}

/** What identifies an entry of each kind across resends, for those HAE gives no id. */
function identity(kind: string, entry: Json): unknown[] {
  switch (kind) {
    case "symptom":
      return [entry.name, entry.start, entry.end, sourceName(entry.source)]
    case "medication":
      return [entry.displayText, entry.nickname, entry.scheduledDate ?? entry.start]
    case "ecg":
      return [entry.start, sourceName(entry.source)]
    case "heart_rate_notification":
      return [entry.heartNotification, entry.start]
    default:
      return [entry]
  }
}

function describe(kind: string, entry: Json): { name: string | null; value: string | null } {
  const text = (value: unknown) =>
    value === undefined || value === null
      ? null
      : typeof value === "string"
        ? value
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value as number | boolean)
  switch (kind) {
    case "symptom":
      return { name: text(entry.name), value: text(entry.severity) }
    case "state_of_mind":
      return { name: text(entry.kind), value: text(entry.valenceClassification) }
    case "medication":
      return { name: text(entry.displayText ?? entry.nickname), value: text(entry.status) }
    case "ecg":
      return { name: text(entry.classification), value: text(entry.averageHeartRate) }
    case "heart_rate_notification":
      return { name: text(entry.heartNotification), value: text(entry.threshold) }
    default:
      return { name: text(entry.name ?? entry.type), value: text(entry.value ?? entry.flow) }
  }
}

async function event(kind: string, entry: Json, parsed: Parsed) {
  const start = parseTime(entry.start ?? entry.date ?? entry.startDate)
  if (!start) {
    parsed.skipped++
    return
  }
  const end = parseTime(entry.end ?? entry.endDate)
  const blob =
    kind === "ecg" && Array.isArray(entry.voltageMeasurements) ? entry.voltageMeasurements : null
  const data = blob ? omit(entry, ["voltageMeasurements"]) : entry
  parsed.events.push({
    kind,
    key: str(entry.id) ?? (await hashKey(kind, ...identity(kind, entry))),
    start: start.ts,
    end: end?.ts ?? null,
    tz: typeof entry.start === "number" ? null : start.tz,
    ...describe(kind, entry),
    data,
    blob
  })
}

export async function parsePayload(payload: unknown): Promise<Parsed> {
  const parsed: Parsed = {
    metrics: [],
    sleep: [],
    workouts: [],
    events: [],
    skipped: 0,
    unknownTypes: []
  }
  const data = isObject(payload) && isObject(payload.data) ? payload.data : null
  if (!data) throw new Error("Not a Health Auto Export payload: expected a top-level data object.")
  for (const [type, entries] of Object.entries(data)) {
    if (!Array.isArray(entries)) continue
    const known = type === "metrics" || type === "workouts" || type in EVENT_TYPES
    if (!known && entries.length) parsed.unknownTypes.push(type)
    for (const entry of entries) {
      if (!isObject(entry)) parsed.skipped++
      else if (type === "metrics") metricRows(entry, parsed)
      else if (type === "workouts") await workout(entry, parsed)
      else await event(EVENT_TYPES[type] ?? type, entry, parsed)
    }
  }
  return parsed
}
