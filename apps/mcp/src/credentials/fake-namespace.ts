import { CredentialStore, type CredentialId } from "./store"
import { Vault } from "./vault"

/** A fixed test key (32 bytes, base64). */
export const TEST_CREDENTIALS_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))

/** The subset of DurableObjectStorage the credential store uses, in memory. */
export class MemoryStorage {
  readonly data = new Map<string, unknown>()
  alarm: number | null = null

  async get<T>(key: string) {
    return structuredClone(this.data.get(key)) as T | undefined
  }

  async put(key: string, value: unknown) {
    this.data.set(key, structuredClone(value))
  }

  async delete(keys: string | string[]) {
    for (const key of [keys].flat()) this.data.delete(key)
  }

  async list<T>({ prefix = "" }: { prefix?: string } = {}) {
    return new Map(
      [...this.data]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => [key, value as T])
    )
  }

  async getAlarm() {
    return this.alarm
  }

  async setAlarm(at: number) {
    this.alarm = at
  }
}

/**
 * Stands in for the CREDENTIALS Durable Object namespace: one real CredentialStore per
 * name, over in-memory storage. Like Workers RPC, arguments and results are cloned, so
 * anything that wouldn't survive the trip fails here too. `env` is read when an object
 * is first created, so pass a function if the test builds env after the namespace.
 */
export function fakeCredentials(env: () => Env) {
  const objects = new Map<string, { store: CredentialStore; storage: MemoryStorage }>()

  function object(name: string) {
    let entry = objects.get(name)
    if (!entry) {
      const storage = new MemoryStorage()
      const ctx = { id: { name, toString: () => name }, storage } as unknown as DurableObjectState
      entry = { store: new CredentialStore(ctx, env()), storage }
      objects.set(name, entry)
    }
    return entry
  }

  const stub = (name: string) =>
    new Proxy(
      {},
      {
        get(_, method: string) {
          const { store } = object(name)
          const fn = (store as unknown as Record<string, unknown>)[method]
          if (typeof fn !== "function") return undefined
          return async (...args: unknown[]) =>
            structuredClone(await fn.apply(store, structuredClone(args)))
        }
      }
    )

  return {
    namespace: { getByName: stub } as unknown as Env["CREDENTIALS"],
    /** The raw storage of one credential's object: what an attacker reading it would see. */
    storage: (name: CredentialId) => object(name).storage,
    /** A field, decrypted, for assertions. */
    peek: <T>(name: CredentialId, field: string) =>
      new Vault(object(name).storage as unknown as DurableObjectStorage, env(), name).get<T>(field),
    /** Writes a field as the store would, e.g. to start a test already signed in. */
    seed: (name: CredentialId, field: string, value: unknown) =>
      new Vault(object(name).storage as unknown as DurableObjectStorage, env(), name).put(
        field,
        value
      ),
    /** Fires the object's alarm, as the runtime would at the time it set. */
    alarm: (name: CredentialId) => object(name).store.alarm(),
    /** Forgets every object, like an eviction: in-memory state goes, storage stays. */
    evict() {
      for (const [name, entry] of objects) {
        const ctx = { id: { name }, storage: entry.storage } as unknown as DurableObjectState
        entry.store = new CredentialStore(ctx, env())
      }
    }
  }
}
