import type { CredentialId } from "./store"

/** The Durable Object holding one credential; see store.ts for what it offers. */
export const credentialStore = (env: Env, id: CredentialId) => env.CREDENTIALS.getByName(id)
