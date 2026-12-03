import { parsePayload } from "./parse"
import { gunzip, gzip, storeParsed } from "./store"

export const INGEST_PATH = "/health/ingest"

/**
 * Bodies above this get 413, telling HAE to turn on Batch Requests. The queue consumer
 * parses the whole body in a 128 MB isolate, and JSON text with non-Latin-1 characters
 * (HAE's "Alexandru’s Apple Watch") doubles in memory once decoded.
 */
export const MAX_BODY_BYTES = 16 * 1024 * 1024

/** The ingest log is for debugging and freshness; older rows are pruned. */
const INGEST_LOG_DAYS = 90
const RETRY_DELAY_SECONDS = 60

export type IngestMessage = { id: string }
type IngestEnv = Pick<Env, "HEALTH_DB" | "HEALTH_BUCKET" | "HEALTH_QUEUE" | "HAE_INGEST_TOKEN">

const json = (body: unknown, status: number) => Response.json(body, { status })

async function sha256(text: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))
}

/** Compares digests of both values, so neither length nor content leaks through timing. */
async function tokenMatches(given: string, expected: string) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** Reads at most `limit` bytes, or returns undefined once the body goes past it. */
async function readCapped(body: ReadableStream<Uint8Array>, limit: number) {
  const parts: Uint8Array[] = []
  let size = 0
  const reader = body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return undefined
    }
    parts.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.byteLength
  }
  return bytes
}

/**
 * POST /health/ingest, called by Health Auto Export's REST API automations with
 * `Authorization: Bearer <HAE_INGEST_TOKEN>`. The body goes to R2 as is and a queue
 * message hands it to `consumeIngest`, so the phone gets its answer without waiting on
 * D1 (a backfill batch can take a while to write).
 */
export async function ingest(request: Request, env: IngestEnv): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } })
  }
  if (!env.HAE_INGEST_TOKEN) return json({ error: "Health ingest isn't configured." }, 503)
  const header = request.headers.get("Authorization") ?? ""
  const token = /^Bearer\s+(.+)$/i.exec(header)?.[1]?.trim() ?? ""
  if (!(await tokenMatches(token, env.HAE_INGEST_TOKEN))) {
    return json({ error: "Missing or wrong bearer token." }, 401)
  }
  const tooLarge = json(
    {
      error: `Body over ${MAX_BODY_BYTES / 1024 / 1024} MB. Turn on Batch Requests in the automation.`
    },
    413
  )
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES) return tooLarge
  if (!request.body) return json({ error: "Empty body." }, 400)
  const bytes = await readCapped(request.body, MAX_BODY_BYTES)
  if (!bytes) return tooLarge
  // Cheap sanity check; the consumer does the real parse.
  const first = bytes.find((b) => b !== 0x20 && b !== 0x0a && b !== 0x0d && b !== 0x09)
  if (first !== 0x7b)
    return json({ error: "Expected a JSON object (HAE export format JSON)." }, 400)

  const id = crypto.randomUUID()
  const now = new Date()
  const key = `inbox/${now.toISOString().slice(0, 10)}/${id}.json.gz`
  const headers = request.headers
  await env.HEALTH_BUCKET.put(key, await gzip(new TextDecoder().decode(bytes)), {
    httpMetadata: { contentType: "application/json", contentEncoding: "gzip" }
  })
  await env.HEALTH_DB.prepare(
    `INSERT INTO ingests (id, received_at, automation_id, automation_name, period, aggregation, session_id, bytes, r2_key, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued')`
  )
    .bind(
      id,
      Math.floor(now.getTime() / 1000),
      headers.get("automation-id"),
      headers.get("automation-name"),
      headers.get("automation-period"),
      headers.get("automation-aggregation"),
      headers.get("session-id"),
      bytes.byteLength,
      key
    )
    .run()
  try {
    await env.HEALTH_QUEUE.send({ id } satisfies IngestMessage)
  } catch (error) {
    console.error("Health ingest: queue send failed", error)
    await finish(env, id, "failed", null, "Queue send failed; HAE should retry.")
    return json({ error: "Couldn't queue the upload. Try again." }, 503)
  }
  return json({ id, bytes: bytes.byteLength }, 202)
}

async function finish(
  env: Pick<Env, "HEALTH_DB">,
  id: string,
  status: "done" | "failed",
  counts: unknown,
  error: string | null
) {
  await env.HEALTH_DB.prepare(
    "UPDATE ingests SET status = ?, counts = ?, error = ?, processed_at = ? WHERE id = ?"
  )
    .bind(
      status,
      counts === null ? null : JSON.stringify(counts),
      error,
      Math.floor(Date.now() / 1000),
      id
    )
    .run()
}

/** An upload that can never be stored (bad JSON, missing body); retrying won't help. */
class Permanent extends Error {}

/** Parses one queued upload from R2 and writes it to D1. */
export async function processIngest(env: IngestEnv, id: string) {
  const row = await env.HEALTH_DB.prepare("SELECT r2_key FROM ingests WHERE id = ?")
    .bind(id)
    .first<{ r2_key: string }>()
  if (!row) throw new Permanent(`No ingest ${id}.`)
  const object = await env.HEALTH_BUCKET.get(row.r2_key)
  if (!object) throw new Permanent(`Upload ${row.r2_key} is gone from R2.`)
  let payload: unknown
  try {
    payload = JSON.parse(await gunzip(object.body))
  } catch (error) {
    throw new Permanent(
      `Body isn't valid JSON: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  let parsed
  try {
    parsed = await parsePayload(payload)
  } catch (error) {
    throw new Permanent(error instanceof Error ? error.message : String(error))
  }
  payload = undefined
  const counts = await storeParsed(env, parsed)
  return { ...counts, skipped: parsed.skipped, unknownTypes: parsed.unknownTypes }
}

/** Queue consumer for alexandru-health-ingest. Failed messages retry, then go to the DLQ. */
export async function consumeIngest(batch: MessageBatch<IngestMessage>, env: IngestEnv) {
  for (const message of batch.messages) {
    const { id } = message.body
    try {
      const counts = await processIngest(env, id)
      await finish(env, id, "done", counts, null)
      message.ack()
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      console.error(`Health ingest ${id} failed (attempt ${message.attempts})`, text)
      await finish(env, id, "failed", null, text).catch(() => {})
      if (error instanceof Permanent) message.ack()
      else message.retry({ delaySeconds: RETRY_DELAY_SECONDS })
    }
  }
  const cutoff = Math.floor(Date.now() / 1000) - INGEST_LOG_DAYS * 86_400
  await env.HEALTH_DB.prepare("DELETE FROM ingests WHERE received_at < ?").bind(cutoff).run()
}
