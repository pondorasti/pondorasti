import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider"

/** Injected by OAuthProvider into every handler's env. */
interface OAuthBindings {
  OAUTH_PROVIDER: OAuthHelpers
  /** Optional secret, set only while rotating CREDENTIALS_KEY (see credentials/crypto.ts). */
  CREDENTIALS_KEY_PREVIOUS?: string
}

declare global {
  interface Env extends OAuthBindings {}
  namespace Cloudflare {
    interface Env extends OAuthBindings {}
  }
}

export {}
