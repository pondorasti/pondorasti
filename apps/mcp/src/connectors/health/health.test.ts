import { Client, InMemoryTransport } from "@modelcontextprotocol/client"
import { McpServer } from "@modelcontextprotocol/server"
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { fakeBatch, fakeEnv } from "./fakes"
import { eventsPayload, metricsPayload, workoutsPayload } from "./fixtures"
import { downsample, registerHealth } from "./health"
import { consumeIngest, ingest } from "./ingest"

let client: Client
let server: McpServer
let setup: ReturnType<typeof fakeEnv>

beforeEach(async () => {
  // "Today" is 2026-12-01 in Los Angeles.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-01T20:00:00Z"))
  setup = fakeEnv()
  for (const [name, payload] of [
    ["Health · Metrics", metricsPayload],
    ["Health · Workouts", workoutsPayload],
    ["Health · Events", eventsPayload]
  ] as const) {
    const request = new Request("https://mcp.example.com/health/ingest", {
      method: "POST",
      headers: { Authorization: "Bearer test-ingest-token", "automation-name": name },
      body: JSON.stringify(payload)
    })
    const response = await ingest(request, setup.env)
    if (response.status !== 202) throw new Error(`Upload failed: ${response.status}`)
  }
  const batch = fakeBatch(setup.queue.sent.splice(0))
  await consumeIngest(batch as unknown as MessageBatch<{ id: string }>, setup.env)
  server = new McpServer({ name: "health-test", version: "1.0.0" })
  registerHealth(server, setup.env)
  client = new Client({ name: "test", version: "1.0.0" })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
})

afterEach(async () => {
  await client.close()
  await server.close()
  vi.useRealTimers()
})

async function tool(name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[]
    isError?: boolean
  }
  if (result.isError) throw new Error(result.content[0].text)
  return JSON.parse(result.content[0].text)
}

const range = { from: "2026-11-29", to: "2026-12-01" }

test("registers nothing without the health database", async () => {
  const bare = new McpServer({ name: "bare", version: "1.0.0" })
  registerHealth(bare, {} as Env)
  const c = new Client({ name: "test", version: "1.0.0" })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await bare.connect(b)
  await c.connect(a)
  const log = vi.spyOn(console, "log").mockImplementation(() => {})
  expect((await c.listTools()).tools).toEqual([])
  log.mockRestore()
})

test("health_weights: kg readings and macro's morning weight", async () => {
  expect(await tool("health_weights", range)).toEqual({
    timeZone: "America/Los_Angeles",
    unit: "kg",
    days: [
      {
        date: "2026-11-30",
        // 08:54 was re-weighed at 08:57, which replaces it; 18:10 is after noon.
        morning: { time: "08:57", kg: 53.34 },
        readings: [
          { time: "08:54", kg: 53.43 },
          { time: "08:57", kg: 53.34 },
          { time: "18:10", kg: 53.98 }
        ]
      },
      { date: "2026-12-01", readings: [{ time: "13:05", kg: 53.61 }] }
    ]
  })
})

test("health_daily_energy: whole kcal per local day with macro's completeness rule", async () => {
  expect((await tool("health_daily_energy", range)).days).toEqual([
    { date: "2026-11-29", resting_kcal: 1560, active_kcal: 550, complete: true },
    {
      date: "2026-11-30",
      resting_kcal: 900,
      active_kcal: 400,
      complete: false,
      reason: "resting under 1500 kcal: partial day"
    },
    {
      date: "2026-12-01",
      resting_kcal: 1600,
      active_kcal: 50,
      complete: false,
      reason: "not over yet"
    }
  ])
})

test("health_metric groups by local day, not UTC", async () => {
  const steps = await tool("health_metric", { metric: "step_count", ...range })
  expect(steps).toMatchObject({ unit: "count", bucket: "day", agg: "auto" })
  expect(steps.rows).toEqual([
    { bucket: "2026-11-30", sum: 100, samples: 1 },
    { bucket: "2026-12-01", sum: 75, samples: 2 }
  ])
  const weekly = await tool("health_metric", { metric: "step_count", ...range, bucket: "week" })
  expect(weekly.rows).toEqual([{ bucket: "2026-11-30", sum: 175, samples: 3 }])
  const heart = await tool("health_metric", { metric: "heart_rate", ...range })
  expect(heart.rows).toEqual([{ bucket: "2026-11-30", avg: 89, min: 52, max: 150, samples: 2 }])
  const pressure = await tool("health_metric", { metric: "blood_pressure", ...range })
  expect(pressure.rows).toEqual([
    { bucket: "2026-11-30", systolic: 118, diastolic: 76, samples: 1 }
  ])
  const last = await tool("health_metric", { metric: "weight_body_mass", ...range, agg: "last" })
  expect(last.rows[0]).toEqual({
    bucket: "2026-11-30",
    value: 53.977,
    at: "2026-11-30T18:10:00-08:00"
  })
  await expect(
    tool("health_metric", {
      metric: "step_count",
      from: "2025-01-01",
      to: "2026-12-01",
      bucket: "minute"
    })
  ).resolves.toMatchObject({ rows: expect.any(Array) })
  await expect(
    tool("health_metric", { metric: "step_count", from: "2026-12-02", to: "2026-12-01" })
  ).rejects.toThrow("before")
})

test("health_samples pages through minute rows", async () => {
  const first = await tool("health_samples", { metric: "step_count", ...range, limit: 2 })
  expect(first.samples).toEqual([
    {
      time: "2026-11-30T23:59:00-08:00",
      unit: "count",
      qty: 100,
      source: "Test Apple Watch|Test iPhone"
    },
    {
      time: "2026-12-01T00:00:00-08:00",
      unit: "count",
      qty: 50,
      source: "Test Apple Watch|Test iPhone"
    }
  ])
  const second = await tool("health_samples", {
    metric: "step_count",
    ...range,
    limit: 2,
    after: first.next
  })
  expect(second.samples.map((s: { qty: number }) => s.qty)).toEqual([25])
  expect(second.next).toBeUndefined()
})

test("health_sleep names nights for the morning and prefers the source with most sleep", async () => {
  const { nights } = await tool("health_sleep", range)
  expect(nights).toEqual([
    {
      date: "2026-12-01",
      source: "Test Apple Watch",
      asleep_h: 7.33,
      core_h: 5.5,
      deep_h: 0.83,
      rem_h: 1,
      unspecified_h: 0,
      awake_h: 0.17,
      in_bed_h: 8.08,
      sleep_start: "2026-11-30T23:10:00-08:00",
      sleep_end: "2026-12-01T06:40:00-08:00",
      in_bed_start: "2026-11-30T22:50:00-08:00",
      in_bed_end: "2026-12-01T06:55:00-08:00",
      other_sources: [
        { source: "Test Sleep App", asleep_h: 6, in_bed_h: 0 },
        { source: "Test iPhone", asleep_h: 0, in_bed_h: 8.08 }
      ]
    }
  ])
  const detailed = await tool("health_sleep", { ...range, include_segments: true })
  expect(detailed.nights[0].segments).toHaveLength(7)
})

test("health_day combines metrics, morning weight, sleep and workouts", async () => {
  const { days, units } = await tool("health_day", range)
  expect(units).toMatchObject({
    step_count: "count",
    weight_body_mass: "kg",
    basal_energy_burned: "kcal"
  })
  const day = days.find((d: { date: string }) => d.date === "2026-11-30")
  expect(day.metrics).toMatchObject({
    step_count: 100,
    active_energy: 400,
    basal_energy_burned: 900,
    heart_rate: { avg: 89, min: 52, max: 150 }
  })
  expect(day.morning_weight_kg).toBe(53.34)
  expect(day.workouts).toEqual([
    expect.objectContaining({
      name: "Walking",
      start: "2026-11-30T12:00:00-08:00",
      duration_min: 20
    })
  ])
  expect(days.find((d: { date: string }) => d.date === "2026-12-01").sleep.asleep_h).toBe(7.33)
  await expect(tool("health_day", { from: "2026-10-01", to: "2026-12-01" })).rejects.toThrow(
    "31 days"
  )
})

test("health_workouts lists newest first; health_workout returns series and the route", async () => {
  const { workouts } = await tool("health_workouts", range)
  expect(workouts.map((w: { name: string }) => w.name)).toEqual(["Walking", "Outdoor Run"])
  expect(workouts[1]).toMatchObject({
    id: "W-RUN-1",
    has_route: true,
    duration_min: 30,
    avg_hr: 150
  })
  expect((await tool("health_workouts", { ...range, type: "run" })).workouts).toHaveLength(1)

  const run = await tool("health_workout", { id: "W-RUN-1" })
  expect(run).toMatchObject({
    name: "Outdoor Run",
    start: "2026-11-29T07:00:00-08:00",
    route_points: 1000,
    details: { temperature: { qty: 50, units: "degF" }, metadata: { HKIndoorWorkout: "0" } }
  })
  expect(run.route).toBeUndefined()
  expect(run.series.heartRateData).toMatchObject({
    unit: "count/min",
    points_total: 30,
    columns: ["time", "min", "avg", "max"]
  })
  expect(run.series.heartRateData.rows[0]).toEqual(["2026-11-29T07:00:00-08:00", 110, 120, 130])
  expect(run.series.stepCount.columns).toEqual(["time", "qty"])

  const routed = await tool("health_workout", { id: "W-RUN-1", include_route: true })
  expect(routed.route).toMatchObject({ points_total: 1000, points_returned: 500 })
  expect(routed.route.columns.slice(0, 6)).toEqual([
    "timestamp",
    "latitude",
    "longitude",
    "altitude",
    "speed",
    "course"
  ])
  expect(routed.route.rows[0].slice(1, 3)).toEqual([47, 8])
  expect(routed.route.bounds).toMatchObject({ min_lat: 47, min_lon: 8 })
  const full = await tool("health_workout", {
    id: "W-RUN-1",
    include_route: true,
    route_max_points: 0
  })
  expect(full.route.rows).toHaveLength(1000)

  await expect(tool("health_workout", { id: "nope" })).rejects.toThrow("No workout")
})

test("health_events returns every field, with ECG voltages on request", async () => {
  const { events } = await tool("health_events", range)
  expect(events).toHaveLength(7)
  const ecg = await tool("health_events", { ...range, kind: "ecg", include_voltages: true })
  expect(ecg.events[0]).toMatchObject({
    kind: "ecg",
    name: "Sinus Rhythm",
    start: "2026-11-30T10:00:00-08:00",
    data: { samplingFrequency: 512, numberOfVoltageMeasurements: 3000 },
    voltages_total: 3000
  })
  expect(ecg.events[0].voltages).toHaveLength(1000)
  const full = await tool("health_events", {
    ...range,
    kind: "ecg",
    include_voltages: true,
    voltage_max_points: 0
  })
  expect(full.events[0].voltages).toHaveLength(3000)
  const mood = await tool("health_events", { ...range, kind: "state_of_mind" })
  expect(mood.events[0].data).toMatchObject({ labels: ["calm", "content"], valence: 0.5 })
})

test("health_sql runs SELECTs and refuses anything else", async () => {
  const { rows } = await tool("health_sql", {
    sql: "SELECT metric, count(*) AS n FROM metric_samples WHERE metric = ?1 GROUP BY metric",
    params: ["step_count"]
  })
  expect(rows).toEqual([{ metric: "step_count", n: 3 }])
  await expect(tool("health_sql", { sql: "DELETE FROM workouts" })).rejects.toThrow("Only SELECT")
  await expect(tool("health_sql", { sql: "SELECT 1; DELETE FROM workouts" })).rejects.toThrow(
    "semicolons"
  )
  await expect(
    tool("health_sql", { sql: "WITH x AS (SELECT 1) DELETE FROM workouts" })
  ).rejects.toThrow("syntax error")
  expect(setup.db.rows("SELECT count(*) AS n FROM workouts")).toEqual([{ n: 2 }])
})

test("health_status reports each automation and per-type coverage", async () => {
  const status = await tool("health_status")
  expect(
    status.automations.map((a: { automation_name: string }) => a.automation_name).sort()
  ).toEqual(["Health · Events", "Health · Metrics", "Health · Workouts"])
  expect(status.automations[0]).toMatchObject({ failed_24h: 0, queued: 0 })
  expect(status.recent).toHaveLength(3)
  expect(status.coverage).toContainEqual({
    type: "metric:weight_body_mass",
    unit: "kg",
    first: "2026-11-30T08:54:00-08:00",
    last: "2026-12-01T13:05:00-08:00"
  })
})

test("downsample keeps the ends and spaces the rest evenly", () => {
  const items = Array.from({ length: 10 }, (_, i) => i)
  expect(downsample(items, 4)).toEqual([0, 3, 6, 9])
  expect(downsample(items, 0)).toEqual(items)
  expect(downsample(items, 20)).toEqual(items)
  expect(downsample(items, 1)).toEqual([0])
})
