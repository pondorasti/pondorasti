import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { fakeBatch, fakeEnv } from "./fakes"
import { metricsPayload } from "./fixtures"
import { consumeIngest, ingest } from "./ingest"
import { MacroHealth } from "./macro"

let health: MacroHealth

beforeEach(async () => {
  // "Today" is 2026-12-01 in Los Angeles.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-01T20:00:00Z"))
  const setup = fakeEnv()
  const response = await ingest(
    new Request("https://mcp.example.com/health/ingest", {
      method: "POST",
      headers: { Authorization: "Bearer test-ingest-token", "automation-name": "Health · Metrics" },
      body: JSON.stringify(metricsPayload)
    }),
    setup.env
  )
  if (response.status !== 202) throw new Error(`Upload failed: ${response.status}`)
  await consumeIngest(
    fakeBatch(setup.queue.sent.splice(0)) as unknown as MessageBatch<{ id: string }>,
    setup.env
  )
  health = new MacroHealth({} as ExecutionContext, setup.env)
})

afterEach(() => vi.useRealTimers())

test("returns only what macro shows: morning weights, complete energy days, steps", async () => {
  expect(await health.log({ from: "2026-11-29", to: "2026-12-01" })).toEqual({
    timeZone: "America/Los_Angeles",
    // The 08:57 re-weigh replaces 08:54; 18:10 and 12-01's 13:05 aren't morning readings.
    weighIns: [{ date: "2026-11-30", time: "08:57", kg: 53.34 }],
    // 11-30 is a partial day (resting under 1500) and 12-01 is today.
    energy: [{ date: "2026-11-29", resting_kcal: 1560, active_kcal: 550 }],
    // By local day; today's partial count is included.
    steps: [
      { date: "2026-11-30", steps: 100 },
      { date: "2026-12-01", steps: 75 }
    ]
  })
})

test("rejects malformed and oversized ranges", async () => {
  await expect(health.log({ from: "2026-12-01", to: "2026-11-29" })).rejects.toThrow(/before/)
  await expect(health.log({ from: "2025-01-01", to: "2026-12-01" })).rejects.toThrow(/400 days/)
  await expect(health.log({ from: "12/01/2026", to: "2026-12-01" })).rejects.toThrow(/date/)
  await expect(
    health.log({ from: "2026-11-29'; DROP TABLE metric_samples; --", to: "2026-12-01" })
  ).rejects.toThrow(/date/)
})
