/** Unit tests use the real OAuth provider with only its platform base class stubbed. */
export class WorkerEntrypoint {}

/** Bindings for modules that read them at import time (src/mcp.ts); tests pass their own env. */
export const env = {}

/** Work deferred past the response; tests await it with `settled()`. */
const deferred: Promise<unknown>[] = []

export function waitUntil(promise: Promise<unknown>) {
  deferred.push(promise)
}

/** Waits for everything passed to waitUntil so far. */
export async function settled() {
  while (deferred.length) await Promise.allSettled(deferred.splice(0))
}
