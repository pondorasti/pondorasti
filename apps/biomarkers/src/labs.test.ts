import { readdirSync } from "node:fs"
import { relative, join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vite-plus/test"
import { records, findRecord } from "./records"
import { REC } from "./data"
import {
  findReport,
  flagged,
  groupByCategory,
  hasChart,
  latestByCategory,
  markerById,
  markers,
  outside,
  recentlyBackInRange,
  reports,
  searchMarkers
} from "./labs"

test("each recorded result has one report and a unique detail URL", () => {
  const paths = new Set<string>()
  for (const report of reports) {
    expect(findReport(report.source, report.date)).toBe(report)
    const grouped = groupByCategory(report.results)
    expect(grouped.flatMap(({ group }) => group)).toHaveLength(report.results.length)
    for (const { marker, reading } of report.results) {
      expect(reading.reportKey).toBe(report.key)
      expect(marker.history).toContain(reading)
      paths.add(`${marker.id}/${reading.source}/${reading.date}`)
    }
  }
  expect(paths.size).toBe(Object.values(REC).flat().length)
})

test("each record has a unique route and every published file belongs to a record", () => {
  const files = new Set<string>()
  for (const record of records) {
    expect(findRecord(record.source, record.date)).toBe(record)
    const images = "series" in record ? record.series.flatMap(({ images }) => images) : []
    expect(record.documents.length + images.length).toBeGreaterThan(0)
    for (const { href } of record.documents) files.add(decodeURI(href))
    for (const image of images) files.add(image)
  }
  const root = fileURLToPath(new URL("../public/", import.meta.url))
  const published = ["pdfs", "images"].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map(
        (entry) => "/" + relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/")
      )
  )
  expect(files).toEqual(new Set(published))
  expect(findReport("labcorp", "2024-04-05")?.documents).toHaveLength(2)
})

test("summary uses one newest result per marker across all panels", () => {
  const results = latestByCategory.flatMap(({ group }) => group)
  expect(new Set(results.map(({ marker }) => marker.id)).size).toBe(markers.length)
  expect(results).toHaveLength(markers.length)
  for (const { marker, reading } of results) {
    expect(reading.date).toBe(
      marker.history
        .map((row) => row.date)
        .sort()
        .at(-1)
    )
    expect(flagged.includes(marker)).toBe(outside(reading))
  }
})

test("back in range uses the local day and includes both ends of the 12-month window", () => {
  const dpa = markerById.get("dpa")!
  const [latest, previous] = dpa.history
  expect(latest.status).toBe("In Range")
  expect(outside(previous)).toBe(true)
  const [year, month, day] = latest.date.split("-").map(Number)
  const includes = (y: number, d: number) =>
    recentlyBackInRange(new Date(y, month - 1, d)).includes(dpa)
  expect(includes(year, day - 1)).toBe(false)
  expect(includes(year, day)).toBe(true)
  expect(includes(year + 1, day)).toBe(true)
  expect(includes(year + 1, day + 1)).toBe(false)
})

test("qualitative readings stay out of numeric charts and flagged counts", () => {
  const marker = markerById.get("ana")!
  expect(marker.latest.status).toBe("Qualitative")
  expect(outside(marker.latest)).toBe(false)
  expect(hasChart(marker)).toBe(false)
})

test("incompatible units stay in history and open as an individual value", () => {
  const marker = markerById.get("crp")!
  const earlier = marker.history.find((row) => row.measure?.unit === "mg/dL")!
  expect(hasChart(marker)).toBe(true)
  expect(hasChart(marker, earlier.reportKey)).toBe(false)
  expect(marker.series).not.toContain(earlier)
})

test("biomarker search ignores punctuation and supports category names", () => {
  expect(searchMarkers("A/G Ratio")).toContain(markerById.get("ag_ratio"))
  expect(searchMarkers("Omega-3 / fatty acids")).toContain(markerById.get("dpa"))
})
