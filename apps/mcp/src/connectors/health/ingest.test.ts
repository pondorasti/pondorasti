import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { fakeBatch, fakeEnv } from "./fakes"
import { eventsPayload, metricsPayload, workoutsPayload } from "./fixtures"
import { INGEST_PATH, MAX_BODY_BYTES, consumeIngest, ingest } from "./ingest"
import { gunzip } from "./store"

const errors = vi.spyOn(console, "error")
beforeEach(() => errors.mockImplementation(() => {}))
afterEach(() => errors.mockReset())

const url = `https://mcp.example.com${INGEST_PATH}`

function upload(body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer test-ingest-token",
      "Content-Type": "application/json",
      "automation-name": "Health · Metrics",
      "automation-id": "AUTO-1",
      "automation-period": "Default",
      "automation-aggregation": "minutes",
      "session-id": "S-1",
      ...headers
    },
    body: typeof body === "string" ? body : JSON.stringify(body)
  })
}

/** Uploads a payload and runs the queue consumer on it, as production does. */
async function send(setup: ReturnType<typeof fakeEnv>, payload: unknown) {
  const response = await ingest(upload(payload), setup.env)
  expect(response.status).toBe(202)
  const batch = fakeBatch(setup.queue.sent.splice(0))
  await consumeIngest(batch as unknown as MessageBatch<{ id: string }>, setup.env)
  return { response, batch, id: ((await response.json()) as { id: string }).id }
}

const ingestRow = (setup: ReturnType<typeof fakeEnv>, id: string) =>
  setup.db.rows("SELECT * FROM ingests WHERE id = ?", id)[0]

test("refuses requests without the right bearer token", async () => {
  const { env, queue } = fakeEnv()
  expect((await ingest(upload(metricsPayload, { Authorization: "" }), env)).status).toBe(401)
  expect(
    (await ingest(upload(metricsPayload, { Authorization: "Bearer wrong" }), env)).status
  ).toBe(401)
  expect(
    (await ingest(upload(metricsPayload, { Authorization: "test-ingest-token" }), env)).status
  ).toBe(401)
  expect((await ingest(new Request(url), env)).status).toBe(405)
  expect(queue.sent).toHaveLength(0)
})

test("is off until the token secret is set", async () => {
  const { env } = fakeEnv("")
  expect((await ingest(upload(metricsPayload, { Authorization: "Bearer " }), env)).status).toBe(503)
})

test("rejects oversized and non-JSON bodies before storing anything", async () => {
  const { env, bucket } = fakeEnv()
  const declared = await ingest(upload("{}", { "Content-Length": String(MAX_BODY_BYTES + 1) }), env)
  expect(declared.status).toBe(413)
  expect(await declared.text()).toContain("Batch Requests")
  const streamed = new Request(url, {
    method: "POST",
    headers: { Authorization: "Bearer test-ingest-token" },
    body: new Blob([new Uint8Array(MAX_BODY_BYTES + 10).fill(0x20)]).stream(),
    duplex: "half"
  } as RequestInit)
  expect((await ingest(streamed, env)).status).toBe(413)
  expect((await ingest(upload("date,qty\n"), env)).status).toBe(400)
  expect(bucket.objects.size).toBe(0)
})

test("stores the raw upload in R2, logs it and queues it", async () => {
  const setup = fakeEnv()
  const response = await ingest(upload(metricsPayload), setup.env)
  expect(response.status).toBe(202)
  const { id } = (await response.json()) as { id: string }
  expect(setup.queue.sent).toEqual([{ id }])
  const row = ingestRow(setup, id)
  expect(row).toMatchObject({
    status: "queued",
    automation_name: "Health · Metrics",
    automation_id: "AUTO-1",
    period: "Default",
    aggregation: "minutes",
    session_id: "S-1"
  })
  const key = String(row.r2_key)
  expect(key).toMatch(new RegExp(`^inbox/\\d{4}-\\d{2}-\\d{2}/${id}\\.json\\.gz$`))
  const stored = await setup.bucket.get(key)
  expect(JSON.parse(await gunzip(stored!.body))).toEqual(metricsPayload)
})

test("answers 503 when the queue is down so HAE retries", async () => {
  const setup = fakeEnv()
  setup.queue.failing = true
  const response = await ingest(upload(metricsPayload), setup.env)
  expect(response.status).toBe(503)
  expect(setup.db.rows("SELECT status FROM ingests")).toEqual([{ status: "failed" }])
})

test("the consumer writes every data type and marks the upload done", async () => {
  const setup = fakeEnv()
  for (const payload of [metricsPayload, workoutsPayload, eventsPayload]) {
    const { batch, id } = await send(setup, payload)
    expect(batch.messages[0].acked).toBe(true)
    expect(ingestRow(setup, id)).toMatchObject({ status: "done", error: null })
  }
  const count = (table: string) => setup.db.rows(`SELECT count(*) AS n FROM ${table}`)[0].n
  expect(count("metric_samples")).toBe(19)
  expect(count("sleep_segments")).toBe(7)
  expect(count("workouts")).toBe(2)
  expect(count("workout_series")).toBe(63)
  expect(count("events")).toBe(7)
  expect(setup.db.rows("SELECT type FROM coverage ORDER BY type").map((r) => r.type)).toContain(
    "metric:weight_body_mass"
  )
  // Routes and ECG voltages live in R2.
  const keys = [...setup.bucket.objects.keys()]
  expect(keys.filter((k) => k.startsWith("routes/"))).toHaveLength(2)
  expect(keys.filter((k) => k.startsWith("ecg/"))).toHaveLength(1)
  expect(
    setup.db.rows("SELECT route_points, route_key FROM workouts WHERE id = 'W-RUN-1'")
  ).toEqual([{ route_points: 1000, route_key: "routes/W-RUN-1.json.gz" }])
})

test("resending the same days writes nothing; a changed bucket rewrites only itself", async () => {
  const setup = fakeEnv()
  const first = await send(setup, metricsPayload)
  const written = (id: string) => JSON.parse(String(ingestRow(setup, id).counts)).written as number
  expect(written(first.id)).toBeGreaterThan(19)

  const again = await send(setup, metricsPayload)
  expect(written(again.id)).toBe(0)

  // Today's last minute grew between runs; HAE resends it with the larger value.
  const changed = structuredClone(metricsPayload)
  ;(changed.data.metrics[3].data[2] as { qty: number }).qty = 40
  const third = await send(setup, changed)
  expect(written(third.id)).toBe(1)
  expect(
    setup.db.rows(
      "SELECT qty FROM metric_samples WHERE metric = 'step_count' ORDER BY ts DESC LIMIT 1"
    )
  ).toEqual([{ qty: 40 }])
  expect(setup.db.rows("SELECT count(*) AS n FROM metric_samples")).toEqual([{ n: 19 }])
})

test("a body that isn't valid JSON fails for good instead of retrying", async () => {
  const setup = fakeEnv()
  const response = await ingest(upload('{"data": {'), setup.env)
  const batch = fakeBatch(setup.queue.sent.splice(0))
  await consumeIngest(batch as unknown as MessageBatch<{ id: string }>, setup.env)
  expect(batch.messages[0]).toMatchObject({ acked: true, retried: false })
  const { id } = (await response.json()) as { id: string }
  expect(ingestRow(setup, id)).toMatchObject({ status: "failed" })
  expect(String(ingestRow(setup, id).error)).toContain("isn't valid JSON")
})

test("a D1 outage retries the message", async () => {
  const setup = fakeEnv()
  await ingest(upload(metricsPayload), setup.env)
  setup.db.failing = true
  const batch = fakeBatch(setup.queue.sent.splice(0))
  await consumeIngest(batch as unknown as MessageBatch<{ id: string }>, setup.env).catch(() => {})
  expect(batch.messages[0]).toMatchObject({ acked: false, retried: true })
})
