import { type Keyring, type Sealed, keyring, open, seal } from "./crypto"

type Entry = { sealed: Sealed; expiresAt?: number }

/** Durable Object storage keys for sealed fields; nothing else in storage is secret. */
const slot = (field: string) => `vault:${field}`

/**
 * One credential's fields in its Durable Object's storage, each sealed with AES-GCM and
 * bound to `<credential id>\0<field>`. Fields written with a `ttl` (sign-ins in
 * progress) read as missing once it passes and are purged by the object's alarm.
 */
export class Vault {
  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly env: Env,
    readonly credential: string
  ) {}

  private aad(field: string) {
    return `${this.credential}\0${field}`
  }

  private ring(): Promise<Keyring> {
    return keyring(this.env)
  }

  async get<T>(field: string): Promise<T | undefined> {
    const entry = await this.storage.get<Entry>(slot(field))
    if (!entry) return undefined
    if (entry.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
      await this.storage.delete(slot(field))
      return undefined
    }
    const ring = await this.ring()
    const { value, stale } = await open<T>(ring, this.aad(field), entry.sealed)
    if (stale) {
      await this.storage.put(slot(field), {
        ...entry,
        sealed: await seal(ring, this.aad(field), value)
      })
    }
    return value
  }

  async put(field: string, value: unknown, options: { ttl?: number } = {}) {
    const entry: Entry = { sealed: await seal(await this.ring(), this.aad(field), value) }
    if (options.ttl !== undefined) {
      entry.expiresAt = Date.now() + options.ttl * 1000
      const alarm = await this.storage.getAlarm()
      if (alarm === null || alarm > entry.expiresAt) await this.storage.setAlarm(entry.expiresAt)
    }
    await this.storage.put(slot(field), entry)
  }

  async delete(...fields: string[]) {
    if (fields.length) await this.storage.delete(fields.map(slot))
  }

  /** Deletes expired fields; returns when the next one expires, if any remain. */
  static async purge(storage: DurableObjectStorage): Promise<number | undefined> {
    const now = Date.now()
    let next: number | undefined
    const expired: string[] = []
    for (const [key, entry] of await storage.list<Entry>({ prefix: slot("") })) {
      if (entry.expiresAt === undefined) continue
      if (entry.expiresAt <= now) expired.push(key)
      else next = Math.min(next ?? Infinity, entry.expiresAt)
    }
    if (expired.length) await storage.delete(expired)
    return next
  }
}
