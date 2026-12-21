import { CATS, M, REC, REPORTS, SOURCES, type CategoryId, type Row } from "./data"
export { CATS }

export const categories = Object.keys(CATS) as CategoryId[]

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC"
})
const shortDateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC"
})
export function formatDate(date: string, includeYear = true) {
  return (includeYear ? dateFormat : shortDateFormat).format(new Date(date))
}

function reportKey(source: string, date: string) {
  return `${source}|${date}`
}

function toReading(row: Row, floor: boolean) {
  const [raw, date, source] = row
  const base = {
    date,
    source,
    lab: SOURCES[source].label,
    reportKey: reportKey(source, date),
    text: String(raw)
  }
  if (row.length === 3) return { ...base, status: "Qualitative", measure: null } as const

  const [value, , , low, high, unit] = row
  const limit = typeof value === "string" ? value[0] : null
  const n = typeof value === "number" ? value : Number(value.slice(1))
  // Only flag a bounded result when the entire possible interval is out of range.
  const below = limit === "<" ? n <= low : !limit && n < low
  const above = !floor && (limit === ">" ? n >= high : !limit && n > high)
  const range = floor ? "≥ " + low : low + "–" + high
  return {
    ...base,
    status: below ? "Below Range" : above ? "Above Range" : "In Range",
    measure: { n, unit, low, high, range, limit, floor }
  } as const
}

export type Reading = ReturnType<typeof toReading>
export type Sample = Extract<Reading, { measure: object }>

function canonicalUnit(unit: string) {
  return unit.replace(/^IU\//, "U/").replace(/^(mc|µ|μ)g\//, "ug/")
}

// Histories are newest first, while both charts run from oldest to newest.
export function samplesInUnit(history: Reading[], unit: string) {
  const target = canonicalUnit(unit)
  return history
    .filter((r): r is Sample => !!r.measure && canonicalUnit(r.measure.unit) === target)
    .reverse()
}

export const markers = Object.entries(REC)
  .map(([id, rows]) => {
    const { n: name, cat, fd } = M[id]
    const history = rows
      .map((row) => toReading(row, fd === "good-floor"))
      .sort((a, b) => b.date.localeCompare(a.date))
    const latest = history[0]
    const series = samplesInUnit(history, latest.measure?.unit ?? "")
    return { id, name, cat, history, latest, series }
  })
  .sort((a, b) => a.name.localeCompare(b.name, "en"))

export type Marker = (typeof markers)[number]
export const markerById = new Map(markers.map((marker) => [marker.id, marker]))

export type Result = { marker: Marker; reading: Reading }

export function groupByCategory(rows: Result[]) {
  const groups = Map.groupBy(rows, ({ marker }) => marker.cat)
  return categories.flatMap((cat) => {
    const group = groups.get(cat)
    return group ? [{ cat, group }] : []
  })
}

export const latestByCategory = groupByCategory(
  markers.map((marker) => ({ marker, reading: marker.latest }))
)

// Index collections once, retaining the alphabetical marker order within each report.
const resultsByReport = Map.groupBy(
  markers.flatMap((marker) => marker.history.map((reading) => ({ marker, reading }))),
  ({ reading }) => reading.reportKey
)
export const reports = REPORTS.map(({ key, source, date, lab, title, documents }) => ({
  key,
  source,
  date,
  lab,
  title,
  documents,
  results: resultsByReport.get(key) ?? []
}))
export type Report = (typeof reports)[number]
const reportsByKey = new Map(reports.map((report) => [report.key, report]))
export function findReport(source: string, date: string) {
  return reportsByKey.get(reportKey(source, date))
}

// REPORTS is ordered by descending collection date.
export const latestReport = reports.find((report) => report.results.length > 0)!

export function outside(reading: Reading) {
  return reading.status === "Above Range" || reading.status === "Below Range"
}

const newestFirst = (a: Marker, b: Marker) => b.latest.date.localeCompare(a.latest.date)
export const flagged = markers.filter((marker) => outside(marker.latest)).sort(newestFirst)

export function recentlyBackInRange(today = new Date()) {
  // Collection dates are calendar days. Use the user's local day for the window.
  const cutoff = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()))
  const end = cutoff.toISOString().slice(0, 10)
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1)
  const start = cutoff.toISOString().slice(0, 10)
  return markers
    .filter(
      ({ latest, history }) =>
        latest.date >= start &&
        latest.date <= end &&
        latest.status === "In Range" &&
        history[1] &&
        outside(history[1])
    )
    .sort(newestFirst)
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")
export function searchMarkers(query: string) {
  const term = normalize(query)
  return markers.filter(({ name, id, cat }) =>
    [name, id, CATS[cat].name].some((field) => normalize(field).includes(term))
  )
}

export function hasChart(marker: Marker, sampleKey?: string) {
  return (
    marker.series.length > 1 &&
    (!sampleKey || marker.series.some((row) => row.reportKey === sampleKey))
  )
}
