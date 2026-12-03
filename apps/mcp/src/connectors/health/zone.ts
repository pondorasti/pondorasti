/**
 * Local time in an IANA time zone, for grouping UTC timestamps into local days in SQL.
 * D1 has no time zone database, so the zone's UTC offsets over the queried range
 * (its DST transitions) are inlined into the query as a CASE expression.
 */

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timeZone: string) {
  let format = formatters.get(timeZone)
  if (!format) {
    try {
      format = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    } catch {
      throw new Error(`Unknown time zone "${timeZone}". Use an IANA name like America/Los_Angeles.`)
    }
    formatters.set(timeZone, format)
  }
  return format
}

/** UTC offset in seconds at a Unix time, e.g. -28800 for PST. */
export function offsetAt(timeZone: string, ts: number): number {
  const name =
    formatter(timeZone)
      .formatToParts(new Date(ts * 1000))
      .find((part) => part.type === "timeZoneName")?.value ?? "GMT"
  const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(name)
  if (!match) return 0
  return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 3600 + Number(match[3]) * 60)
}

/** Offset segments covering [from, to): each applies from its `start` until the next one. */
export type Segments = { start: number; offset: number }[]

const WEEK = 7 * 86_400

export function segments(timeZone: string, from: number, to: number): Segments {
  const out: Segments = [{ start: -Infinity, offset: offsetAt(timeZone, from) }]
  for (let t = from; t < to; t += WEEK) {
    const next = Math.min(t + WEEK, to)
    if (offsetAt(timeZone, next) === out[out.length - 1].offset) continue
    // Binary search for the first second with the new offset.
    let lo = t
    let hi = next
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2)
      if (offsetAt(timeZone, mid) === out[out.length - 1].offset) lo = mid
      else hi = mid
    }
    out.push({ start: hi, offset: offsetAt(timeZone, hi) })
  }
  return out
}

/** SQL for a column's local time in seconds, valid for timestamps the segments cover. */
export function localSql(column: string, segs: Segments): string {
  if (segs.length === 1) return `(${column} + ${segs[0].offset})`
  const cases = segs
    .slice(1)
    .map((seg, index) => `WHEN ${column} < ${seg.start} THEN ${segs[index].offset}`)
    .join(" ")
  return `(${column} + CASE ${cases} ELSE ${segs[segs.length - 1].offset} END)`
}

export function offsetIn(segs: Segments, ts: number): number {
  let offset = segs[0].offset
  for (const seg of segs) if (ts >= seg.start) offset = seg.offset
  return offset
}

const pad = (n: number) => String(Math.abs(n)).padStart(2, "0")

/** Local date, time and ISO 8601 with offset for a Unix time. */
export function localParts(segs: Segments, ts: number) {
  const offset = offsetIn(segs, ts)
  const iso = new Date((ts + offset) * 1000).toISOString()
  const sign = offset < 0 ? "-" : "+"
  const hours = Math.floor(Math.abs(offset) / 3600)
  const minutes = Math.floor((Math.abs(offset) % 3600) / 60)
  return {
    date: iso.slice(0, 10),
    time: iso.slice(11, 16),
    iso: `${iso.slice(0, 19)}${sign}${pad(hours)}:${pad(minutes)}`
  }
}

/** Unix time of local midnight starting a YYYY-MM-DD date. */
export function startOfDay(timeZone: string, date: string): number {
  const [y, m, d] = date.split("-").map(Number)
  const utc = Date.UTC(y, m - 1, d) / 1000
  let ts = utc - offsetAt(timeZone, utc)
  ts = utc - offsetAt(timeZone, ts)
  return ts
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

export function today(timeZone: string, now = Date.now()): string {
  const ts = Math.floor(now / 1000)
  return new Date((ts + offsetAt(timeZone, ts)) * 1000).toISOString().slice(0, 10)
}

/** A local date range as Unix bounds [from, to), with the offsets needed to group by day. */
export function dayRange(timeZone: string, from: string, to: string) {
  const start = startOfDay(timeZone, from)
  const end = startOfDay(timeZone, addDays(to, 1))
  // Pad a day each side so lookbacks (sleep nights start the evening before) stay covered.
  return { start, end, segs: segments(timeZone, start - 86_400, end + 86_400) }
}
