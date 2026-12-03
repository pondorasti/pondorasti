import type { HealthEvent, MetricRow, Parsed, SeriesRow, SleepSegment, Workout } from "./parse"

export type StoreEnv = Pick<Env, "HEALTH_DB" | "HEALTH_BUCKET">

export type StoreCounts = {
  metrics: number
  sleep: number
  workouts: number
  series: number
  events: number
  routes: number
  /** D1 rows actually written: resent rows that didn't change aren't rewritten. */
  written: number
}

/** R2 keys for the data kept outside D1. */
export const routeKey = (workoutId: string) => `routes/${encodeURIComponent(workoutId)}.json.gz`
export const ecgKey = (key: string) => `ecg/${key}.json.gz`

export async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))
  return new Response(stream).arrayBuffer()
}

export async function gunzip(body: ReadableStream): Promise<string> {
  return new Response(body.pipeThrough(new DecompressionStream("gzip"))).text()
}

export async function readJsonBlob<T>(bucket: R2Bucket, key: string): Promise<T | null> {
  const object = await bucket.get(key)
  return object ? (JSON.parse(await gunzip(object.body)) as T) : null
}

/**
 * Rows go to D1 as one JSON parameter per statement and are unpacked with json_each, so
 * a statement carries thousands of rows within D1's 100-parameter limit. Chunks stay
 * well under the 2 MB value limit.
 */
const CHUNK_BYTES = 800_000

function chunks(rows: unknown[][]): string[] {
  const out: string[] = []
  let current: string[] = []
  let size = 0
  for (const row of rows) {
    const json = JSON.stringify(row)
    if (size + json.length > CHUNK_BYTES && current.length) {
      out.push(`[${current.join(",")}]`)
      current = []
      size = 0
    }
    current.push(json)
    size += json.length + 1
  }
  if (current.length) out.push(`[${current.join(",")}]`)
  return out
}

const columns = (names: readonly string[]) =>
  names.map((name, index) => `j.value ->> ${index} AS ${name}`).join(", ")

/**
 * INSERT … ON CONFLICT DO UPDATE that only writes when a value changed: HAE resends the
 * same days every run, and D1 bills rows written.
 */
function upsert(table: string, names: readonly string[], key: readonly string[], now: number) {
  const values = names.filter((name) => !key.includes(name))
  return `INSERT INTO ${table} (${names.join(", ")}, updated_at)
SELECT ${columns(names)}, ${now} FROM json_each(?1) AS j WHERE true
ON CONFLICT (${key.join(", ")}) DO UPDATE SET ${values.map((n) => `${n} = excluded.${n}`).join(", ")}, updated_at = excluded.updated_at
WHERE ${values.map((n) => `${n} IS NOT excluded.${n}`).join(" OR ")}`
}

const METRIC_COLUMNS = [
  "metric",
  "ts",
  "tz",
  "unit",
  "qty",
  "min",
  "avg",
  "max",
  "extra",
  "source"
] as const
const SLEEP_COLUMNS = ["start", "end", "tz", "stage", "source", "hours"] as const
const WORKOUT_COLUMNS = [
  "id",
  "name",
  "start",
  "end",
  "tz",
  "duration_s",
  "location",
  "source",
  "active_kcal",
  "total_kcal",
  "distance_km",
  "elevation_up_m",
  "elevation_down_m",
  "min_hr",
  "avg_hr",
  "max_hr",
  "route_points",
  "route_key",
  "details"
] as const
const SERIES_COLUMNS = [
  "workout_id",
  "series",
  "ts",
  "unit",
  "qty",
  "min",
  "avg",
  "max",
  "source"
] as const
const EVENT_COLUMNS = [
  "kind",
  "key",
  "start",
  "end",
  "tz",
  "name",
  "value",
  "data",
  "blob_key"
] as const

/** workout_series has no updated_at; same upsert without it. */
const seriesUpsert = `INSERT INTO workout_series (${SERIES_COLUMNS.join(", ")})
SELECT ${columns(SERIES_COLUMNS)} FROM json_each(?1) AS j WHERE true
ON CONFLICT (workout_id, series, ts) DO UPDATE SET unit = excluded.unit, qty = excluded.qty, min = excluded.min, avg = excluded.avg, max = excluded.max, source = excluded.source
WHERE unit IS NOT excluded.unit OR qty IS NOT excluded.qty OR min IS NOT excluded.min OR avg IS NOT excluded.avg OR max IS NOT excluded.max OR source IS NOT excluded.source`

const coverageUpsert = (
  now: number
) => `INSERT INTO coverage (type, unit, first_ts, last_ts, updated_at)
SELECT j.value ->> 0, j.value ->> 1, j.value ->> 2, j.value ->> 3, ${now} FROM json_each(?1) AS j WHERE true
ON CONFLICT (type) DO UPDATE SET unit = coalesce(excluded.unit, unit), first_ts = min(first_ts, excluded.first_ts), last_ts = max(last_ts, excluded.last_ts), updated_at = excluded.updated_at
WHERE first_ts > excluded.first_ts OR last_ts < excluded.last_ts OR unit IS NOT coalesce(excluded.unit, unit)`

type Coverage = Map<string, { unit: string | null; first: number; last: number }>

function cover(coverage: Coverage, type: string, ts: number, unit: string | null = null) {
  const seen = coverage.get(type)
  if (!seen) coverage.set(type, { unit, first: ts, last: ts })
  else {
    seen.first = Math.min(seen.first, ts)
    seen.last = Math.max(seen.last, ts)
    seen.unit ??= unit
  }
}

const metricRow = (r: MetricRow) => [
  r.metric,
  r.ts,
  r.tz,
  r.unit,
  r.qty,
  r.min,
  r.avg,
  r.max,
  r.extra,
  r.source
]
const sleepRow = (r: SleepSegment) => [r.start, r.end, r.tz, r.stage, r.source, r.hours]
const seriesRow = (id: string, r: SeriesRow) => [
  id,
  r.series,
  r.ts,
  r.unit,
  r.qty,
  r.min,
  r.avg,
  r.max,
  r.source
]
const workoutRow = (w: Workout) => [
  w.id,
  w.name,
  w.start,
  w.end,
  w.tz,
  w.duration_s,
  w.location,
  w.source,
  w.active_kcal,
  w.total_kcal,
  w.distance_km,
  w.elevation_up_m,
  w.elevation_down_m,
  w.min_hr,
  w.avg_hr,
  w.max_hr,
  w.route?.length ?? null,
  w.route ? routeKey(w.id) : null,
  JSON.stringify(w.details)
]
const eventRow = (e: HealthEvent) => [
  e.kind,
  e.key,
  e.start,
  e.end,
  e.tz,
  e.name,
  e.value,
  JSON.stringify(e.data),
  e.blob ? ecgKey(e.key) : null
]

/** D1 reports rows_written; SQLite-backed test doubles report changes. */
function rowsWritten(result: D1Result) {
  const meta = result.meta as { rows_written?: number; changes?: number }
  return meta.rows_written ?? meta.changes ?? 0
}

/** Writes everything parsed from one payload. Safe to repeat: every write is an upsert. */
export async function storeParsed(
  env: StoreEnv,
  parsed: Parsed,
  now = Math.floor(Date.now() / 1000)
) {
  const db = env.HEALTH_DB
  const statements: D1PreparedStatement[] = []
  const coverage: Coverage = new Map()
  const add = (sql: string, rows: unknown[][]) => {
    for (const chunk of chunks(rows)) statements.push(db.prepare(sql).bind(chunk))
  }

  add(
    upsert("metric_samples", METRIC_COLUMNS, ["metric", "ts"], now),
    parsed.metrics.map(metricRow)
  )
  for (const row of parsed.metrics) cover(coverage, `metric:${row.metric}`, row.ts, row.unit)

  add(
    upsert("sleep_segments", SLEEP_COLUMNS, ["start", "stage", "source"], now),
    parsed.sleep.map(sleepRow)
  )
  for (const row of parsed.sleep) cover(coverage, "sleep_segments", row.end, "hr")

  // Large payloads stay out of D1 rows: GPS routes and ECG voltages go to R2.
  const blobs: Promise<unknown>[] = []
  for (const w of parsed.workouts) {
    if (w.route)
      blobs.push(env.HEALTH_BUCKET.put(routeKey(w.id), await gzip(JSON.stringify(w.route))))
    cover(coverage, "workouts", w.start)
  }
  for (const e of parsed.events) {
    if (e.blob) blobs.push(env.HEALTH_BUCKET.put(ecgKey(e.key), await gzip(JSON.stringify(e.blob))))
    cover(coverage, `event:${e.kind}`, e.start)
  }
  await Promise.all(blobs)

  add(upsert("workouts", WORKOUT_COLUMNS, ["id"], now), parsed.workouts.map(workoutRow))
  add(
    seriesUpsert,
    parsed.workouts.flatMap((w) => w.series.map((row) => seriesRow(w.id, row)))
  )
  add(upsert("events", EVENT_COLUMNS, ["kind", "key"], now), parsed.events.map(eventRow))
  add(
    coverageUpsert(now),
    [...coverage].map(([type, { unit, first, last }]) => [type, unit, first, last])
  )

  let written = 0
  // Each batch is one D1 transaction; a few large statements per batch keeps each short.
  for (let i = 0; i < statements.length; i += 8) {
    for (const result of await db.batch(statements.slice(i, i + 8))) written += rowsWritten(result)
  }
  return {
    metrics: parsed.metrics.length,
    sleep: parsed.sleep.length,
    workouts: parsed.workouts.length,
    series: parsed.workouts.reduce((n, w) => n + w.series.length, 0),
    events: parsed.events.length,
    routes: parsed.workouts.filter((w) => w.route).length,
    written
  } satisfies StoreCounts
}
