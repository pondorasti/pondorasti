import { DatabaseSync } from "node:sqlite"
import { expect, test } from "vite-plus/test"
import { dayRange, localParts, localSql, offsetAt, segments, startOfDay, today } from "./zone"

const LA = "America/Los_Angeles"
const utc = (iso: string) => Date.parse(iso) / 1000

test("offsets follow daylight saving time", () => {
  expect(offsetAt(LA, utc("2026-01-15T12:00:00Z"))).toBe(-8 * 3600)
  expect(offsetAt(LA, utc("2026-07-15T12:00:00Z"))).toBe(-7 * 3600)
  expect(offsetAt("UTC", utc("2026-07-15T12:00:00Z"))).toBe(0)
  expect(offsetAt("Asia/Kolkata", utc("2026-07-15T12:00:00Z"))).toBe(5.5 * 3600)
  expect(() => offsetAt("Mars/Olympus", 0)).toThrow("Unknown time zone")
})

test("segments find each transition to the second", () => {
  const segs = segments(LA, utc("2026-01-01T08:00:00Z"), utc("2027-01-01T08:00:00Z"))
  expect(segs.map((s) => s.offset)).toEqual([-28800, -25200, -28800])
  // 2026-03-08 02:00 PST and 2026-11-01 02:00 PDT.
  expect(segs[1].start).toBe(utc("2026-03-08T10:00:00Z"))
  expect(segs[2].start).toBe(utc("2026-11-01T09:00:00Z"))
})

test("local days start at local midnight across DST changes", () => {
  expect(startOfDay(LA, "2026-03-08")).toBe(utc("2026-03-08T08:00:00Z"))
  expect(startOfDay(LA, "2026-03-09")).toBe(utc("2026-03-09T07:00:00Z"))
  expect(startOfDay(LA, "2026-11-01")).toBe(utc("2026-11-01T07:00:00Z"))
  const { start, end } = dayRange(LA, "2026-11-01", "2026-11-01")
  expect(end - start).toBe(25 * 3600)
  expect(today(LA, Date.parse("2026-12-02T07:59:00Z"))).toBe("2026-12-01")
})

test("localSql groups timestamps into the same local days as localParts", () => {
  const { segs } = dayRange(LA, "2026-03-07", "2026-03-09")
  const db = new DatabaseSync(":memory:")
  db.exec("CREATE TABLE t (ts INTEGER)")
  const times = [
    "2026-03-08T07:59:00Z",
    "2026-03-08T08:00:00Z",
    "2026-03-09T06:59:00Z",
    "2026-03-09T07:00:00Z"
  ]
  for (const time of times) db.prepare("INSERT INTO t VALUES (?)").run(utc(time))
  const days = db
    .prepare(`SELECT date(${localSql("ts", segs)}, 'unixepoch') AS day FROM t ORDER BY ts`)
    .all()
    .map((row) => row.day)
  expect(days).toEqual(["2026-03-07", "2026-03-08", "2026-03-08", "2026-03-09"])
  expect(times.map((time) => localParts(segs, utc(time)).date)).toEqual(days)
  expect(localParts(segs, utc("2026-03-09T07:00:00Z")).iso).toBe("2026-03-09T00:00:00-07:00")
})
