import { expect, test } from "vite-plus/test"
import { hasChart, markerById, markers } from "./labs"
import { historyPlot, labelOffsets, sparklinePlot } from "./plot"

test("chart labels stay above isolated readings and stagger when the chart narrows", () => {
  const point = { x: 0, y: 70, width: 24 }
  expect(labelOffsets([point, { ...point, x: 80 }], 175)).toEqual([-20, -20])
  expect(labelOffsets([point, { ...point, x: 18 }], 175)).toEqual([-20, 20])
})

test("chart labels avoid steep lines and stay clear of the date axis", () => {
  expect(
    labelOffsets(
      [
        { x: 0, y: 100, width: 18 },
        { x: 20, y: 30, width: 18 }
      ],
      175
    )
  ).toEqual([20, -20])
  const low = { x: 0, y: 160, width: 22 }
  expect(labelOffsets([low, { ...low, x: 15 }], 175)).toEqual([-20, -40])
})

test("sparklines show the last three comparable samples through the selected report", () => {
  const marker = markerById.get("ferritin")!
  const latest = sparklinePlot(marker, marker.latest)
  expect(latest.map(({ reading }) => reading)).toEqual(marker.series.slice(-3))
  const earlier = marker.series[2]
  const points = sparklinePlot(marker, earlier)
  expect(points.map(({ reading }) => reading)).toEqual(marker.series.slice(0, 3))
  expect(points.map(({ x }) => x)).toEqual([5, 35, 65])
  expect(points[1].y).toBeLessThan(points[2].y)
})

test("sparklines preserve each lab's range and omit single or qualitative readings", () => {
  const marker = markerById.get("ag_ratio")!
  const [first, second] = marker.series
  expect(sparklinePlot(marker, first)).toEqual([])
  const points = sparklinePlot(marker, second)
  expect(points.map(({ reading }) => reading.status)).toEqual(["Above Range", "In Range"])
  expect(points.map(({ x }) => x)).toEqual([5, 65])
  const qualitative = markerById.get("ana")!
  expect(sparklinePlot(qualitative, qualitative.latest)).toEqual([])
})

test("sparklines handle flat limits and exclude incompatible units", () => {
  const marker = markerById.get("crp")!
  const points = sparklinePlot(marker, marker.latest)
  expect(points.map(({ reading }) => reading.text)).toEqual(["<1", "<1"])
  expect(points.map(({ y }) => y)).toEqual([12, 12])
  expect(sparklinePlot(marker, marker.series[0])).toEqual([])
})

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
