/**
 * AES-256-GCM for account credentials at rest. CREDENTIALS_KEY is 32 random bytes,
 * base64 (`openssl rand -base64 32`). Every value gets a fresh 96-bit IV and is bound to
 * where it is stored (credential id and field) as additional authenticated data, so a
 * sealed value can't be copied to another credential or field and still open.
 *
 * Rotation: set the new key as CREDENTIALS_KEY and the old one as
 * CREDENTIALS_KEY_PREVIOUS. Values sealed with the old key still open, and are resealed
 * with the new key the next time they are read; remove the previous key afterwards.
 */

export type Sealed = {
  v: 1
  /** Which key sealed it: a short fingerprint, never the key. */
  kid: string
  iv: string
  data: string
}

type Key = { kid: string; key: CryptoKey }
export type Keyring = { current: Key; previous?: Key }

const encoder = new TextEncoder()
let cached: { secrets: string; ring: Promise<Keyring> } | undefined

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

async function importKey(secret: string, name: string): Promise<Key> {
  let raw: Uint8Array
  try {
    raw = fromBase64(secret.trim())
  } catch {
    throw new Error(`${name} must be base64 (generate one with: openssl rand -base64 32).`)
  }
  if (raw.length !== 32) {
    throw new Error(`${name} must be 32 bytes, base64 (openssl rand -base64 32).`)
  }
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new Uint8Array([...encoder.encode("mcp.alexandru.so credential key id\0"), ...raw])
    )
  )
  const kid = Array.from(digest.slice(0, 6), (byte) => byte.toString(16).padStart(2, "0")).join("")
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
  return { kid, key }
}

/** The keys from env, imported once per isolate (and again if the secrets change). */
export function keyring(env: Pick<Env, "CREDENTIALS_KEY" | "CREDENTIALS_KEY_PREVIOUS">) {
  if (!env.CREDENTIALS_KEY) {
    throw new Error("CREDENTIALS_KEY is not set, so stored credentials can't be opened.")
  }
  const secrets = `${env.CREDENTIALS_KEY}\0${env.CREDENTIALS_KEY_PREVIOUS ?? ""}`
  if (cached?.secrets !== secrets) {
    const ring = (async () => ({
      current: await importKey(env.CREDENTIALS_KEY, "CREDENTIALS_KEY"),
      previous: env.CREDENTIALS_KEY_PREVIOUS
        ? await importKey(env.CREDENTIALS_KEY_PREVIOUS, "CREDENTIALS_KEY_PREVIOUS")
        : undefined
    }))()
    // A bad secret shouldn't stay cached once it's fixed.
    ring.catch(() => {
      if (cached?.ring === ring) cached = undefined
    })
    cached = { secrets, ring }
  }
  return cached.ring
}

/** Encrypts `value` (JSON) for the slot named by `aad`. */
export async function seal(ring: Keyring, aad: string, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(aad) },
    ring.current.key,
    encoder.encode(JSON.stringify(value))
  )
  return { v: 1, kid: ring.current.kid, iv: toBase64(iv), data: toBase64(new Uint8Array(data)) }
}

/**
 * Decrypts a sealed value; throws if it was tampered with, moved to another slot, or
 * sealed with a key that is no longer configured. `stale` means it opened with the
 * previous key and should be resealed.
 */
export async function open<T>(
  ring: Keyring,
  aad: string,
  sealed: Sealed
): Promise<{ value: T; stale: boolean }> {
  const key = [ring.current, ring.previous].find((candidate) => candidate?.kid === sealed.kid)
  if (sealed.v !== 1 || !key) {
    throw new Error(
      `A stored credential was sealed with a key that isn't configured (key id ${sealed.kid}).`
    )
  }
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64(sealed.iv), additionalData: encoder.encode(aad) },
      key.key,
      fromBase64(sealed.data)
    )
  } catch (error) {
    throw new Error("A stored credential failed its integrity check and can't be opened.", {
      cause: error
    })
  }
  return {
    value: JSON.parse(new TextDecoder().decode(plain)) as T,
    stale: key !== ring.current
  }
}
