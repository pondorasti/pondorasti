import { expect, test } from "vite-plus/test"
import { hasChart, markerById, markers } from "./labs"
import { historyPlot } from "./plot"

test("chart periods end at the latest measurement, even for older datasets", () => {
  const marker = markerById.get("ferritin")!
  for (const period of ["1Y", "3Y", "All"] as const) {
    const { rows } = historyPlot(marker, period)
    const cutoff = new Date(marker.latest.date)
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - (period === "1Y" ? 1 : 3))
    expect(rows).toEqual(
      marker.series.filter((row) => period === "All" || new Date(row.date) >= cutoff)
    )
  }
})

test("A/G ratio hover and shading switch together when a lab changes its range", () => {
  const { points, nearestIndex, band, y } = historyPlot(markerById.get("ag_ratio")!, "All")
  const index = points.findIndex(({ reading }) => reading.reportKey === "labcorp|2024-04-05")
  const earlier = points[index]
  const later = points[index + 1]
  expect(earlier.reading.status).toBe("Above Range")
  expect(later.reading.status).toBe("In Range")
  const midpoint = (earlier.x + later.x) / 2
  expect(nearestIndex(midpoint - 0.01)).toBe(index)
  expect(nearestIndex(midpoint + 0.01)).toBe(index + 1)
  expect(band).toContain(`,${y(earlier.reading.measure.high)} H${midpoint} `)
  expect(band).toContain(`M${midpoint},${y(later.reading.measure.high)} `)
})

test("all chart periods produce finite coordinates and selectable measurements", () => {
  for (const marker of markers.filter((marker) => hasChart(marker))) {
    for (const period of ["1Y", "3Y", "All"] as const) {
      const { points, nearestIndex, band, line } = historyPlot(marker, period)
      expect(band + line).not.toMatch(/NaN|Infinity/)
      points.forEach(({ x, y }, index) => {
        expect(nearestIndex(x)).toBe(index)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThanOrEqual(100)
      })
    }
  }
})
