import { type MockInstance, afterEach, beforeEach, expect, test, vi } from "vite-plus/test"
import { googleAccessToken, googleApi } from "../google/auth"
import { workspaceTools } from "../google/mcp-proxy"
import { TEST_CREDENTIALS_KEY, fakeCredentials } from "../../credentials/fake-namespace"
import { FETCH_TIMEOUT_MS, timedFetch } from "./fetch"

const store = new Map<string, string>()
const env = {
  CREDENTIALS_KEY: TEST_CREDENTIALS_KEY,
  PUBLIC_ORIGIN: "https://mcp.example.com",
  GOOGLE_CLIENT_ID: "google-client",
  GOOGLE_CLIENT_SECRET: "google-secret",
  OAUTH_KV: {
    get: async (name: string, type?: string) => {
      const value = store.get(name)
      return value === undefined ? null : type === "json" ? JSON.parse(value) : value
    },
    put: async (name: string, value: string) => void store.set(name, value),
    delete: async (name: string) => void store.delete(name)
  }
} as unknown as Env

/** A server that never answers: the request only ends when its signal aborts. */
const neverAnswers = vi.fn<typeof fetch>(
  (input, init) =>
    new Promise((_, reject) => {
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)
      if (signal?.aborted) reject(signal.reason)
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true })
    })
)
let expire: AbortController
let timer: MockInstance<typeof AbortSignal.timeout>

beforeEach(() => {
  store.clear()
  env.CREDENTIALS = fakeCredentials(() => env).namespace
  neverAnswers.mockClear()
  vi.stubGlobal("fetch", neverAnswers)
  // Stands in for the 30-second timer, so tests decide when it fires.
  expire = new AbortController()
  timer = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => expire.signal)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Fires the timeout as soon as the call has reached fetch. */
async function timesOut(promise: Promise<unknown>) {
  await vi.waitFor(() => expect(neverAnswers).toHaveBeenCalled())
  expire.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError"))
  return promise.then(
    () => expect.unreachable("expected a timeout"),
    (error: unknown) => (error instanceof Error ? error.message : String(error))
  )
}

/** Signed in before the credential store existed: it moves these in on first use. */
const signedIn = (expiresIn: number) =>
  store.set(
    "google:tokens",
    JSON.stringify({
      refresh_token: "google-refresh",
      access_token: "google-access",
      expires_at: Date.now() + expiresIn,
      scope: ""
    })
  )

test("every call gives up after 30 seconds and names the host that didn't answer", async () => {
  expect(FETCH_TIMEOUT_MS).toBe(30_000)
  expect(timer).not.toHaveBeenCalled()
  const message = await timesOut(timedFetch("https://api.example.com/slow"))
  expect(timer).toHaveBeenCalledWith(30_000)
  expect(message).toBe("api.example.com did not respond within 30 seconds.")
})

test("redirects are not followed unless the caller asks", async () => {
  const respond = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
  vi.stubGlobal("fetch", respond)
  await timedFetch("https://api.example.com/a")
  await timedFetch("https://api.example.com/b", { redirect: "follow" })
  expect(respond.mock.calls.map(([, init]) => init?.redirect)).toEqual(["manual", "follow"])
})

test("the caller's own abort still wins, with the caller's reason", async () => {
  const caller = new AbortController()
  const pending = timedFetch("https://api.example.com/slow", { signal: caller.signal })
  await vi.waitFor(() => expect(neverAnswers).toHaveBeenCalled())
  caller.abort(new Error("client went away"))
  await expect(pending).rejects.toThrow("client went away")
})

test("Google API calls time out", async () => {
  signedIn(60 * 60 * 1000)
  const message = await timesOut(googleApi(env, "https://www.googleapis.com/calendar/v3/freeBusy"))
  expect(message).toContain("www.googleapis.com did not respond within 30 seconds")
})

test("refreshing the Google token times out", async () => {
  signedIn(0)
  const message = await timesOut(googleAccessToken(env))
  expect(message).toContain("oauth2.googleapis.com did not respond within 30 seconds")
})

test("Google's Workspace MCP servers time out", async () => {
  signedIn(60 * 60 * 1000)
  const message = await timesOut(workspaceTools(env, "gmail"))
  expect(message).toContain("gmailmcp.googleapis.com did not respond within 30 seconds")
})
