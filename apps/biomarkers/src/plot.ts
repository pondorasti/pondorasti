import { samplesInUnit, type Marker, type Reading } from "./labs"

export type ChartOptions = { period: "1Y" | "3Y" | "All"; range: boolean }

type LabelAnchor = { x: number; y: number; width: number }

// Pixel offsets from each point's center. Prefer above, then below, then
// stagger a second row when neighboring collections are close together.
export function labelOffsets(points: LabelAnchor[], height: number) {
  const placed: LabelAnchor[] = []
  return points.map(({ x, y, width }) => {
    const crossesLine = (offset: number) => {
      const center = y + offset
      const radius = width / 2 + 2
      return points.some((end, i) => {
        const start = points[i - 1]
        if (!start || end.x < x - radius || start.x > x + radius) return false
        // Clip the segment to the width of the label before checking its height.
        const slope = (end.y - start.y) / (end.x - start.x || 1)
        const left = start.y + slope * Math.max(0, x - radius - start.x)
        const right = end.y - slope * Math.max(0, end.x - x - radius)
        return Math.min(left, right) < center + 8 && Math.max(left, right) > center - 8
      })
    }
    const fits = (offset: number) => {
      const center = y + offset
      if (center < -14 || center > height + 3) return false
      const hitsPoint = points.some(
        (p) => Math.abs(p.x - x) < width / 2 + 8 && Math.abs(p.y - center) < 16
      )
      const hitsLabel = placed.some(
        (p) => Math.abs(p.x - x) < (width + p.width) / 2 + 4 && Math.abs(p.y - center) < 18
      )
      return !hitsPoint && !hitsLabel
    }
    const options = [-20, 20, -40, 40, -60, 60].filter(fits)
    const offset = options.find((d) => !crossesLine(d)) ?? options[0] ?? -20
    placed.push({ x, y: y + offset, width })
    return offset
  })
}

export function sparklinePlot(marker: Marker, reading: Reading) {
  if (!reading.measure) return []
  // An old report can use different units from the latest report. Always end
  // at this exact reading, even if another lab collected a sample the same day.
  const { unit, low, high, floor } = reading.measure
  const earlier = marker.history.filter((row) => row.date < reading.date)
  const rows = [...samplesInUnit(earlier, unit).slice(-2), reading]
  if (rows.length < 2) return []

  const values = rows.map((row) => row.measure.n)
  const min = Math.min(...values)
  const max = Math.max(...values)
  // Keep small fluctuations from filling the entire 14px plot height.
  const span = Math.max(max - min, max * 0.06, floor ? 0 : (high - low) * 0.05) || 1
  const midpoint = (min + max) / 2
  return rows.map((row, i) => ({
    reading: row,
    x: 5 + (60 * i) / (rows.length - 1),
    y: 12 + ((midpoint - row.measure.n) / span) * 14
  }))
}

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
