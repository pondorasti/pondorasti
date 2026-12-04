/**
 * The Google sign-in, as kept by the `google` credential store (src/credentials/store.ts).
 * Everything here runs inside that Durable Object; refreshes are serialized there.
 */

import type { Vault } from "../../credentials/vault"
import { requestGoogleToken } from "./auth"

export type GoogleTokens = {
  refresh_token: string
  access_token: string
  /** Epoch milliseconds. */
  expires_at: number
  scope: string
}

/** What a token request got; serializable, since it crosses from the Durable Object. */
export type GoogleAccess = { token: string } | { reconnect: string } | { error: string }

const usable = (tokens: GoogleTokens) => tokens.expires_at - 60_000 > Date.now()

export async function googleStatus(vault: Vault) {
  return (await vault.get<GoogleTokens>("tokens")) ? "connected" : "disconnected"
}

/** The stored access token if it's good for another minute; undefined if it needs a refresh. */
export async function storedGoogleToken(vault: Vault): Promise<GoogleAccess | undefined> {
  const tokens = await vault.get<GoogleTokens>("tokens")
  if (!tokens) return { reconnect: "is missing" }
  return usable(tokens) ? { token: tokens.access_token } : undefined
}

/** Call it serialized: a request that waited behind another's refresh reuses its token. */
export async function refreshGoogleToken(vault: Vault, env: Env): Promise<GoogleAccess> {
  const stored = await vault.get<GoogleTokens>("tokens")
  if (!stored) return { reconnect: "is missing" }
  if (usable(stored)) return { token: stored.access_token }
  try {
    const tokens = await requestGoogleToken(env, {
      grant_type: "refresh_token",
      refresh_token: stored.refresh_token
    })
    const saved: GoogleTokens = {
      refresh_token: tokens.refresh_token ?? stored.refresh_token,
      access_token: tokens.access_token,
      expires_at: Date.now() + tokens.expires_in * 1000,
      scope: tokens.scope
    }
    await vault.put("tokens", saved)
    return { token: saved.access_token }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes("invalid_grant")) return { reconnect: "expired or was revoked" }
    return { error: message }
  }
}

/** Where the tokens lived before the credential store: plaintext in OAUTH_KV. */
export const LEGACY_KEY = "google:tokens"

/** Call it serialized. Writes the vault before deleting from KV, so a failure loses nothing. */
export async function importLegacyGoogle(vault: Vault, env: Env) {
  const tokens = await env.OAUTH_KV.get<GoogleTokens>(LEGACY_KEY, "json")
  if (!tokens) return false
  await vault.put("tokens", tokens)
  await env.OAUTH_KV.delete(LEGACY_KEY)
  return true
}
