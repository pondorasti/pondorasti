import { DurableObject } from "cloudflare:workers"
import {
  type GoogleAccess,
  type GoogleTokens,
  googleStatus,
  importLegacyGoogle,
  refreshGoogleToken,
  storedGoogleToken
} from "../connectors/google/credential"
import {
  type RefreshOutcome,
  type SignInFinish,
  type SignInStart,
  type UpstreamStatus,
  disconnectUpstream,
  finishUpstreamSignIn,
  importLegacyUpstream,
  refreshUpstream,
  startUpstreamSignIn,
  upstreamStatus,
  upstreamToken
} from "../connectors/upstream/credential"
import { type UpstreamId, isUpstreamId } from "../connectors/upstream/upstreams"
import { keyring } from "./crypto"
import { Vault } from "./vault"

/** One Durable Object per account credential, addressed by this name. */
export type CredentialId = "google" | `upstream:${UpstreamId}`

/** How often a running store looks for tokens an older deploy or helper left in KV. */
export const IMPORT_INTERVAL = 60_000

function isCredentialId(id: string): id is CredentialId {
  return id === "google" || (id.startsWith("upstream:") && isUpstreamId(id.slice(9)))
}

/**
 * Holds one account credential (the Google sign-in, or one upstream's) encrypted at rest
 * (see vault.ts), and is the only place it is read or refreshed. Being a single object
 * per credential, its storage is always consistent, and refreshes and sign-in
 * completions run one at a time (`serialized`), so concurrent requests can't spend the
 * same rotating refresh token or overwrite each other's tokens.
 *
 * Credentials that predate the store sit in plaintext in OAUTH_KV; the first call (and
 * then at most once a minute) moves them into the vault and deletes them from KV.
 *
 * Every method returns plain data, never throws for an expected outcome, because
 * results cross from the object to the Worker by RPC.
 */
export class CredentialStore extends DurableObject<Env> {
  #tail: Promise<unknown> = Promise.resolve()
  #imported: { at: number; done: Promise<void> } | undefined

  /** Runs `task` after every earlier serialized task has finished. */
  #serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#tail.then(task)
    this.#tail = run.catch(() => {})
    return run
  }

  /** `id` arrives by RPC, so it is checked rather than trusted. */
  async #vault(id: string) {
    if (!isCredentialId(id)) throw new Error(`Unknown credential ${id}`)
    // Fail loudly without a usable key, rather than look disconnected.
    await keyring(this.env)
    // Each object holds one credential: refuse to mix another into it.
    const owner = await this.ctx.storage.get<string>("credential")
    if (owner === undefined) await this.ctx.storage.put("credential", id)
    else if (owner !== id) throw new Error(`Credential store for ${owner} was asked for ${id}`)
    const vault = new Vault(this.ctx.storage, this.env, id)
    await this.#importLegacy(id, vault)
    return vault
  }

  /** A KV outage only delays the move: the vault keeps working with what it has. */
  #importLegacy(id: CredentialId, vault: Vault, force = false) {
    if (!force && this.#imported && Date.now() - this.#imported.at < IMPORT_INTERVAL) {
      return this.#imported.done
    }
    const imported: { at: number; done: Promise<void> } = {
      at: Date.now(),
      done: this.#serialized(async () => {
        const moved =
          id === "google"
            ? await importLegacyGoogle(vault, this.env)
            : await importLegacyUpstream(vault, this.env, id.slice(9) as UpstreamId)
        if (moved) console.log(`credential ${id}: moved from KV into the encrypted store`)
      }).catch((error) => {
        console.error(`credential ${id}: moving from KV failed, will retry`, error)
        if (this.#imported === imported) this.#imported = undefined
      })
    }
    this.#imported = imported
    return imported.done
  }

  /** Moves credentials written to KV (e.g. by the Robinhood helper) in now. */
  async importNow(id: CredentialId): Promise<{ status: UpstreamStatus }> {
    const vault = await this.#vault(id)
    await this.#importLegacy(id, vault, true)
    return {
      status: id === "google" ? await googleStatus(vault) : await upstreamStatus(vault)
    }
  }

  // Google (credential "google")

  async googleStatus(): Promise<"connected" | "disconnected"> {
    return googleStatus(await this.#vault("google"))
  }

  /** A usable access token; refreshed first when it is within a minute of expiring. */
  async googleAccessToken(): Promise<GoogleAccess> {
    const vault = await this.#vault("google")
    return (
      (await storedGoogleToken(vault)) ??
      (await this.#serialized(() => refreshGoogleToken(vault, this.env)))
    )
  }

  /** A completed /connect/google sign-in replaces the stored one. */
  async googleSave(tokens: GoogleTokens): Promise<void> {
    const vault = await this.#vault("google")
    await this.#serialized(() => vault.put("tokens", tokens))
  }

  // Upstream MCP servers (credential "upstream:<id>")

  async upstreamStatus(id: UpstreamId): Promise<UpstreamStatus> {
    return upstreamStatus(await this.#vault(`upstream:${id}`))
  }

  /** Waits for a refresh in progress, so callers get the newest token. */
  async upstreamToken(id: UpstreamId): Promise<string | undefined> {
    const vault = await this.#vault(`upstream:${id}`)
    return this.#serialized(() => upstreamToken(vault))
  }

  /** After the upstream answered 401 to `stale`; see refreshUpstream. */
  async upstreamRefresh(
    id: UpstreamId,
    stale: string | undefined,
    hints?: { resourceMetadataUrl?: string; scope?: string }
  ): Promise<RefreshOutcome> {
    const vault = await this.#vault(`upstream:${id}`)
    return this.#serialized(() => refreshUpstream(vault, this.env, id, stale, hints))
  }

  /** Not serialized: a sign-in in progress only touches its own pending fields. */
  async upstreamStartSignIn(id: UpstreamId): Promise<SignInStart> {
    return startUpstreamSignIn(await this.#vault(`upstream:${id}`), this.env, id)
  }

  async upstreamFinishSignIn(
    id: UpstreamId,
    params: { state: string; code: string; iss?: string; error?: string }
  ): Promise<SignInFinish> {
    const vault = await this.#vault(`upstream:${id}`)
    return this.#serialized(() => finishUpstreamSignIn(vault, this.env, id, params))
  }

  async upstreamDisconnect(id: UpstreamId): Promise<void> {
    const vault = await this.#vault(`upstream:${id}`)
    await this.#serialized(() => disconnectUpstream(vault, this.env, id))
  }

  /** Purges sign-ins that were started and never finished. */
  async alarm() {
    const next = await Vault.purge(this.ctx.storage)
    if (next !== undefined) await this.ctx.storage.setAlarm(next)
  }
}
