import { expect, test } from "vite-plus/test"
import { eventsPayload, metricsPayload, workoutsPayload } from "./fixtures"
import { hashKey, normalizeUnit, parsePayload, parseTime } from "./parse"

test("reads HAE's date format, ISO 8601 and Unix seconds", () => {
  expect(parseTime("2026-11-30 08:54:00 -0800")).toEqual({
    ts: Date.parse("2026-11-30T16:54:00Z") / 1000,
    tz: -480
  })
  expect(parseTime("2026-07-01 08:00:00 +0530")).toEqual({
    ts: Date.parse("2026-07-01T02:30:00Z") / 1000,
    tz: 330
  })
  expect(parseTime("2026-11-30T20:00:00-08:00")?.ts).toBe(Date.parse("2026-12-01T04:00:00Z") / 1000)
  expect(parseTime(1795975200.4)).toEqual({ ts: 1795975200, tz: 0 })
  expect(parseTime("yesterday")).toBeNull()
  expect(parseTime(undefined)).toBeNull()
})

test("normalizes imperial and kJ units", () => {
  const lb = normalizeUnit("lb")
  expect(lb.unit).toBe("kg")
  expect(lb.convert(100)).toBeCloseTo(45.359237)
  expect(normalizeUnit("kJ").convert(4.184)).toBeCloseTo(1)
  expect(normalizeUnit("degF").convert(212)).toBeCloseTo(100)
  expect(normalizeUnit("count/min")).toMatchObject({ unit: "count/min" })
})

test("metrics become one row per bucket, in canonical units", async () => {
  const parsed = await parsePayload(metricsPayload)
  const weight = parsed.metrics.filter((m) => m.metric === "weight_body_mass")
  expect(weight).toHaveLength(4)
  expect(weight[0]).toMatchObject({ unit: "kg", tz: -480, source: "Test Scale", extra: null })
  expect(weight[0].qty).toBeCloseTo(53.433, 3)

  const basal = parsed.metrics.find((m) => m.metric === "basal_energy_burned")
  expect(basal?.unit).toBe("kcal")
  expect(basal?.qty).toBeCloseTo(800)

  expect(parsed.metrics.find((m) => m.metric === "heart_rate")).toMatchObject({
    qty: null,
    min: 52,
    avg: 58,
    max: 64
  })
  expect(parsed.metrics.find((m) => m.metric === "blood_pressure")).toMatchObject({
    qty: null,
    extra: '{"diastolic":76,"systolic":118}'
  })
  expect(parsed.metrics.find((m) => m.metric === "walking_running_distance")).toMatchObject({
    unit: "km",
    qty: 1.609344
  })
})

test("unsummarized sleep becomes stage segments; summarized nights stay metrics", async () => {
  const parsed = await parsePayload(metricsPayload)
  expect(parsed.metrics.some((m) => m.metric === "sleep_analysis")).toBe(false)
  expect(parsed.sleep).toHaveLength(7)
  expect(parsed.sleep[0]).toMatchObject({
    stage: "Core",
    source: "Test Apple Watch",
    start: Date.parse("2026-12-01T07:10:00Z") / 1000,
    end: Date.parse("2026-12-01T09:10:00Z") / 1000,
    hours: 2
  })

  const summarized = await parsePayload({
    data: {
      metrics: [
        {
          name: "sleep_analysis",
          units: "hr",
          data: [
            {
              date: "2026-12-01 00:00:00 -0800",
              totalSleep: 7.5,
              deep: 1,
              core: 4,
              rem: 2.5,
              source: "W"
            }
          ]
        }
      ]
    }
  })
  expect(summarized.sleep).toHaveLength(0)
  expect(summarized.metrics[0]).toMatchObject({ metric: "sleep_analysis", qty: 7.5 })
  expect(JSON.parse(summarized.metrics[0].extra ?? "{}")).toMatchObject({
    deep: 1,
    totalSleep: 7.5
  })
})

test("workouts keep their summary, every series and the route", async () => {
  const parsed = await parsePayload(workoutsPayload)
  const [run, walk] = parsed.workouts
  expect(run).toMatchObject({
    id: "W-RUN-1",
    name: "Outdoor Run",
    tz: -480,
    duration_s: 1800,
    location: "Outdoor",
    source: "Test Apple Watch",
    active_kcal: 320,
    total_kcal: 380,
    min_hr: 110,
    avg_hr: 150,
    max_hr: 172
  })
  expect(run.distance_km).toBeCloseTo(4.989, 3)
  expect(run.elevation_up_m).toBeCloseTo(30.48)
  expect(run.route).toHaveLength(1000)
  expect(Object.keys(run.details).sort()).toEqual([
    "activeEnergyBurned",
    "distance",
    "elevationUp",
    "heartRate",
    "humidity",
    "intensity",
    "isIndoor",
    "metadata",
    "temperature",
    "totalEnergy"
  ])
  const series = (name: string) => run.series.filter((row) => row.series === name)
  expect(series("heartRateData")).toHaveLength(30)
  expect(series("heartRateData")[0]).toMatchObject({
    min: 110,
    avg: 120,
    max: 130,
    unit: "count/min"
  })
  expect(series("heartRateRecovery")).toHaveLength(2)
  expect(series("stepCount")[0]).toMatchObject({ qty: 170, unit: "count" })

  // Version 1: id derived from name and start, activeEnergy object as the total.
  expect(walk.id).toMatch(/^v1-[0-9a-f]{32}$/)
  expect(walk.id).toBe((await parsePayload(workoutsPayload)).workouts[1].id)
  expect(walk).toMatchObject({ active_kcal: 80, duration_s: 1200 })
  expect(walk.series).toEqual([
    expect.objectContaining({ series: "heartRateData", qty: 95, unit: "bpm" })
  ])
  expect(walk.route).toHaveLength(2)
})

test("events of every kind get a stable key; ECG voltages are split out", async () => {
  const parsed = await parsePayload(eventsPayload)
  const byKind = Object.fromEntries(parsed.events.map((e) => [e.kind, e]))
  expect(Object.keys(byKind).sort()).toEqual([
    "cycle_tracking",
    "ecg",
    "futureType",
    "heart_rate_notification",
    "medication",
    "state_of_mind",
    "symptom"
  ])
  expect(parsed.unknownTypes).toEqual(["futureType"])
  expect(byKind.state_of_mind).toMatchObject({
    key: "SOM-1",
    name: "daily_mood",
    value: "pleasant"
  })
  expect(byKind.symptom).toMatchObject({ name: "Headache", value: "Mild", tz: -480 })
  expect(byKind.medication).toMatchObject({ name: "Vitamin D", value: "taken" })
  expect(byKind.heart_rate_notification).toMatchObject({
    name: "high_heart_rate_notification",
    value: "120"
  })
  expect(byKind.ecg).toMatchObject({ name: "Sinus Rhythm", value: "62" })
  expect(byKind.ecg.blob).toHaveLength(3000)
  expect(byKind.ecg.data).not.toHaveProperty("voltageMeasurements")
  expect(byKind.futureType).toMatchObject({ name: "Something new" })

  // The same symptom resent with its fields in another order keeps its key.
  const symptom = eventsPayload.data.symptoms[0]
  const reordered = Object.fromEntries(Object.entries(symptom).reverse())
  const again = await parsePayload({ data: { symptoms: [reordered] } })
  expect(again.events[0].key).toBe(byKind.symptom.key)
})

test("counts unreadable entries instead of failing the payload", async () => {
  const parsed = await parsePayload({
    data: {
      metrics: [
        {
          name: "step_count",
          units: "count",
          data: [
            { qty: 1, date: "not a date" },
            "junk",
            { qty: 2, date: "2026-11-30 10:00:00 -0800" }
          ]
        },
        { units: "count", data: [] }
      ],
      workouts: [{ name: "Run" }]
    }
  })
  expect(parsed.metrics).toHaveLength(1)
  expect(parsed.skipped).toBe(4)
  await expect(parsePayload({ metrics: [] })).rejects.toThrow("top-level data object")
})

test("hash keys are hex and depend on every part", async () => {
  expect(await hashKey("a", 1)).toMatch(/^[0-9a-f]{32}$/)
  expect(await hashKey("a", 1)).not.toBe(await hashKey("a", 2))
})
