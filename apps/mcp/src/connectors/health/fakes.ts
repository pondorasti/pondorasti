/**
 * Test doubles for the health bindings: D1 backed by node:sqlite with the real
 * migrations applied, and in-memory R2 and Queue. Hevy's routine notes share the D1.
 */
import { DatabaseSync } from "node:sqlite"
import health from "../../../migrations/0001_health.sql?raw"
import hevyRoutineNotes from "../../../migrations/0002_hevy_routine_notes.sql?raw"
import hevySaves from "../../../migrations/0003_hevy_saves.sql?raw"

type Param = string | number | null

class FakeStatement {
  constructor(
    private readonly db: DatabaseSync,
    readonly sql: string,
    private readonly params: Param[] = []
  ) {}

  bind(...params: Param[]) {
    return new FakeStatement(this.db, this.sql, params)
  }

  async all() {
    return { results: this.db.prepare(this.sql).all(...this.params), success: true, meta: {} }
  }

  async first(column?: string) {
    const row = this.db.prepare(this.sql).get(...this.params)
    if (!row) return null
    return column ? row[column] : row
  }

  runSync() {
    const result = this.db.prepare(this.sql).run(...this.params)
    return { results: [], success: true, meta: { changes: Number(result.changes) } }
  }

  async run() {
    return this.runSync()
  }
}

export class FakeD1 {
  readonly db = new DatabaseSync(":memory:")
  /** Set to make every query throw, as when D1 is unavailable. */
  failing = false

  constructor() {
    for (const migration of [health, hevyRoutineNotes, hevySaves]) this.db.exec(migration)
  }

  prepare(sql: string) {
    if (this.failing) throw new Error("D1_ERROR: unavailable")
    return new FakeStatement(this.db, sql)
  }

  async batch(statements: FakeStatement[]) {
    if (this.failing) throw new Error("D1_ERROR: unavailable")
    this.db.exec("BEGIN")
    try {
      const results = statements.map((statement) => statement.runSync())
      this.db.exec("COMMIT")
      return results
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  /** Synchronous query for assertions. */
  rows(sql: string, ...params: Param[]) {
    return this.db.prepare(sql).all(...params)
  }
}

export class FakeBucket {
  readonly objects = new Map<string, { data: Uint8Array; options?: unknown }>()

  async put(key: string, value: ArrayBuffer | string, options?: unknown) {
    const data = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value)
    this.objects.set(key, { data, options })
    return { key }
  }

  async get(key: string) {
    const object = this.objects.get(key)
    return object ? { key, body: new Blob([object.data]).stream() } : null
  }
}

export class FakeQueue<T = unknown> {
  readonly sent: T[] = []
  failing = false

  async send(body: T) {
    if (this.failing) throw new Error("Queue send failed")
    this.sent.push(body)
  }
}

export function fakeEnv(token = "test-ingest-token") {
  const db = new FakeD1()
  const bucket = new FakeBucket()
  const queue = new FakeQueue<{ id: string }>()
  const env = {
    HEALTH_DB: db,
    HEALTH_BUCKET: bucket,
    HEALTH_QUEUE: queue,
    HAE_INGEST_TOKEN: token,
    HEALTH_TIME_ZONE: "America/Los_Angeles"
  } as unknown as Env
  return { env, db, bucket, queue }
}

/** A queue batch holding the messages, with ack/retry recorded. */
export function fakeBatch<T>(bodies: T[]) {
  const messages = bodies.map((body) => ({
    id: crypto.randomUUID(),
    timestamp: new Date(),
    body,
    attempts: 1,
    acked: false,
    retried: false,
    ack() {
      this.acked = true
    },
    retry() {
      this.retried = true
    }
  }))
  return {
    queue: "alexandru-health-ingest",
    messages,
    ackAll() {},
    retryAll() {}
  }
}
