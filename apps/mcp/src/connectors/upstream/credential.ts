/**
 * The upstream sign-ins, as kept by their credential stores (src/credentials/store.ts).
 * Everything here runs inside the `upstream:<id>` Durable Object, which serializes
 * refreshes and sign-in completions, so two requests can never spend the same
 * refresh token. Tool calls never see the refresh token: they get the access token
 * and, on a 401, ask for a refresh (see liveAuth in proxy.ts).
 */

import {
  OAuthError,
  OAuthErrorCode,
  UnauthorizedError,
  auth,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens
} from "@modelcontextprotocol/client"
import type { Vault } from "../../credentials/vault"
import { timedFetch } from "../shared/fetch"
import { forgetTools } from "../shared/tool-cache"
import {
  UPSTREAMS,
  type UpstreamId,
  clientMetadata,
  clientMetadataUrl,
  redirectUrl,
  toolsKey
} from "./upstreams"

const FLOW_TTL = 10 * 60

/**
 * The working sign-in, kept as one record so a reconnect swaps the client registration
 * and tokens together. `dead` marks tokens the upstream refused (revoked or expired);
 * they are kept until a reconnect replaces them, so the status can say "expired".
 */
type Working = { client?: StoredOAuthClientInformation; tokens?: StoredOAuthTokens; dead?: true }

export type UpstreamStatus = "disconnected" | "expired" | "connected"

/** What a refresh did; serializable, since it crosses from the Durable Object. */
export type RefreshOutcome =
  | { status: "refreshed" }
  | { status: "reconnect" }
  | { status: "error"; message: string }

export type SignInStart = { redirect: string } | { failed: string }

export type SignInFinish =
  | { status: "connected" }
  | { status: "expired" }
  | { status: "declined"; error: string }
  | { status: "failed"; message: string }

/**
 * Tool calls and tools/list run in "live" mode: they read and refresh the working
 * credentials and can never start a sign-in. /connect runs in "flow" mode: everything
 * a new sign-in produces (state, PKCE verifier, discovery, client registration) waits
 * under `pending:*` for 10 minutes, and only a successful callback swaps it in, so an
 * abandoned or failed reconnect leaves the working tokens alone.
 */
type Mode = "live" | "flow"

/** OAuthClientProvider over the vault, one credential set per upstream. */
class VaultOAuthProvider implements OAuthClientProvider {
  /** Set by auth() when the user has to sign in; /connect redirects there. */
  authorizationUrl: URL | undefined
  /** Live mode keeps discovery for this call only. */
  private discovery: OAuthDiscoveryState | undefined

  constructor(
    private readonly id: UpstreamId,
    private readonly vault: Vault,
    private readonly env: Env,
    private readonly mode: Mode
  ) {}

  get redirectUrl() {
    return redirectUrl(this.env, this.id)
  }

  get clientMetadataUrl() {
    return clientMetadataUrl(this.env, this.id)
  }

  get clientMetadata(): OAuthClientMetadata {
    return clientMetadata(this.env, this.id)
  }

  private working() {
    return this.vault.get<Working>("working")
  }

  private async update(change: (working: Working) => Working) {
    await this.vault.put("working", change((await this.working()) ?? {}))
  }

  async state() {
    const state = crypto.randomUUID()
    // A tool call that falls back to a new sign-in can't finish it; keep /connect's.
    if (this.mode === "flow") await this.vault.put("pending:state", state, { ttl: FLOW_TTL })
    return state
  }

  /** Single use: the stored state is deleted whether or not it matches. */
  async consumeState(given: string) {
    const stored = await this.vault.get<string>("pending:state")
    await this.vault.delete("pending:state")
    return stored !== undefined && stored === given
  }

  async clientInformation() {
    const pending =
      this.mode === "flow"
        ? await this.vault.get<StoredOAuthClientInformation>("pending:client")
        : undefined
    return pending ?? (await this.working())?.client
  }

  async saveClientInformation(info: StoredOAuthClientInformation) {
    if (this.mode === "flow") await this.vault.put("pending:client", info, { ttl: FLOW_TTL })
    else await this.update((working) => ({ ...working, client: info }))
  }

  /** A sign-in never reuses the working tokens: it always ends at the consent page. */
  async tokens() {
    if (this.mode === "flow") return undefined
    const working = await this.working()
    return working?.dead ? undefined : working?.tokens
  }

  /** In flow mode this is the successful callback: the new sign-in replaces the old one. */
  async saveTokens(tokens: StoredOAuthTokens) {
    if (this.mode === "live") {
      await this.update(({ client }) => ({ client, tokens }))
      return
    }
    const pending = await this.vault.get<StoredOAuthClientInformation>("pending:client")
    await this.update(({ client }) => ({ client: pending ?? client, tokens }))
    await this.vault.delete("pending:client", "pending:verifier", "pending:discovery")
    await forgetTools(this.env.OAUTH_KV, toolsKey(this.id))
  }

  redirectToAuthorization(url: URL) {
    this.authorizationUrl = url
  }

  async saveCodeVerifier(verifier: string) {
    if (this.mode !== "flow") return
    await this.vault.put("pending:verifier", verifier, { ttl: FLOW_TTL })
  }

  async codeVerifier() {
    const verifier =
      this.mode === "flow" ? await this.vault.get<string>("pending:verifier") : undefined
    if (!verifier) throw new Error("Sign-in expired. Start again.")
    return verifier
  }

  /**
   * Which authorization server the sign-in started with, so the callback can be checked
   * against it (SEP-2352). Kept next to the verifier, with the same expiry.
   */
  async saveDiscoveryState(state: OAuthDiscoveryState) {
    if (this.mode === "live") this.discovery = state
    else await this.vault.put("pending:discovery", state, { ttl: FLOW_TTL })
  }

  async discoveryState() {
    if (this.mode === "live") return this.discovery
    return this.vault.get<OAuthDiscoveryState>("pending:discovery")
  }

  async invalidateCredentials(scope: "all" | "client" | "tokens" | "verifier" | "discovery") {
    if (this.mode === "flow") {
      const names = {
        all: ["client", "verifier", "discovery"],
        client: ["client"],
        tokens: [],
        verifier: ["verifier"],
        discovery: ["discovery"]
      }[scope]
      await this.vault.delete(...names.map((name) => `pending:${name}`))
      return
    }
    if (scope === "discovery" || scope === "all") this.discovery = undefined
    if (scope === "client" || scope === "all") {
      await this.update((working) => ({ ...working, client: undefined }))
    }
    // Refreshes are serialized, so the tokens that failed are the stored ones.
    if (scope === "tokens" || scope === "all") await markDead(this.vault)
  }
}

async function markDead(vault: Vault) {
  const working = await vault.get<Working>("working")
  if (working?.tokens) await vault.put("working", { ...working, dead: true })
}

/** The sign-in is gone (expired, revoked or rotated away) rather than briefly failing. */
export function needsReconnect(error: unknown) {
  return (
    error instanceof UnauthorizedError ||
    (error instanceof OAuthError &&
      [
        OAuthErrorCode.InvalidGrant,
        OAuthErrorCode.InvalidClient,
        OAuthErrorCode.UnauthorizedClient
      ].includes(error.code as OAuthErrorCode))
  )
}

const message = (error: unknown) => {
  const text = error instanceof Error ? error.message : String(error)
  return /[.!?]$/.test(text) ? text : `${text}.`
}

/**
 * Forgets the working sign-in and the cached tool list, so the upstream contributes no
 * tools until /connect/<id> signs in again. A sign-in in progress is left to expire.
 */
export async function disconnectUpstream(vault: Vault, env: Env, id: UpstreamId) {
  await vault.delete("working")
  await forgetTools(env.OAUTH_KV, toolsKey(id))
}

/** Whether tools can be listed, or the sign-in has to be redone at /connect/<id>. */
export async function upstreamStatus(vault: Vault): Promise<UpstreamStatus> {
  const working = await vault.get<Working>("working")
  if (!working?.tokens) return "disconnected"
  return working.dead ? "expired" : "connected"
}

/** The access token tool calls send; undefined when there is none that might work. */
export async function upstreamToken(vault: Vault) {
  const working = await vault.get<Working>("working")
  return working?.dead ? undefined : working?.tokens?.access_token
}

/**
 * Refreshes after the upstream refused `stale`. Call it serialized: if the stored
 * access token is no longer `stale`, an earlier call already refreshed and this one
 * just retries with the new token, so a rotating refresh token is only spent once.
 */
export async function refreshUpstream(
  vault: Vault,
  env: Env,
  id: UpstreamId,
  stale: string | undefined,
  hints: { resourceMetadataUrl?: string; scope?: string } = {}
): Promise<RefreshOutcome> {
  const working = await vault.get<Working>("working")
  if (!working?.tokens || working.dead) return { status: "reconnect" }
  if (working.tokens.access_token !== stale) return { status: "refreshed" }
  if (!working.tokens.refresh_token) {
    await markDead(vault)
    return { status: "reconnect" }
  }
  try {
    const result = await auth(new VaultOAuthProvider(id, vault, env, "live"), {
      serverUrl: UPSTREAMS[id].url,
      resourceMetadataUrl: hints.resourceMetadataUrl
        ? new URL(hints.resourceMetadataUrl)
        : undefined,
      scope: hints.scope,
      fetchFn: timedFetch
    })
    if (result === "AUTHORIZED") return { status: "refreshed" }
  } catch (error) {
    console.error(`upstream ${id}: refresh failed`, error)
    if (!needsReconnect(error)) return { status: "error", message: message(error) }
    await markDead(vault)
    return { status: "reconnect" }
  }
  // auth() fell back to a sign-in it can't start: either the upstream refused the
  // refresh token (now marked dead), or the refresh failed for another reason.
  if ((await vault.get<Working>("working"))?.dead) return { status: "reconnect" }
  return {
    status: "error",
    message: `${UPSTREAMS[id].name} could not refresh its sign-in. Try again shortly.`
  }
}

/** POST /connect/<id>: where to send the person to sign in. */
export async function startUpstreamSignIn(
  vault: Vault,
  env: Env,
  id: UpstreamId
): Promise<SignInStart> {
  const provider = new VaultOAuthProvider(id, vault, env, "flow")
  try {
    const result = await auth(provider, { serverUrl: UPSTREAMS[id].url, fetchFn: timedFetch })
    if (result === "REDIRECT" && provider.authorizationUrl) {
      return { redirect: provider.authorizationUrl.href }
    }
    return { failed: `${UPSTREAMS[id].name} did not ask for sign-in (${result}).` }
  } catch (error) {
    console.error(`upstream ${id}: starting sign-in failed`, error)
    return { failed: message(error) }
  }
}

/** GET /connect/<id>/callback. Call it serialized: success replaces the working sign-in. */
export async function finishUpstreamSignIn(
  vault: Vault,
  env: Env,
  id: UpstreamId,
  params: { state: string; code: string; iss?: string; error?: string }
): Promise<SignInFinish> {
  const provider = new VaultOAuthProvider(id, vault, env, "flow")
  if (!(await provider.consumeState(params.state))) return { status: "expired" }
  if (params.error) return { status: "declined", error: params.error }
  try {
    const result = await auth(provider, {
      serverUrl: UPSTREAMS[id].url,
      authorizationCode: params.code,
      iss: params.iss,
      fetchFn: timedFetch
    })
    if (result !== "AUTHORIZED") {
      return {
        status: "failed",
        message: `${UPSTREAMS[id].name} asked to sign in again (${result}).`
      }
    }
  } catch (error) {
    console.error(`upstream ${id}: finishing sign-in failed`, error)
    return { status: "failed", message: message(error) }
  }
  return { status: "connected" }
}

/**
 * Where tokens lived before the credential store: plaintext in OAUTH_KV. Older deploys
 * and the Robinhood helper (scripts/connect-robinhood.mjs) write there, so the store
 * moves anything it finds into the vault and deletes it from KV.
 */
export const legacyKey = (id: UpstreamId, name: "tokens" | "client" | "expired") =>
  `upstream:${id}:${name}`

const credential = (tokens: StoredOAuthTokens) => tokens.refresh_token ?? tokens.access_token

/** The marker #271 wrote next to tokens a refresh found dead: a hash of that credential. */
async function fingerprint(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
}

/** Call it serialized. Writes the vault before deleting from KV, so a failure loses nothing. */
export async function importLegacyUpstream(vault: Vault, env: Env, id: UpstreamId) {
  const kv = env.OAUTH_KV
  const tokens = await kv.get<StoredOAuthTokens>(legacyKey(id, "tokens"), "json")
  if (!tokens) return false
  const [client, expired, working] = await Promise.all([
    kv.get<StoredOAuthClientInformation>(legacyKey(id, "client"), "json"),
    kv.get(legacyKey(id, "expired")),
    vault.get<Working>("working")
  ])
  const dead = expired !== null && expired === (await fingerprint(credential(tokens)))
  await vault.put("working", {
    client: client ?? working?.client,
    tokens,
    ...(dead && { dead: true })
  } satisfies Working)
  await Promise.all(
    (["tokens", "client", "expired"] as const).map((name) => kv.delete(legacyKey(id, name)))
  )
  return true
}
