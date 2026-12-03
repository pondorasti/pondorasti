import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test"
import { googleAccessToken, isGoogleConnected } from "../connectors/google/auth"
import { keyring, open, seal } from "./crypto"
import { TEST_CREDENTIALS_KEY, fakeCredentials } from "./fake-namespace"
import { IMPORT_INTERVAL } from "./store"

const kv = new Map<string, string>()
const otherKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))
let env: Env
let credentials: ReturnType<typeof fakeCredentials>
let tokenRequests: URLSearchParams[]
let answerToken: (body: URLSearchParams) => Promise<Response>

const kvBinding = {
  get: vi.fn<(key: string, type?: string) => Promise<unknown>>(async (key, type) => {
    const value = kv.get(key)
    return value === undefined ? null : type === "json" ? JSON.parse(value) : value
  }),
  put: async (key: string, value: string) => void kv.set(key, value),
  delete: async (key: string) => void kv.delete(key)
}

beforeEach(() => {
  kv.clear()
  kvBinding.get.mockClear()
  tokenRequests = []
  answerToken = async () =>
    Response.json({ access_token: `access-${tokenRequests.length}`, expires_in: 3600, scope: "" })
  credentials = fakeCredentials(() => env)
  env = {
    PUBLIC_ORIGIN: "https://mcp.example.com",
    GOOGLE_CLIENT_ID: "google-client",
    GOOGLE_CLIENT_SECRET: "google-secret",
    CREDENTIALS_KEY: TEST_CREDENTIALS_KEY,
    OAUTH_KV: kvBinding,
    CREDENTIALS: credentials.namespace
  } as unknown as Env
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async (input, init) => {
      const request = new Request(input, init)
      if (request.url !== "https://oauth2.googleapis.com/token") throw new Error(request.url)
      const body = new URLSearchParams(await request.text())
      tokenRequests.push(body)
      return answerToken(body)
    })
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const googleTokens = (expiresIn: number) => ({
  refresh_token: "google-refresh",
  access_token: "google-access",
  expires_at: Date.now() + expiresIn,
  scope: "https://www.googleapis.com/auth/gmail.modify"
})

/** Everything in a credential's Durable Object storage, as stored. */
const raw = (name: "google" | "upstream:luma") =>
  JSON.stringify([...credentials.storage(name).data])

describe("encryption", () => {
  test("a sealed value opens only with its key, in its own slot, untampered", async () => {
    const ring = await keyring(env)
    const sealed = await seal(ring, "google\0tokens", { refresh_token: "secret-refresh" })
    expect(JSON.stringify(sealed)).not.toContain("secret-refresh")
    expect(await open(ring, "google\0tokens", sealed)).toEqual({
      value: { refresh_token: "secret-refresh" },
      stale: false
    })
    // Another credential or field: the additional data doesn't match.
    await expect(open(ring, "upstream:luma\0working", sealed)).rejects.toThrow(/integrity check/)
    // A flipped byte.
    const data = atob(sealed.data)
    const flipped = btoa(String.fromCharCode(data.charCodeAt(0) ^ 1) + data.slice(1))
    await expect(open(ring, "google\0tokens", { ...sealed, data: flipped })).rejects.toThrow(
      /integrity check/
    )
    // A different key.
    const other = await keyring({ CREDENTIALS_KEY: otherKey })
    await expect(open(other, "google\0tokens", sealed)).rejects.toThrow(/isn't configured/)
  })

  test("the same value seals differently every time (fresh IV)", async () => {
    const ring = await keyring(env)
    const [a, b] = await Promise.all([seal(ring, "x", "same"), seal(ring, "x", "same")])
    expect(a.iv).not.toBe(b.iv)
    expect(a.data).not.toBe(b.data)
  })

  test("a malformed or missing key is refused with how to make one", async () => {
    await expect(keyring({ CREDENTIALS_KEY: "dG9vIHNob3J0" })).rejects.toThrow(/32 bytes/)
    expect(() => keyring({ CREDENTIALS_KEY: "" })).toThrow(/CREDENTIALS_KEY is not set/)
  })

  test("tokens are stored encrypted: storage never holds them in the clear", async () => {
    await credentials.seed("google", "tokens", googleTokens(3_600_000))
    expect(await googleAccessToken(env)).toBe("google-access")
    expect(raw("google")).not.toMatch(/google-access|google-refresh|gmail\.modify/)
    expect(await credentials.peek("google", "tokens")).toMatchObject({
      refresh_token: "google-refresh"
    })
  })

  test("after a key rotation, values sealed with the previous key open and are resealed", async () => {
    await credentials.seed("google", "tokens", googleTokens(3_600_000))
    const before = raw("google")
    env.CREDENTIALS_KEY = otherKey
    env.CREDENTIALS_KEY_PREVIOUS = TEST_CREDENTIALS_KEY
    expect(await googleAccessToken(env)).toBe("google-access")
    expect(raw("google")).not.toBe(before)
    // Now readable without the previous key.
    delete env.CREDENTIALS_KEY_PREVIOUS
    credentials.evict()
    expect(await googleAccessToken(env)).toBe("google-access")
  })
})

describe("moving credentials out of KV", () => {
  test("Google tokens in KV move into the encrypted store on first use and leave KV", async () => {
    kv.set("google:tokens", JSON.stringify(googleTokens(3_600_000)))
    expect(await isGoogleConnected(env)).toBe(true)
    expect(kv.has("google:tokens")).toBe(false)
    expect(await credentials.peek("google", "tokens")).toMatchObject({
      access_token: "google-access",
      refresh_token: "google-refresh"
    })
    expect(raw("google")).not.toContain("google-refresh")
    expect(await googleAccessToken(env)).toBe("google-access")
    expect(tokenRequests).toEqual([])
  })

  test("upstream tokens move with their client and keep #271's expired marker", async () => {
    const tokens = {
      access_token: "luma-access",
      refresh_token: "luma-refresh",
      token_type: "Bearer"
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("luma-refresh"))
    kv.set("upstream:luma:tokens", JSON.stringify(tokens))
    kv.set("upstream:luma:client", JSON.stringify({ client_id: "luma-client" }))
    kv.set("upstream:luma:expired", btoa(String.fromCharCode(...new Uint8Array(digest))))
    kv.set("upstream:luma:tools", JSON.stringify({ at: 0, tools: [] }))
    const store = env.CREDENTIALS.getByName("upstream:luma")
    expect(await store.upstreamStatus("luma")).toBe("expired")
    expect(await credentials.peek("upstream:luma", "working")).toEqual({
      client: { client_id: "luma-client" },
      tokens,
      dead: true
    })
    expect([...kv.keys()]).toEqual(["upstream:luma:tools"])
    expect(raw("upstream:luma")).not.toMatch(/luma-access|luma-refresh|luma-client/)
  })

  test("a marker for older tokens doesn't expire the ones being moved", async () => {
    kv.set("upstream:luma:tokens", JSON.stringify({ access_token: "a", refresh_token: "new" }))
    kv.set("upstream:luma:expired", "fingerprint-of-an-older-token")
    expect(await env.CREDENTIALS.getByName("upstream:luma").upstreamStatus("luma")).toBe(
      "connected"
    )
  })

  test("with nothing in KV, the store keeps what it has", async () => {
    await credentials.seed("google", "tokens", googleTokens(3_600_000))
    expect(await isGoogleConnected(env)).toBe(true)
    expect(await googleAccessToken(env)).toBe("google-access")
  })

  test("KV is checked again after a minute, e.g. for tokens an older deploy refreshed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    await credentials.seed("google", "tokens", googleTokens(3_600_000))
    await googleAccessToken(env)
    const reads = kvBinding.get.mock.calls.length
    kv.set("google:tokens", JSON.stringify({ ...googleTokens(3_600_000), access_token: "newer" }))
    expect(await googleAccessToken(env)).toBe("google-access")
    expect(kvBinding.get.mock.calls.length).toBe(reads)
    vi.setSystemTime(Date.now() + IMPORT_INTERVAL + 1)
    expect(await googleAccessToken(env)).toBe("newer")
    expect(kv.has("google:tokens")).toBe(false)
  })

  test("importNow moves what a local helper just wrote, without waiting", async () => {
    const store = env.CREDENTIALS.getByName("upstream:robinhood")
    expect(await store.upstreamStatus("robinhood")).toBe("disconnected")
    kv.set("upstream:robinhood:tokens", JSON.stringify({ access_token: "rh", refresh_token: "r" }))
    kv.set("upstream:robinhood:client", JSON.stringify({ client_id: "rh-client" }))
    expect(await store.importNow("upstream:robinhood")).toEqual({ status: "connected" })
    expect(kv.size).toBe(0)
  })

  test("if the store can't encrypt, KV keeps the tokens for the next try", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    kv.set("google:tokens", JSON.stringify(googleTokens(3_600_000)))
    env.CREDENTIALS_KEY = ""
    await expect(isGoogleConnected(env)).rejects.toThrow(/CREDENTIALS_KEY/)
    expect(kv.has("google:tokens")).toBe(true)
    env.CREDENTIALS_KEY = TEST_CREDENTIALS_KEY
    credentials.evict()
    expect(await isGoogleConnected(env)).toBe(true)
    expect(kv.has("google:tokens")).toBe(false)
  })

  test("a KV outage doesn't block credentials already in the store", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    await credentials.seed("google", "tokens", googleTokens(3_600_000))
    kvBinding.get.mockRejectedValueOnce(new Error("KV GET failed: 503"))
    expect(await googleAccessToken(env)).toBe("google-access")
  })
})

describe("serialized refreshes", () => {
  test("concurrent requests with an expired Google token share one refresh", async () => {
    await credentials.seed("google", "tokens", googleTokens(0))
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const answer = answerToken
    answerToken = async (body) => {
      await held
      return answer(body)
    }
    const calls = Promise.all([1, 2, 3, 4, 5].map(() => googleAccessToken(env)))
    await vi.waitFor(() => expect(tokenRequests).toHaveLength(1))
    release()
    expect(await calls).toEqual(["access-1", "access-1", "access-1", "access-1", "access-1"])
    expect(tokenRequests).toHaveLength(1)
    expect(tokenRequests[0].get("refresh_token")).toBe("google-refresh")
    expect(await credentials.peek("google", "tokens")).toMatchObject({
      access_token: "access-1",
      refresh_token: "google-refresh"
    })
  })

  test("a revoked Google refresh token asks for a reconnect and keeps the stored one", async () => {
    await credentials.seed("google", "tokens", googleTokens(0))
    answerToken = async () => Response.json({ error: "invalid_grant" }, { status: 400 })
    await expect(googleAccessToken(env)).rejects.toThrow(
      "Google sign-in expired or was revoked. Reconnect at https://mcp.example.com/connect/google"
    )
    expect(await isGoogleConnected(env)).toBe(true)
  })

  test("a failed refresh doesn't block the next one", async () => {
    await credentials.seed("google", "tokens", googleTokens(0))
    answerToken = async () => new Response("unavailable", { status: 503 })
    await expect(googleAccessToken(env)).rejects.toThrow("Google token 503")
    answerToken = async () => Response.json({ access_token: "later", expires_in: 3600, scope: "" })
    expect(await googleAccessToken(env)).toBe("later")
  })

  test("a store only holds the credential it is named for", async () => {
    const google = env.CREDENTIALS.getByName("google")
    await google.googleStatus()
    await expect(google.upstreamStatus("luma")).rejects.toThrow(/asked for upstream:luma/)
  })

  test("sign-ins left unfinished are purged by the alarm", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    await credentials.seed("upstream:luma", "pending:state", "abc")
    await credentials.seed("upstream:luma", "working", { tokens: { access_token: "x" } })
    const { Vault } = await import("./vault")
    const vault = new Vault(
      credentials.storage("upstream:luma") as unknown as DurableObjectStorage,
      env,
      "upstream:luma"
    )
    await vault.put("pending:verifier", "v", { ttl: 600 })
    const storage = credentials.storage("upstream:luma")
    expect(storage.alarm).toBe(Date.now() + 600_000)
    vi.setSystemTime(Date.now() + 600_001)
    expect(await vault.get("pending:verifier")).toBeUndefined()
    await vault.put("pending:verifier", "v2", { ttl: 600 })
    vi.setSystemTime(Date.now() + 600_001)
    await credentials.alarm("upstream:luma")
    expect([...storage.data.keys()].sort()).toEqual(["vault:pending:state", "vault:working"])
  })
})
