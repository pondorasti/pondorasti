import type { McpServer } from "@modelcontextprotocol/server"
import { z } from "zod"
import { call } from "../shared/result"
import { type Reading, energyDay, morningReading } from "./rules"
import { readJsonBlob } from "./store"
import { type Segments, addDays, dayRange, localParts, localSql, segments, today } from "./zone"

type HealthEnv = Pick<Env, "HEALTH_DB" | "HEALTH_BUCKET" | "HEALTH_TIME_ZONE">
type Row = Record<string, unknown>

const readOnly = { readOnlyHint: true, openWorldHint: false } as const

/** Metrics whose samples add up (a day's steps); the rest are averaged (heart rate). */
export const CUMULATIVE = new Set([
  "active_energy",
  "alcohol_consumption",
  "apple_exercise_time",
  "apple_move_time",
  "apple_stand_hour",
  "apple_stand_time",
  "basal_energy_burned",
  "biotin",
  "caffeine",
  "calcium",
  "carbohydrates",
  "chloride",
  "cholesterol",
  "chromium",
  "copper",
  "cycling_distance",
  "dietary_energy",
  "dietary_sugar",
  "dietary_water",
  "distance_downhill_snow_sports",
  "fiber",
  "flights_climbed",
  "folate",
  "inhaler_usage",
  "insulin_delivery",
  "iodine",
  "iron",
  "magnesium",
  "manganese",
  "mindful_minutes",
  "molybdenum",
  "monounsaturated_fat",
  "niacin",
  "number_of_times_fallen",
  "pantothenic_acid",
  "phosphorus",
  "polyunsaturated_fat",
  "potassium",
  "protein",
  "push_count",
  "riboflavin",
  "saturated_fat",
  "selenium",
  "sexual_activity",
  "sodium",
  "step_count",
  "swimming_distance",
  "swimming_stroke_count",
  "thiamin",
  "time_in_daylight",
  "total_fat",
  "vitamin_a",
  "vitamin_b12",
  "vitamin_b6",
  "vitamin_c",
  "vitamin_d",
  "vitamin_e",
  "vitamin_k",
  "walking_running_distance",
  "wheelchair_distance",
  "zinc"
])

const ASLEEP = new Set(["Core", "Deep", "REM", "Asleep", "Unspecified"])
/** A night runs 18:00 to 18:00 and is named for the morning it ends on. */
const NIGHT_SHIFT = 6 * 3600

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .describe("Local date, YYYY-MM-DD")
const timeZone = z
  .string()
  .optional()
  .describe("IANA time zone for local days and times; defaults to America/Los_Angeles")
const range = {
  from: date.describe("First local date, YYYY-MM-DD"),
  to: date.describe("Last local date (inclusive)")
}
const maxPoints = (fallback: number, what: string) =>
  z
    .number()
    .int()
    .min(0)
    .default(fallback)
    .describe(`Most ${what} to return, evenly spaced; 0 returns every one at full resolution`)

const round = (value: unknown, digits = 3) =>
  typeof value === "number" ? Math.round(value * 10 ** digits) / 10 ** digits : null

const parseJson = (value: unknown) =>
  typeof value === "string" ? (JSON.parse(value) as unknown) : null

/** Evenly spaced picks including the first and last; max 0 keeps everything. */
export function downsample<T>(items: readonly T[], max: number): T[] {
  if (max === 0 || items.length <= max) return [...items]
  if (max === 1) return [items[0]]
  return Array.from(
    { length: max },
    (_, i) => items[Math.round((i * (items.length - 1)) / (max - 1))]
  )
}

function checkRange(from: string, to: string, maxDays?: number) {
  if (to < from) throw new Error(`"to" (${to}) is before "from" (${from}).`)
  if (maxDays && addDays(from, maxDays - 1) < to) {
    throw new Error(`At most ${maxDays} days per call; split the range.`)
  }
}

const isoAt = (zone: string, ts: number) => localParts(segments(zone, ts, ts + 1), ts).iso

async function all(db: D1Database, sql: string, ...params: unknown[]): Promise<Row[]> {
  return (
    await db
      .prepare(sql)
      .bind(...params)
      .all<Row>()
  ).results
}

/** Sleep nights in a range: per source stage totals, the source with the most sleep first. */
async function sleepNights(
  db: D1Database,
  zone: string,
  from: string,
  to: string,
  includeSegments: boolean
) {
  const { start, end, segs } = dayRange(zone, from, to)
  const rows = await all(
    db,
    "SELECT start, end, stage, source FROM sleep_segments WHERE start >= ? AND start < ? ORDER BY start",
    start - NIGHT_SHIFT,
    end - NIGHT_SHIFT
  )
  type Totals = {
    stages: Record<string, number>
    sleepStart?: number
    sleepEnd?: number
    bedStart?: number
    bedEnd?: number
    segments: Row[]
  }
  const nights = new Map<string, Map<string, Totals>>()
  for (const row of rows) {
    const s = Number(row.start)
    const e = Number(row.end)
    const stage = String(row.stage)
    const night = localParts(segs, s + NIGHT_SHIFT).date
    const bySource = nights.get(night) ?? new Map<string, Totals>()
    nights.set(night, bySource)
    const totals = bySource.get(String(row.source)) ?? { stages: {}, segments: [] }
    bySource.set(String(row.source), totals)
    totals.stages[stage] = (totals.stages[stage] ?? 0) + (e - s) / 3600
    if (ASLEEP.has(stage)) {
      totals.sleepStart = Math.min(totals.sleepStart ?? s, s)
      totals.sleepEnd = Math.max(totals.sleepEnd ?? e, e)
    }
    if (stage === "In Bed") {
      totals.bedStart = Math.min(totals.bedStart ?? s, s)
      totals.bedEnd = Math.max(totals.bedEnd ?? e, e)
    }
    if (includeSegments) {
      totals.segments.push({
        stage,
        source: row.source,
        start: localParts(segs, s).iso,
        end: localParts(segs, e).iso
      })
    }
  }
  const asleep = (t: Totals) => [...ASLEEP].reduce((sum, stage) => sum + (t.stages[stage] ?? 0), 0)
  const out: Row[] = []
  for (const [night, bySource] of [...nights].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (night < from || night > to) continue
    const ranked = [...bySource].sort(([, a], [, b]) => asleep(b) - asleep(a))
    const [source, t] = ranked[0]
    const all_ = ranked.map(([, totals]) => totals)
    // "In Bed" usually comes from the iPhone while stages come from the Watch, so bed
    // times span every source.
    const bedStarts = all_.flatMap((x) => (x.bedStart === undefined ? [] : [x.bedStart]))
    const bedEnds = all_.flatMap((x) => (x.bedEnd === undefined ? [] : [x.bedEnd]))
    const time = (ts?: number) => (ts === undefined ? null : localParts(segs, ts).iso)
    out.push({
      date: night,
      source,
      asleep_h: round(asleep(t), 2),
      core_h: round(t.stages.Core ?? 0, 2),
      deep_h: round(t.stages.Deep ?? 0, 2),
      rem_h: round(t.stages.REM ?? 0, 2),
      unspecified_h: round((t.stages.Asleep ?? 0) + (t.stages.Unspecified ?? 0), 2),
      awake_h: round(t.stages.Awake ?? 0, 2),
      in_bed_h: round(Math.max(...all_.map((x) => x.stages["In Bed"] ?? 0)), 2),
      sleep_start: time(t.sleepStart),
      sleep_end: time(t.sleepEnd),
      in_bed_start: bedStarts.length ? time(Math.min(...bedStarts)) : null,
      in_bed_end: bedEnds.length ? time(Math.max(...bedEnds)) : null,
      other_sources:
        ranked.length > 1
          ? ranked.slice(1).map(([name, other]) => ({
              source: name,
              asleep_h: round(asleep(other), 2),
              in_bed_h: round(other.stages["In Bed"] ?? 0, 2)
            }))
          : null,
      segments: includeSegments
        ? all_
            .flatMap((x) => x.segments)
            .sort((a, b) => (String(a.start) < String(b.start) ? -1 : 1))
        : null
    })
  }
  // Nights HAE sent summarized (Summarize Data on) rather than as segments.
  const summaries = await all(
    db,
    "SELECT ts, qty, extra, source FROM metric_samples WHERE metric = 'sleep_analysis' AND ts >= ? AND ts < ? ORDER BY ts",
    start,
    end
  )
  const covered = new Set(out.map((night) => night.date))
  for (const row of summaries) {
    const night = localParts(segs, Number(row.ts)).date
    if (covered.has(night)) continue
    out.push({
      date: night,
      source: row.source,
      asleep_h: round(row.qty, 2),
      summary: parseJson(row.extra)
    })
  }
  return out.sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))
}

function bucketSql(bucket: string, local: string) {
  switch (bucket) {
    case "minute":
      return `strftime('%Y-%m-%dT%H:%M', ${local}, 'unixepoch')`
    case "hour":
      return `strftime('%Y-%m-%dT%H:00', ${local}, 'unixepoch')`
    case "week":
      return `date(${local}, 'unixepoch', 'weekday 0', '-6 days')`
    case "month":
      return `strftime('%Y-%m', ${local}, 'unixepoch')`
    default:
      return `date(${local}, 'unixepoch')`
  }
}

/** A metric's value for one bucket under its default aggregation. */
function autoValue(metric: string, row: Row) {
  if (CUMULATIVE.has(metric)) return { sum: round(row.total) }
  if (metric === "blood_pressure")
    return { systolic: round(row.systolic, 1), diastolic: round(row.diastolic, 1) }
  return { avg: round(row.mean), min: round(row.low), max: round(row.high) }
}

const AGGREGATES = `count(*) AS n, sum(qty) AS total, avg(coalesce(avg, qty)) AS mean,
  min(coalesce(min, qty)) AS low, max(coalesce(max, qty)) AS high,
  avg(extra ->> '$.systolic') AS systolic, avg(extra ->> '$.diastolic') AS diastolic`

const ROUTE_ORDER = [
  "timestamp",
  "latitude",
  "longitude",
  "lat",
  "lon",
  "altitude",
  "speed",
  "course"
]

/** Route points as columns + rows, every field HAE sent, downsampled to `max` points. */
export function compactRoute(points: Record<string, unknown>[], max: number) {
  const keys = new Set<string>()
  for (const point of points) for (const key of Object.keys(point)) keys.add(key)
  const columns = [
    ...ROUTE_ORDER.filter((key) => keys.has(key)),
    ...[...keys].filter((key) => !ROUTE_ORDER.includes(key)).sort()
  ]
  const lat = points.map((p) => Number(p.latitude ?? p.lat)).filter(Number.isFinite)
  const lon = points.map((p) => Number(p.longitude ?? p.lon)).filter(Number.isFinite)
  const picked = downsample(points, max)
  return {
    points_total: points.length,
    points_returned: picked.length,
    bounds: lat.length
      ? {
          min_lat: Math.min(...lat),
          max_lat: Math.max(...lat),
          min_lon: Math.min(...lon),
          max_lon: Math.max(...lon)
        }
      : null,
    columns,
    rows: picked.map((point) => columns.map((key) => point[key] ?? null))
  }
}

const SCHEMA = `Tables (times are Unix seconds UTC; tz = UTC offset in minutes HAE reported):
metric_samples(metric, ts, tz, unit, qty, min, avg, max, extra JSON, source, updated_at) PK (metric, ts): one row per minute bucket per metric; heart_rate uses min/avg/max; blood_pressure keeps systolic/diastolic in extra
sleep_segments(start, end, tz, stage, source, hours, updated_at)
workouts(id, name, start, end, tz, duration_s, location, source, active_kcal, total_kcal, distance_km, elevation_up_m, elevation_down_m, min_hr, avg_hr, max_hr, route_points, route_key, details JSON, updated_at)
workout_series(workout_id, series, ts, unit, qty, min, avg, max, source)
events(kind, key, start, end, tz, name, value, data JSON, blob_key, updated_at); kind: symptom, state_of_mind, medication, ecg, heart_rate_notification, cycle_tracking
coverage(type, unit, first_ts, last_ts, updated_at)
ingests(id, received_at, automation_id, automation_name, period, aggregation, session_id, bytes, r2_key, status, counts JSON, error, processed_at)
Units are normalized: kg, km, m, cm, kcal, degC, mL, km/hr.`

/** Apple Health data that Health Auto Export sends to /health/ingest, stored in D1 and R2. */
export function registerHealth(server: McpServer, env: HealthEnv) {
  if (!env.HEALTH_DB) return
  const db = env.HEALTH_DB
  const zoneOf = (zone?: string) => zone || env.HEALTH_TIME_ZONE || "America/Los_Angeles"

  server.registerTool(
    "health_status",
    {
      title: "Apple Health sync status",
      description:
        "How fresh the Apple Health data is: the latest upload from each Health Auto Export " +
        "automation, recent uploads with errors, and the first and last time stored for every " +
        "metric and data type. Check it before trusting today's numbers: iOS only runs the " +
        "exports while the phone is unlocked, so the last hours can be missing.",
      inputSchema: z.object({ timeZone }),
      annotations: readOnly
    },
    call(async ({ timeZone: tz }) => {
      const zone = zoneOf(tz)
      const now = Math.floor(Date.now() / 1000)
      const time = (ts: unknown) => (typeof ts === "number" ? isoAt(zone, ts) : null)
      const [automations, recent, coverage] = await Promise.all([
        all(
          db,
          `SELECT automation_name, max(received_at) AS last_received,
             max(CASE WHEN status = 'done' THEN received_at END) AS last_stored,
             sum(status = 'failed' AND received_at > ?) AS failed_24h, sum(status = 'queued') AS queued
           FROM ingests GROUP BY automation_name ORDER BY last_received DESC`,
          now - 86_400
        ),
        all(
          db,
          "SELECT received_at, automation_name, period, bytes, status, counts, error FROM ingests ORDER BY received_at DESC LIMIT 15"
        ),
        all(db, "SELECT type, unit, first_ts, last_ts FROM coverage ORDER BY type")
      ])
      return {
        timeZone: zone,
        automations: automations.map((a) => ({
          ...a,
          last_received: time(a.last_received),
          last_stored: time(a.last_stored)
        })),
        recent: recent.map((r) => ({
          ...r,
          received_at: time(r.received_at),
          counts: parseJson(r.counts)
        })),
        coverage: coverage.map((c) => ({
          ...c,
          first_ts: undefined,
          last_ts: undefined,
          first: time(c.first_ts),
          last: time(c.last_ts)
        }))
      }
    })
  )

  server.registerTool(
    "health_metric",
    {
      title: "Apple Health metric over time",
      description:
        "One Apple Health metric (snake_case, e.g. step_count, active_energy, " +
        "basal_energy_burned, heart_rate, resting_heart_rate, heart_rate_variability, " +
        "weight_body_mass, walking_running_distance, vo2_max; health_status lists them all) " +
        "grouped into local minute/hour/day/week/month buckets. agg 'auto' sums cumulative " +
        "metrics (steps, energy, distance, nutrition) and gives avg/min/max for the rest. " +
        "Data are HAE's per-minute summaries, which merge iPhone and Watch the way the Health " +
        "app does, so steps aren't double counted. Weeks start Monday. Units: health_status.",
      inputSchema: z.object({
        metric: z.string().min(1),
        ...range,
        bucket: z.enum(["minute", "hour", "day", "week", "month"]).default("day"),
        agg: z.enum(["auto", "sum", "avg", "min", "max", "count", "last"]).default("auto"),
        timeZone
      }),
      annotations: readOnly
    },
    call(async ({ metric, from, to, bucket, agg, timeZone: tz }) => {
      checkRange(from, to)
      const zone = zoneOf(tz)
      const { start, end, segs } = dayRange(zone, from, to)
      const key = bucketSql(bucket, localSql("ts", segs))
      const select =
        agg === "last"
          ? `SELECT ${key} AS bucket, qty AS value, max(ts) AS at FROM metric_samples`
          : `SELECT ${key} AS bucket, ${AGGREGATES} FROM metric_samples`
      const rows = await all(
        db,
        `${select} WHERE metric = ? AND ts >= ? AND ts < ? GROUP BY bucket ORDER BY bucket LIMIT 1001`,
        metric,
        start,
        end
      )
      if (rows.length > 1000) {
        throw new Error("Over 1000 buckets; use a coarser bucket or a shorter range.")
      }
      const unit = await db
        .prepare("SELECT unit FROM coverage WHERE type = ?")
        .bind(`metric:${metric}`)
        .first<string>("unit")
      const shaped = rows.map((row) => {
        switch (agg) {
          case "auto":
            return { bucket: row.bucket, ...autoValue(metric, row), samples: row.n }
          case "last":
            return { bucket: row.bucket, value: round(row.value), at: isoAt(zone, Number(row.at)) }
          case "count":
            return { bucket: row.bucket, value: row.n }
          default:
            return {
              bucket: row.bucket,
              value: round({ sum: row.total, avg: row.mean, min: row.low, max: row.high }[agg])
            }
        }
      })
      return { metric, unit, timeZone: zone, bucket, agg, rows: shaped }
    })
  )

  server.registerTool(
    "health_samples",
    {
      title: "Apple Health raw samples",
      description:
        "Stored samples of one metric, oldest first: one per minute bucket with qty (or " +
        "min/avg/max for heart rate), any extra fields HAE sent, and the source. Page with " +
        "`after` set to the previous response's `next`.",
      inputSchema: z.object({
        metric: z.string().min(1),
        ...range,
        limit: z.number().int().min(1).max(5000).default(1000),
        after: z.number().int().optional().describe("Cursor: `next` from the previous page"),
        timeZone
      }),
      annotations: readOnly
    },
    call(async ({ metric, from, to, limit, after, timeZone: tz }) => {
      checkRange(from, to)
      const zone = zoneOf(tz)
      const { start, end, segs } = dayRange(zone, from, to)
      const rows = await all(
        db,
        "SELECT ts, unit, qty, min, avg, max, extra, source FROM metric_samples WHERE metric = ? AND ts >= ? AND ts < ? ORDER BY ts LIMIT ?",
        metric,
        Math.max(start, (after ?? -Infinity) + 1),
        end,
        limit
      )
      return {
        metric,
        timeZone: zone,
        samples: rows.map(({ ts, extra, ...row }) => ({
          time: localParts(segs, Number(ts)).iso,
          ...row,
          extra: parseJson(extra)
        })),
        next: rows.length === limit ? rows[rows.length - 1].ts : null
      }
    })
  )

  server.registerTool(
    "health_day",
    {
      title: "Apple Health daily summary",
      description:
        "Per local day: every metric with data under its default aggregation (sums for " +
        "steps, energy, distance, exercise minutes, nutrition; avg/min/max for heart rate, " +
        "HRV, weight...), the morning weight, the night's sleep and the workouts. Up to 31 days.",
      inputSchema: z.object({ ...range, timeZone }),
      annotations: readOnly
    },
    call(async ({ from, to, timeZone: tz }) => {
      checkRange(from, to, 31)
      const zone = zoneOf(tz)
      const { start, end, segs } = dayRange(zone, from, to)
      const day = `date(${localSql("ts", segs)}, 'unixepoch')`
      const [rows, units, weights, workouts, nights] = await Promise.all([
        all(
          db,
          `SELECT metric, ${day} AS day, ${AGGREGATES} FROM metric_samples
           WHERE metric IN (SELECT substr(type, 8) FROM coverage WHERE type LIKE 'metric:%')
             AND metric != 'sleep_analysis' AND ts >= ? AND ts < ? GROUP BY metric, day`,
          start,
          end
        ),
        all(db, "SELECT substr(type, 8) AS metric, unit FROM coverage WHERE type LIKE 'metric:%'"),
        weightDays(zone, from, to),
        all(
          db,
          "SELECT id, name, start, duration_s, active_kcal, distance_km, avg_hr FROM workouts WHERE start >= ? AND start < ? ORDER BY start",
          start,
          end
        ),
        sleepNights(db, zone, from, to, false)
      ])
      const days = new Map<string, Row>()
      const entry = (date: string) => {
        let found = days.get(date)
        if (!found) days.set(date, (found = { date, metrics: {} as Row }))
        return found
      }
      for (const row of rows) {
        ;(entry(String(row.day)).metrics as Row)[String(row.metric)] = (() => {
          const value = autoValue(String(row.metric), row)
          return "sum" in value ? value.sum : value
        })()
      }
      for (const w of weights) if (w.morning) entry(w.date).morning_weight_kg = w.morning.kg
      for (const night of nights) entry(String(night.date)).sleep = night
      for (const w of workouts) {
        const local = localParts(segs, Number(w.start))
        const list = (entry(local.date).workouts ??= []) as Row[]
        list.push({
          ...w,
          start: local.iso,
          duration_s: undefined,
          duration_min: round(Number(w.duration_s) / 60, 1)
        })
      }
      return {
        timeZone: zone,
        units: Object.fromEntries(units.map((u) => [u.metric, u.unit])),
        days: [...days.values()].sort((a, b) => (String(a.date) < String(b.date) ? -1 : 1))
      }
    })
  )

  async function weightDays(zone: string, from: string, to: string) {
    const { start, end, segs } = dayRange(zone, from, to)
    const rows = await all(
      db,
      "SELECT ts, qty FROM metric_samples WHERE metric = 'weight_body_mass' AND ts >= ? AND ts < ? AND qty IS NOT NULL ORDER BY ts",
      start,
      end
    )
    const byDay = new Map<string, Reading[]>()
    for (const row of rows) {
      const ts = Number(row.ts)
      const local = localParts(segs, ts)
      const list = byDay.get(local.date) ?? []
      byDay.set(local.date, list)
      list.push({ ts, time: local.time, kg: Number(row.qty) })
    }
    return [...byDay].map(([date, readings]) => {
      const morning = morningReading(readings)
      return {
        date,
        morning: morning && { time: morning.time, kg: morning.kg },
        readings: readings.map((r) => ({ time: r.time, kg: round(r.kg, 2) }))
      }
    })
  }

  server.registerTool(
    "health_weights",
    {
      title: "Weigh-ins (kg) with the morning reading",
      description:
        "Body weight readings in kg with local HH:MM time, per day, and each day's morning " +
        "reading as macro logs it in weigh-ins.csv: of the readings before 12:00, a reading " +
        "within 5 minutes of the previous one is a re-weigh and replaces it, and the first " +
        "remaining one is the morning weight (kg to two decimals). Days without any reading " +
        "are left out; `morning` is absent when every reading was after noon.",
      inputSchema: z.object({ ...range, timeZone }),
      annotations: readOnly
    },
    call(async ({ from, to, timeZone: tz }) => {
      checkRange(from, to)
      const zone = zoneOf(tz)
      return { timeZone: zone, unit: "kg", days: await weightDays(zone, from, to) }
    })
  )

  server.registerTool(
    "health_daily_energy",
    {
      title: "Daily resting and active energy",
      description:
        "Per local day, the Apple Watch's resting (basal) and active energy in whole kcal, as " +
        "macro logs it in energy.csv. `complete` is false, with a reason, for today (not over " +
        "yet) and for partial days: resting under 1500 kcal or active under 100 kcal, which " +
        "means the watch wasn't worn or hasn't synced. Log only complete days.",
      inputSchema: z.object({ ...range, timeZone }),
      annotations: readOnly
    },
    call(async ({ from, to, timeZone: tz }) => {
      checkRange(from, to)
      const zone = zoneOf(tz)
      const { start, end, segs } = dayRange(zone, from, to)
      const rows = await all(
        db,
        `SELECT date(${localSql("ts", segs)}, 'unixepoch') AS day,
           sum(CASE WHEN metric = 'basal_energy_burned' THEN qty END) AS resting,
           sum(CASE WHEN metric = 'active_energy' THEN qty END) AS active
         FROM metric_samples WHERE metric IN ('basal_energy_burned', 'active_energy') AND ts >= ? AND ts < ?
         GROUP BY day ORDER BY day`,
        start,
        end
      )
      const now = today(zone)
      return {
        timeZone: zone,
        unit: "kcal",
        days: rows.map((row) =>
          energyDay(String(row.day), Number(row.resting ?? 0), Number(row.active ?? 0), now)
        )
      }
    })
  )

  server.registerTool(
    "health_sleep",
    {
      title: "Apple Health sleep",
      description:
        "Nights in a range, each named for the morning it ends (a night runs 18:00 to 18:00): " +
        "hours asleep and per stage (core, deep, REM, unspecified, awake, in bed), sleep and " +
        "bed start/end. When several apps or devices recorded the night, the one with the most " +
        "sleep is used and the others are listed in other_sources. include_segments adds the " +
        "stage timeline.",
      inputSchema: z.object({ ...range, include_segments: z.boolean().default(false), timeZone }),
      annotations: readOnly
    },
    call(async ({ from, to, include_segments, timeZone: tz }) => {
      checkRange(from, to)
      const zone = zoneOf(tz)
      return { timeZone: zone, nights: await sleepNights(db, zone, from, to, include_segments) }
    })
  )

  server.registerTool(
    "health_workouts",
    {
      title: "Apple Health workouts",
      description:
        "Workouts from Apple Health (Apple Watch, Strava, Hevy and others writing to Health), " +
        "newest first, with duration, distance (km), energy (kcal), heart rate and whether a " +
        "GPS route exists. health_workout gives one workout's full detail.",
      inputSchema: z.object({
        ...range,
        type: z
          .string()
          .optional()
          .describe("Filter by name, e.g. Running, Traditional Strength Training"),
        limit: z.number().int().min(1).max(500).default(100),
        timeZone
      }),
      annotations: readOnly
    },
    call(async ({ from, to, type, limit, timeZone: tz }) => {
      checkRange(from, to)
      const zone = zoneOf(tz)
      const { start, end, segs } = dayRange(zone, from, to)
      const rows = await all(
        db,
        `SELECT id, name, start, end, duration_s, location, source, active_kcal, total_kcal, distance_km,
           elevation_up_m, avg_hr, max_hr, route_points FROM workouts
         WHERE start >= ?1 AND start < ?2 AND (?3 IS NULL OR name LIKE '%' || ?3 || '%')
         ORDER BY start DESC LIMIT ?4`,
        start,
        end,
        type ?? null,
        limit
      )
      return {
        timeZone: zone,
        workouts: rows.map((w) => ({
          ...w,
          start: localParts(segs, Number(w.start)).iso,
          end: localParts(segs, Number(w.end)).iso,
          duration_s: undefined,
          duration_min: round(Number(w.duration_s) / 60, 1),
          route_points: undefined,
          has_route: Number(w.route_points ?? 0) > 0
        }))
      }
    })
  )

  server.registerTool(
    "health_workout",
    {
      title: "Apple Health workout detail",
      description:
        "One workout by id: every field HAE sent (intensity, weather, splits, metadata...), " +
        "its time series (heart rate per minute with min/avg/max, heart rate recovery, steps, " +
        "energy, distance, power...) and optionally its GPS route with every recorded field " +
        "(timestamp, latitude, longitude, altitude, speed, course, accuracies). Series and " +
        "route are evenly downsampled by default; pass 0 for full resolution.",
      inputSchema: z.object({
        id: z.string().min(1),
        include_series: z.boolean().default(true),
        series_max_points: maxPoints(600, "points per series"),
        include_route: z.boolean().default(false),
        route_max_points: maxPoints(500, "route points"),
        timeZone
      }),
      annotations: readOnly
    },
    call(
      async ({
        id,
        include_series,
        series_max_points,
        include_route,
        route_max_points,
        timeZone: tz
      }) => {
        const zone = zoneOf(tz)
        const workout = await db
          .prepare("SELECT * FROM workouts WHERE id = ?")
          .bind(id)
          .first<Row>()
        if (!workout) throw new Error(`No workout ${id}; find ids with health_workouts.`)
        const segs: Segments = segments(
          zone,
          Number(workout.start) - 86_400,
          Number(workout.end) + 86_400
        )
        const time = (ts: unknown) => localParts(segs, Number(ts)).iso
        const { details, route_key, updated_at: _updated, ...summary } = workout
        const out: Row = {
          ...summary,
          start: time(workout.start),
          end: time(workout.end),
          details: parseJson(details),
          timeZone: zone
        }
        if (include_series) {
          const rows = await all(
            db,
            "SELECT series, ts, unit, qty, min, avg, max, source FROM workout_series WHERE workout_id = ? ORDER BY series, ts",
            id
          )
          const grouped = new Map<string, Row[]>()
          for (const row of rows) {
            const list = grouped.get(String(row.series)) ?? []
            grouped.set(String(row.series), list)
            list.push(row)
          }
          out.series = Object.fromEntries(
            [...grouped].map(([name, list]) => {
              const ranged = list.some((r) => r.avg !== null)
              const columns = ranged ? ["time", "min", "avg", "max"] : ["time", "qty"]
              return [
                name,
                {
                  unit: list[0].unit,
                  points_total: list.length,
                  columns,
                  rows: downsample(list, series_max_points).map((r) =>
                    ranged ? [time(r.ts), r.min, r.avg, r.max] : [time(r.ts), r.qty]
                  )
                }
              ]
            })
          )
        }
        if (include_route && typeof route_key === "string" && env.HEALTH_BUCKET) {
          const points = await readJsonBlob<Record<string, unknown>[]>(env.HEALTH_BUCKET, route_key)
          out.route = points ? compactRoute(points, route_max_points) : null
        }
        return out
      }
    )
  )

  server.registerTool(
    "health_events",
    {
      title: "Apple Health events",
      description:
        "Symptoms, State of Mind (moods and emotions), medication doses, ECG recordings, " +
        "heart rate notifications (high, low, irregular rhythm) and cycle tracking, oldest " +
        "first, each with every field HAE sent. include_voltages adds ECG voltage samples " +
        "(512 Hz, microvolts), downsampled unless voltage_max_points is 0.",
      inputSchema: z.object({
        kind: z
          .string()
          .optional()
          .describe(
            "symptom, state_of_mind, medication, ecg, heart_rate_notification or cycle_tracking"
          ),
        ...range,
        limit: z.number().int().min(1).max(1000).default(200),
        include_voltages: z.boolean().default(false),
        voltage_max_points: maxPoints(1000, "ECG voltage samples per recording"),
        timeZone
      }),
      annotations: readOnly
    },
    call(async ({ kind, from, to, limit, include_voltages, voltage_max_points, timeZone: tz }) => {
      checkRange(from, to)
      const zone = zoneOf(tz)
      const { start, end, segs } = dayRange(zone, from, to)
      const rows = await all(
        db,
        `SELECT kind, key, start, end, name, value, data, blob_key FROM events
         WHERE start >= ?1 AND start < ?2 AND (?3 IS NULL OR kind = ?3) ORDER BY start LIMIT ?4`,
        start,
        end,
        kind ?? null,
        limit
      )
      const events = await Promise.all(
        rows.map(async ({ blob_key, data, ...row }) => {
          const event: Row = {
            ...row,
            start: localParts(segs, Number(row.start)).iso,
            end: row.end === null ? null : localParts(segs, Number(row.end)).iso,
            data: parseJson(data)
          }
          if (include_voltages && typeof blob_key === "string" && env.HEALTH_BUCKET) {
            const voltages = (await readJsonBlob<unknown[]>(env.HEALTH_BUCKET, blob_key)) ?? []
            event.voltages_total = voltages.length
            event.voltages = downsample(voltages, voltage_max_points)
          }
          return event
        })
      )
      return { timeZone: zone, events }
    })
  )

  server.registerTool(
    "health_sql",
    {
      title: "Query Apple Health data with SQL",
      description:
        "Read-only SQLite SELECT over the health database, for questions the other tools " +
        "don't answer (correlations, custom groupings). One SELECT (or WITH … SELECT), no " +
        "semicolons; up to 2000 rows. Filter metric_samples by metric and a ts range so it " +
        "uses the primary key. Local time: datetime(ts + tz * 60, 'unixepoch').\n" +
        SCHEMA,
      inputSchema: z.object({
        sql: z.string().min(1),
        params: z
          .array(z.union([z.string(), z.number(), z.null()]))
          .default([])
          .describe("Values for ?1, ?2... placeholders")
      }),
      annotations: readOnly
    },
    call(async ({ sql, params }) => {
      const statement = sql.trim().replace(/;\s*$/, "")
      if (statement.includes(";")) throw new Error("One statement only, without semicolons.")
      if (!/^(select|with)\b/i.test(statement)) throw new Error("Only SELECT queries are allowed.")
      // As a subquery, only a SELECT parses: writes and PRAGMAs are syntax errors.
      const rows = await all(db, `SELECT * FROM (${statement}) LIMIT 2001`, ...params)
      return { rows: rows.slice(0, 2000), truncated: rows.length > 2000 }
    })
  )
}
