import type { Marker } from "./labs"

export type ChartOptions = { period: "1Y" | "3Y" | "All"; range: boolean }

function periodRows(marker: Marker, period: ChartOptions["period"]) {
  if (period === "All") return marker.series
  const cutoff = new Date(marker.latest.date)
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - (period === "1Y" ? 1 : 3))
  const firstDay = cutoff.toISOString().slice(0, 10)
  return marker.series.filter((reading) => reading.date >= firstDay)
}

// Round the padded bounds to readable tick intervals, including for a flat series.
function valueAxis(values: number[]) {
  const max = Math.max(...values)
  const min = Math.min(...values)
  const pad = (max - min || max * 0.2 || 1) * 0.18
  const stepSize = (max - min + 2 * pad) / 4
  const base = 10 ** Math.floor(Math.log10(stepSize))
  const step = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * base >= stepSize) ?? 10) * base
  const bottom = Math.max(0, Math.floor((min - pad) / step) * step)
  const top = Math.ceil((max + pad) / step) * step
  const ticks = Array.from(
    { length: Math.round((top - bottom) / step) + 1 },
    (_, i) => bottom + i * step
  )
  const y = (n: number) => (100 * (top - n)) / (top - bottom)
  return { ticks, y }
}

export function historyPlot(marker: Marker, period: ChartOptions["period"]) {
  const rows = periodRows(marker, period)
  const { ticks, y } = valueAxis(rows.map((reading) => reading.measure.n))
  const start = Date.parse(rows[0].date)
  const end = Date.parse(rows.at(-1)!.date)
  const points = rows.map((reading) => ({
    reading,
    x: end === start ? 50 : (100 * (Date.parse(reading.date) - start)) / (end - start),
    y: y(reading.measure.n)
  }))
  const line = points.map(({ x, y }) => `${x},${y}`).join(" ")
  const dateFormat = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    ...(end - start > 365 * 86_400_000 ? { year: "numeric" } : { day: "numeric" })
  })
  const intervals = 4
  const labels = Array.from({ length: intervals + 1 }, (_, i) =>
    dateFormat.format(start + ((end - start) * i) / intervals)
  )

  // Split the space between tests at the same midpoint used for pointer selection.
  // Each point is shaded against its own lab's limits, even when the lab changes.
  const boundaries = points.slice(1).map((point, i) => (point.x + points[i].x) / 2)
  const nearestIndex = (x: number) => {
    const index = boundaries.findIndex((boundary) => x <= boundary)
    return index < 0 ? points.length - 1 : index
  }
  const edge = (v: number) => Math.max(0, Math.min(100, y(v)))
  const band = points
    .map(({ reading }, i) => {
      const left = boundaries[i - 1] ?? 0
      const right = boundaries[i] ?? 100
      const high = reading.measure.floor ? 0 : edge(reading.measure.high)
      const low = edge(reading.measure.low)
      return `M${left},${high} H${right} V${low} H${left} Z`
    })
    .join(" ")
  return { rows, ticks, points, band, labels, y, line, nearestIndex }
}
